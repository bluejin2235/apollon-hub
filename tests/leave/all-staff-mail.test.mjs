import assert from "node:assert/strict";
import { test } from "node:test";
import * as crypto from "node:crypto";
import * as asyncHooks from "node:async_hooks";
import { registerHooks } from "node:module";
import { readFileSync } from "node:fs";
import { loadTs } from "../luna/helpers.cjs";

const hooks = registerHooks({
  resolve(name, context, resolve) {
    if (name.startsWith("@/")) return resolve("../../" + name.slice(2) + ".ts", context);
    if (context.parentURL?.endsWith(".ts") && name.startsWith(".")) return resolve(name + ".ts", context);
    return resolve(name, context);
  }
});
const action = await import("../../lib/leave/mail-action.ts");
const change = await import("../../lib/leave/change-request.ts");
const ledger = await import("../../lib/leave/ledger-db.ts");
const weekend = await import("../../lib/leave/weekend-approver.ts");
const staff = await import("../../lib/leave/staff-status.ts");
const rules = await import("../../lib/leave/rules.ts");
hooks.deregister();

const sent = [];
let resendMode = "ok";
class Resend {
  emails = {
    send: async (message) => {
      if (resendMode === "throw") throw new Error("합성 실패");
      if (resendMode === "error") return { error: { message: "합성 오류" } };
      sent.push(message);
      return {};
    }
  };
}
const common = {
  "./rules": rules, "./staff-status": staff, "./ledger-db": ledger, "./change-request": change,
  "./names": {}, "./weekend-approver": weekend, "node:crypto": crypto, "node:async_hooks": asyncHooks,
  "@/lib/leave/mail-action": action, resend: { Resend },
  "@/lib/luna-admin/schedule": { HUB_PUBLIC_ORIGIN: "https://example.invalid" }
};
const mail = loadTs("lib/leave/mail.ts", common);
const all = loadTs("lib/leave/all-mail.ts", { ...common, "@/lib/leave/mail": mail });

const USER = "30000000-0000-4000-8000-000000000000";
function fakeAdmin(status = { r1: "confirmed", w1: "done" }, names = { [USER]: "가상직원" }) {
  const keys = new Set();
  return {
    keys, status,
    /** 저장된 일정 날짜를 바꾼다(실제 DB 에서 수정이 저장된 뒤 알림을 부르는 순서와 같게) */
    at(id, date, state = "confirmed") { status[id] = { status: state, start_on: date, end_on: date, work_on: date }; return this; },
    from(table) {
      const filters = {};
      let insertRow = null;
      let remove = false;
      const builder = {
        select() { return this; },
        eq(key, value) { filters[key] = value; return this; },
        maybeSingle() { return this; },
        insert(row) { insertRow = row; return this; },
        delete() { remove = true; return this; },
        then(resolve, reject) {
          let result;
          if (table === "leave_mail_log" && insertRow) {
            result = keys.has(insertRow.key) ? { data: null, error: { code: "23505" } } : (keys.add(insertRow.key), { data: insertRow, error: null });
          } else if (table === "leave_mail_log" && remove) {
            keys.delete(filters.key);
            result = { data: null, error: null };
          } else if (table === "profiles") {
            result = { data: names[filters.id] ? { name: names[filters.id] } : null, error: null };
          } else if (table === "leave_requests" || table === "leave_weekend_work") {
            const value = status[filters.id];
            const row = typeof value === "string" ? { status: value, start_on: "2026-12-21", end_on: "2026-12-21", work_on: "2026-12-26" } : value;
            result = { data: row ?? null, error: null };
          } else result = { data: null, error: null };
          return Promise.resolve(result).then(resolve, reject);
        }
      };
      return builder;
    }
  };
}

function env(t, values) {
  const keys = ["VERCEL_ENV", "LEAVE_MAIL_LIVE", "RESEND_API_KEY", "RESEND_FROM_EMAIL"];
  const saved = Object.fromEntries(keys.map((key) => [key, process.env[key]]));
  for (const key of keys) delete process.env[key];
  Object.assign(process.env, values);
  t.after(() => {
    for (const key of keys) {
      if (saved[key] === undefined) delete process.env[key];
      else process.env[key] = saved[key];
    }
    sent.length = 0;
    resendMode = "ok";
  });
}

const PROD = { VERCEL_ENV: "production", LEAVE_MAIL_LIVE: "1", RESEND_API_KEY: "합성", RESEND_FROM_EMAIL: "test@example.invalid" };
const notice = (extra = {}) => ({ source: "req", id: "r1", userId: USER, type: "half_pm", startOn: "2026-12-21", endOn: "2026-12-21", days: 0.5, action: "등록", ...extra });

test("한 줄 요약: 누가 · 종류 · 날짜 · 일수 · 등록/수정/취소, 병가·보건 휴가는 상세 없이", () => {
  assert.equal(all.allStaffSummary(notice(), "가상직원"), "[오후 반차] 가상직원 — 12/21(월) 0.5일 · 등록");
  assert.equal(all.allStaffSummary(notice({ type: "annual", startOn: "2026-12-24", endOn: "2026-12-28", days: 3, action: "수정" }), "가"), "[연차] 가 — 12/24(목)~12/28(월) 3일 · 수정");
  assert.equal(all.allStaffSummary(notice({ type: "sick_other", days: 1 }), "가"), "[병가] 가 — 12/21(월) 1일 · 등록");
  assert.equal(all.allStaffSummary(notice({ type: "menstrual", days: 1 }), "가"), "[보건 휴가] 가 — 12/21(월) 1일 · 등록");
  assert.equal(all.allStaffKind("sick_work"), "병가");
  assert.equal(all.allStaffKind("sick_other"), "병가");

  assert.equal(all.allStaffSummary(notice({ source: "wk", type: "weekend_work", days: undefined, endOn: undefined, action: "취소" }), "가"), "[휴일 근무] 가 — 12/21(월) · 취소");
});

test("실서버(production + LEAVE_MAIL_LIVE=1)에서만 all@apollonworks.com 으로 보낸다", async (t) => {
  env(t, PROD);
  assert.equal(await all.notifyAllStaff(fakeAdmin(), notice()), true);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].to, "all@apollonworks.com");
  assert.match(sent[0].subject, /^\[오후 반차\] 가상직원 — 12\/21\(월\) 0\.5일 · 등록$/);
  assert.doesNotMatch(sent[0].html + sent[0].text, /사유|진단|증빙|연락처|010-|생리/);
});

test("베타·미리보기·로컬에서는 all@ 로 절대 나가지 않고 시험 주소로만 간다", async (t) => {
  for (const vercelEnv of ["preview", "development", undefined]) {
    env(t, { ...(vercelEnv ? { VERCEL_ENV: vercelEnv } : {}), LEAVE_MAIL_LIVE: "1", RESEND_API_KEY: "합성", RESEND_FROM_EMAIL: "test@example.invalid" });
    sent.length = 0;
    await all.notifyAllStaff(fakeAdmin(), notice());
    assert.equal(sent.length, 1, String(vercelEnv));
    assert.notEqual(sent[0].to, "all@apollonworks.com");
    assert.equal(sent[0].to, "tjlee@apollonworks.com");
    assert.match(sent[0].subject, /^\[시험\]/);
    assert.match(sent[0].text, /all@apollonworks\.com/); // 원래 받을 사람으로만 보인다
  }
});

test("실서버에서 LEAVE_MAIL_LIVE 가 없거나 발송 키가 없으면 보내지 않는다", async (t) => {
  env(t, { VERCEL_ENV: "production", RESEND_API_KEY: "합성", RESEND_FROM_EMAIL: "test@example.invalid" });
  const admin = fakeAdmin();
  assert.equal(await all.notifyAllStaff(admin, notice()), false);
  process.env.LEAVE_MAIL_LIVE = "1";
  delete process.env.RESEND_API_KEY;
  assert.equal(await all.notifyAllStaff(admin, notice()), false);
  assert.equal(sent.length, 0);
  assert.equal(admin.keys.size, 0);
});

test("같은 건 · 같은 내용은 한 번만, 내용이 바뀌면 새로 보낸다", async (t) => {
  env(t, PROD);
  const admin = fakeAdmin();
  assert.equal(await all.notifyAllStaff(admin, notice()), true);
  assert.equal(await all.notifyAllStaff(admin, notice()), false);
  admin.at("r1", "2026-12-22");
  assert.equal(await all.notifyAllStaff(admin, notice({ action: "수정", startOn: "2026-12-22", endOn: "2026-12-22" })), true);
  assert.equal(await all.notifyAllStaff(admin, notice({ action: "취소", startOn: "2026-12-22", endOn: "2026-12-22" })), true);
  assert.equal(sent.length, 3);
});

test("발송이 실패해도 예외를 던지지 않고, 다음 시도에서 다시 보낼 수 있다", async (t) => {
  env(t, PROD);
  const admin = fakeAdmin();
  resendMode = "throw";
  assert.equal(await all.notifyAllStaff(admin, notice()), false);
  resendMode = "error";
  assert.equal(await all.notifyAllStaff(admin, notice()), false);
  assert.equal(admin.keys.size, 0);
  resendMode = "ok";
  assert.equal(await all.notifyAllStaff(admin, notice()), true);
  const broken = { from() { throw new Error("DB 끊김"); } };
  assert.equal(await all.notifyAllStaff(broken, notice()), false);
});

const src = (file) => readFileSync(file, "utf8").replace(/\r\n/g, "\n");
const after = (text, marker) => text.slice(text.indexOf(marker));

test("노션 반영 시점마다 전사 알림을 부른다 (거부·대기에서는 부르지 않음)", () => {
  const requests = src("app/api/leave/requests/route.ts");
  assert.match(requests, /createNotionEvent\(gate\.admin[^\n]+\n[^\n]+mailConfirmed[^\n]+\n\s+await notifyAllStaff\([^\n]+action: "등록"/);

  const negative = src("lib/leave/decideNegative.ts");
  const rejectBlock = negative.slice(negative.indexOf("if (!approve) {"), negative.indexOf("const today = kstToday();", negative.indexOf("if (!approve) {")));
  assert.doesNotMatch(rejectBlock, /notifyAllStaff/);
  assert.match(after(negative, "createNotionEvent(admin"), /notifyAllStaff\(admin, \{[^\n]+action: "등록"/);

  assert.match(src("lib/leave/decideBirthday.ts"), /if \(approve\) await notifyAllStaff\([^\n]+action: "등록"/);

  const edit = src("lib/leave/request-edit.ts");
  assert.match(edit, /if \(cur\.status === "confirmed"\) await notifyAllStaff\(admin, \{[^\n]+action: "수정"/);
  assert.match(after(edit, "export async function cancelLeave"), /if \(cur\.status === "confirmed"\) await notifyAllStaff\(admin, \{[^\n]+action: "취소"/);

  const changeSrc = src("lib/leave/decideChange.ts");
  const birthdayBlock = changeSrc.slice(changeSrc.indexOf("if (birthday && result !== \"rejected\")"), changeSrc.indexOf("} else if (cur.weekend_id"));
  assert.match(birthdayBlock, /notifyAllStaff\([^\n]+action: cancel \? "취소" : "수정"/);

  const weekendSrc = src("lib/leave/decideWeekend.ts");
  assert.equal((weekendSrc.match(/notifyAllStaff\(/g) ?? []).length, 1); // 사전 승인 한 곳만 (완료 때는 없음)
  assert.match(weekendSrc.slice(weekendSrc.indexOf("if (pre) {"), weekendSrc.indexOf("if (first || final) {")), /if \(approved\) await notifyAllStaff\(admin, weekendNotice\([^\n]+"등록"\)\)/);
  const weekendEdit = src("lib/leave/weekend-edit.ts");
  assert.match(weekendEdit, /\["approved", "reported", "done"\]\.includes\(String\(row\.status\)\) && \(cancel \|\| dateChanged\)/);
  assert.match(weekendEdit, /if \(cancel\) await notifyAllStaff\([^\n]+"취소"\)/);
  assert.match(weekendEdit, /await holdWeekendRegistration\(admin, id, userId, workOn\);[^\n]*\n\s+await notifyAllStaff\(admin, \{ \.\.\.weekendNotice\(id, userId, workOn, "수정"\)/);
  assert.match(src("app/api/leave/weekend/route.ts"), /if \(autoApproved\) await notifyAllStaff\(gate\.admin, weekendNotice\([^\n]+"등록"\)\)/);
  assert.match(src("lib/leave/birthday-auto.ts"), /if \(!error\) \{\n\s+await notifyAllStaff\([^\n]+type: "birthday_half"[^\n]+action: "등록"/);
  assert.match(edit, /stamp: changeRequestId \?\? new Date\(\)\.toISOString\(\)/);
  assert.match(requests, /async function confirmMenstrual[\s\S]+?after\(\(\) => notifyAllStaff\([^\n]+type: "menstrual"[^\n]+action: "등록"/);

  const sick = src("app/api/leave/admin/sick/route.ts");
  const sickReject = sick.slice(sick.indexOf('if (body.action === "reject")'), sick.indexOf("if (r.end_on >= today)"));
  assert.match(sickReject, /notifyAllStaff\([^\n]+action: "취소"/);
  assert.equal((sick.match(/notifyAllStaff\(/g) ?? []).length, 1); // 최종 승인(연차/병가 나눔)은 일정 변화가 아니라 보내지 않음
});

test("보건 휴가는 「보건 휴가」로만 표기하고 「생리」 글자는 나가지 않는다", async (t) => {
  env(t, PROD);
  assert.equal(await all.notifyAllStaff(fakeAdmin(), notice({ type: "menstrual", days: 1 })), true);
  assert.match(sent[0].subject, /^\[보건 휴가\] /);
  assert.doesNotMatch(sent[0].subject + sent[0].html + sent[0].text, /생리/);
});

test("휴일 근무: 사전 승인 뒤에만 등록, 근무일 변경은 다시 신청 상태여도 수정 알림", async (t) => {
  env(t, PROD);
  const wk = (status, action) => all.notifyAllStaff(fakeAdmin({ w1: status }), all.weekendNotice("w1", USER, "2026-12-26", action));
  assert.equal(await wk("requested", "등록"), false);
  assert.equal(await wk("rejected", "등록"), false);
  assert.equal(await wk("approved", "등록"), true);
  assert.equal(await wk("requested", "수정"), true);
  assert.equal(await wk("cancelled", "취소"), true);
  assert.equal(sent[0].subject, "[휴일 근무] 가상직원 — 12/26(토) · 등록");
  // 같은 건 · 같은 근무일로 다시 승인돼도 등록 알림은 한 번
  const admin = fakeAdmin({ w1: "approved" });
  assert.equal(await all.notifyAllStaff(admin, all.weekendNotice("w1", USER, "2026-12-26", "등록")), true);
  assert.equal(await all.notifyAllStaff(admin, all.weekendNotice("w1", USER, "2026-12-26", "등록")), false);
});

test("이미 취소된 건 · 이름을 모르는 건은 보내지 않는다", async (t) => {
  env(t, PROD);
  assert.equal(await all.notifyAllStaff(fakeAdmin({ r1: "cancelled" }), notice()), false);
  assert.equal(await all.notifyAllStaff(fakeAdmin({ r1: "requested" }), notice({ action: "수정" })), false);
  assert.equal(await all.notifyAllStaff(fakeAdmin({ w1: "requested" }), notice({ source: "wk", id: "w1", type: "weekend_work" })), false);
  assert.equal(await all.notifyAllStaff(fakeAdmin(undefined, {}), notice()), false);
  assert.equal(sent.length, 0);
  // 취소 알림은 이미 취소된 상태에서 보낸다
  assert.equal(await all.notifyAllStaff(fakeAdmin({ r1: "cancelled" }), notice({ action: "취소" })), true);
});

test("같은 날짜로 되돌아가는 재수정도 이전 상태가 다르면 다시 보낸다", async (t) => {
  env(t, PROD);
  const admin = fakeAdmin();
  const edit = (from, to) => (admin.at("r1", to), notice({ action: "수정", startOn: to, endOn: to, stamp: from }));
  assert.equal(await all.notifyAllStaff(admin, edit("2026-12-21", "2026-12-22")), true);
  assert.equal(await all.notifyAllStaff(admin, edit("2026-12-22", "2026-12-23")), true);
  assert.equal(await all.notifyAllStaff(admin, edit("2026-12-23", "2026-12-22")), true);
  assert.equal(await all.notifyAllStaff(admin, edit("2026-12-23", "2026-12-22")), false); // 같은 변경 재시도
  assert.equal(sent.length, 3);
});
test("근무일 변경 알림 뒤 같은 날로 다시 사전 승인돼도 등록 알림은 다시 나가지 않는다", async (t) => {
  env(t, PROD);
  const admin = fakeAdmin({ w1: "approved" });
  await all.holdWeekendRegistration(admin, "w1", USER, "2026-12-27");
  assert.equal(await all.notifyAllStaff(admin, all.weekendNotice("w1", USER, "2026-12-27", "등록")), false);
  assert.equal(sent.length, 0);
});
test("보내기 직전 일정이 이미 다른 날짜로 바뀌었으면 지난 날짜의 등록 알림은 보내지 않는다", async (t) => {
  env(t, PROD);
  const admin = fakeAdmin().at("r1", "2026-12-22");
  assert.equal(await all.notifyAllStaff(admin, notice()), false);
  assert.equal(await all.notifyAllStaff(fakeAdmin().at("w1", "2026-12-27", "approved"), all.weekendNotice("w1", USER, "2026-12-26", "등록")), false);
  assert.equal(sent.length, 0);
});

test("발송이 늦어져도 정해진 시간 안에 돌아온다", async (t) => {
  env(t, PROD);
  t.mock.timers.enable({ apis: ["setTimeout"] });
  resendMode = "ok";
  const admin = fakeAdmin();
  const slow = { from: (table) => table === "profiles" ? { select() { return this; }, eq() { return this; }, maybeSingle() { return new Promise(() => {}); } } : admin.from(table) };
  const pending = all.notifyAllStaff(slow, notice());
  await Promise.resolve(); await Promise.resolve();
  t.mock.timers.tick(all.ALL_STAFF_WAIT_MS);
  assert.equal(await pending, false);
});
test("본문 한 문장(블루진 확정 문구): 등록", () => {
  const s = (extra) => all.allStaffSentence(notice(extra), "이택진");
  const tail = " 업무에 참고해 주세요.";
  assert.equal(s({ type: "annual", startOn: "2026-12-24", endOn: "2026-12-28", days: 3 }), "이택진님이 12/24(목)부터 12/28(월)까지 연차를 사용합니다." + tail);
  assert.equal(s({ type: "annual", days: 1 }), "이택진님이 12/21(월) 연차를 사용합니다." + tail);
  assert.equal(s({ type: "half_am" }), "이택진님이 12/21(월) 오전에 반차를 사용합니다." + tail);
  assert.equal(s({ type: "half_pm" }), "이택진님이 12/21(월) 오후에 반차를 사용합니다." + tail);
  assert.equal(s({ type: "birthday_half" }), "이택진님이 12/21(월) 생일 반차를 사용합니다." + tail);
  assert.equal(s({ type: "menstrual", days: 1 }), "이택진님이 12/21(월) 보건 휴가를 사용합니다." + tail);
  assert.equal(s({ source: "wk", type: "weekend_work", endOn: undefined, days: undefined, startOn: "2026-12-26" }), "이택진님이 12/26(토) 휴일 근무를 합니다." + tail);
  assert.equal(s({ type: "congrats", startOn: "2026-12-21", endOn: "2026-12-23", days: 3 }), "이택진님이 12/21(월)부터 12/23(수)까지 경조 휴가를 사용합니다." + tail);
  assert.equal(s({ type: "congrats", days: 1 }), "이택진님이 12/21(월) 경조 휴가를 사용합니다." + tail);
  assert.equal(s({ type: "sick_other", startOn: "2026-12-21", endOn: "2026-12-22", days: 2 }), "이택진님이 12/21(월)부터 12/22(화)까지 병가입니다." + tail);
  assert.equal(s({ type: "sick_work", days: 1 }), "이택진님이 12/21(월) 병가입니다." + tail);
});

test("본문 한 문장: 취소 · 변경", () => {
  const s = (extra) => all.allStaffSentence(notice(extra), "이택진");
  const tail = " 업무에 참고해 주세요.";
  assert.equal(s({ type: "annual", days: 1, action: "취소" }), "이택진님이 12/21(월) 연차를 취소하였습니다." + tail);
  assert.equal(s({ type: "half_pm", action: "취소" }), "이택진님이 12/21(월) 오후 반차를 취소하였습니다." + tail);
  assert.equal(s({ type: "menstrual", action: "취소" }), "이택진님이 12/21(월) 보건 휴가를 취소하였습니다." + tail);
  assert.equal(s({ type: "sick_other", action: "취소", endOn: "2026-12-22" }), "이택진님이 12/21(월)~12/22(화) 병가를 취소하였습니다." + tail);
  assert.equal(s({ source: "wk", type: "weekend_work", endOn: undefined, action: "취소", startOn: "2026-12-26" }), "이택진님이 12/26(토) 휴일 근무를 취소하였습니다." + tail);
  assert.equal(s({ type: "annual", action: "수정", startOn: "2026-12-22", endOn: "2026-12-22" }), "이택진님이 연차를 12/22(화)로 변경하였습니다." + tail);
  assert.equal(s({ type: "congrats", action: "수정", startOn: "2026-12-22", endOn: "2026-12-24" }), "이택진님이 경조 휴가를 12/22(화)~12/24(목)로 변경하였습니다." + tail);
  assert.equal(s({ type: "half_am", action: "수정" }), "이택진님이 오전 반차를 12/21(월)로 변경하였습니다." + tail);
});

test("메일 안에는 큰 제목·작은 글씨 반복 없이 한 문장 + 내 연차 기록 버튼만, 제목줄은 그대로", async (t) => {
  env(t, PROD);
  assert.equal(await all.notifyAllStaff(fakeAdmin(), notice({ startOn: "2026-12-21", endOn: "2026-12-21" })), true);
  const [mailSent] = sent;
  assert.equal(mailSent.subject, "[오후 반차] 가상직원 — 12/21(월) 0.5일 · 등록");
  assert.doesNotMatch(mailSent.html, /<h1/);
  const sentence = "가상직원님이 12/21(월) 오후에 반차를 사용합니다. 업무에 참고해 주세요.";
  assert.equal(mailSent.html.split(sentence).length - 1, 1);
  assert.doesNotMatch(mailSent.html, /가상직원 — |\[오후 반차\]|가상직원 · /);
  assert.match(mailSent.html, /href="https:\/\/[^"]+\/leave\/annual\/history"[^>]*>연차대장 보기</);
  assert.doesNotMatch(mailSent.html, /href="[^"]+\/leave\/annual"/);
  assert.match(mailSent.text, new RegExp("^" + sentence.replace(/[()]/g, "\\$&")));
  assert.doesNotMatch(mailSent.html + mailSent.text, /생리|사유|진단|증빙|010-/);
});