import assert from "node:assert/strict";
import { test } from "node:test";
import * as crypto from "node:crypto";
import * as asyncHooks from "node:async_hooks";
import { registerHooks } from "node:module";
import { readFileSync } from "node:fs";
import { fakeDb, loadTs } from "../luna/helpers.cjs";

const hooks = registerHooks({
  resolve(name, context, resolve) {
    if (name.startsWith("@/")) return resolve("../../" + name.slice(2) + ".ts", context);
    if (context.parentURL?.endsWith(".ts") && name.startsWith(".")) return resolve(name + ".ts", context);
    return resolve(name, context);
  }
});
const annual = await import("../../lib/leave/annual.ts");
const action = await import("../../lib/leave/mail-action.ts");
const change = await import("../../lib/leave/change-request.ts");
const ledger = await import("../../lib/leave/ledger-db.ts");
const weekend = await import("../../lib/leave/weekend-approver.ts");
const staff = await import("../../lib/leave/staff-status.ts");
const rules = await import("../../lib/leave/rules.ts");
hooks.deregister();

const sent = [];
class Resend {
  emails = { send: async message => { sent.push(message); return {}; } };
}
const mail = loadTs("lib/leave/mail.ts", {
  "./rules": rules, "./staff-status": staff, "./ledger-db": { ...ledger, kstToday: () => "2026-12-15" }, "./change-request": change,
  "./names": {}, "./weekend-approver": weekend, "node:crypto": crypto, "node:async_hooks": asyncHooks,
  "@/lib/leave/mail-action": action, resend: { Resend },
  "@/lib/luna-admin/schedule": { HUB_PUBLIC_ORIGIN: "https://example.invalid" }
});

test("예상 부여분은 화면에만 더하고 판정 잔액은 유지한다", () => {
  const base = { carry: 6.5, used: 5, remaining: 1.5, uses: [] };
  const result = annual.forecastBalance("2020-06-11", 2027, base);
  assert.equal(result.grant, 17);
  assert.equal(result.remaining, 18.5);
  assert.equal(base.remaining, 1.5);
  assert.equal(annual.forecastBalance(null, 2027, base).remaining, null);
  assert.equal(annual.forecastBalance("2026-11-15", 2027, base).grant, 25);
});

test("보건 휴가 사용은 여성만 표시하고 신청 카드 명칭을 보건 휴가로 쓴다", () => {
  assert.deepEqual(["M", null, undefined, "F"].map(annual.showHealthLeave), [false, false, false, true]);
  const source = readFileSync("components/leave-annual/my-leave.tsx", "utf8");
  assert.match(source, /FILTERS\.filter.*value !== "menstrual" \|\| data.me.showHealth/);
  assert.match(source, /data.me.showHealth && <div><dt>보건 휴가 사용/);
  assert.doesNotMatch(source, /생리|판정 기준|아직 부여 전/);
  assert.match(readFileSync("components/leave-annual/views.tsx", "utf8"), /<h2>보건 휴가/);
  assert.equal(mail.KIND_MAIL.menstrual, "보건 휴가");
});

test("빈 메일 행과 동일한 변화는 생략하고 영 일은 유지한다", () => {
  const html = mail.requestTable({ owner: { name: "가상" }, type: "menstrual", days: 0, state: "완료", reason: " - " });
  assert.doesNotMatch(html, />\s*-\s*<|사유|처리자|리프레시|처리 결과| · -/);
  assert.match(html, /0.00일/);
  const box = mail.changeComparison([["날짜", "기존일", "변경일"], ["일수", "1일", "1일"]]);
  assert.match(box, /기존 → 변경/);
  assert.match(box, /<s>기존일<\/s> →/);
  assert.doesNotMatch(box, /일수/);
  assert.match(mail.changeComparison([["일수", "1일", "2일"]]), /일수.*<s>1일<\/s> → <b.*2일/);
});

const item = { kind: "negative", id: crypto.randomUUID(), actor: crypto.randomUUID(), version: "합성" };
const row = { id: item.id, user_id: "user", leave_type: "annual", status: "requested", days: 1, start_on: "2026-12-21", end_on: "2026-12-21" };
const env = (t, values) => {
  for (const [key, value] of Object.entries(values)) {
    const before = process.env[key];
    t.after(() => { if (before == null) delete process.env[key]; else process.env[key] = before; });
    process.env[key] = value;
  }
};

test("서명 검증, 7일 만료 경계, 위조와 재사용 거부", async t => {
  env(t, { LEAVE_MAIL_ACTION_SECRET: crypto.randomUUID() });
  const now = Date.now();
  const token = action.signAction(item, now);
  const ticket = action.verifyAction(token, now);
  assert.equal(ticket.actor, item.actor);
  assert.equal(action.verifyAction(token, now + 7 * 86400000), null);
  assert.ok(action.verifyAction(token, now + 7 * 86400000 - 1));
  assert.equal(action.verifyAction("x" + token), null);
  assert.equal(action.verifyAction(token.slice(0, -1) + "!"), null);
  const keys = new Set();
  const db = { from: () => ({ insert({ nonce }) {
    const error = keys.has(nonce);
    keys.add(nonce);
    return { error };
  } }) };
  assert.deepEqual(await Promise.all([action.consumeAction(db, ticket), action.consumeAction(db, ticket)]), [true, false]);
});

test("비밀값 또는 표가 없으면 허브로 연결하고 미리보기는 지정 수신처에만 보낸다", async t => {
  env(t, { VERCEL_ENV: "preview", LEAVE_MAIL_ACTION_SECRET: "", RESEND_API_KEY: "합성", RESEND_FROM_EMAIL: "test@example.invalid" });
  const db = fakeDb({ leave_requests: [row], profiles: [{ id: item.actor, email: "review@example.invalid" }],
    leave_staff: [{ user_id: item.actor, position: "대표" }] });
  const from = db.from;
  db.from = name => { const q = from(name); q.or = () => q; return q; };
  const notify = () => mail.notifyNegativeRequest(db, row.user_id, row.id, row.leave_type, row.start_on, row.end_on,
    { balanceYear: "2026", remainingBefore: 0, days: 1 });
  assert.equal(action.signAction(item), null);
  await notify();
  assert.match(sent.at(-1).html, /허브에서 처리/);
  assert.doesNotMatch(sent.at(-1).html, /mail-action/);
  process.env.LEAVE_MAIL_ACTION_SECRET = crypto.randomUUID();
  assert.equal(await action.approvalLink(fakeDb({}, { leave_mail_action_tokens: true }), item.kind, item.id, item.actor), undefined);
  await notify();
  const message = sent.at(-1);
  assert.equal(message.to, "tjlee@apollonworks.com");
  assert.match(message.subject, /^\[시험\]/);
  assert.match(message.html, /원래 받을 사람/);
  assert.match(message.html, /반려 · 의견 쓰기 →/);
  const token = message.html.match(/mail-action\?token=([\w.-]+)/)[1];
  const ticket = action.verifyAction(token);
  assert.ok(action.matchesApproval(ticket.version, row));
  assert.ok(!action.matchesApproval(ticket.version, { ...row, days: 2 }));
  assert.ok(!message.html.includes(process.env.LEAVE_MAIL_ACTION_SECRET));
});

test("확인 화면은 조회만 하고 제출은 서명된 승인자로 한 번만 처리한다", async t => {
  env(t, { LEAVE_MAIL_ACTION_SECRET: crypto.randomUUID() });
  const used = [];
  const decisions = [];
  let attempts = 0;
  const db = fakeDb({ leave_requests: [row], leave_mail_action_tokens: used });
  db.auth = { admin: { getUserById: async id => ({ data: { user: { id } } }) } };
  const from = db.from;
  db.from = name => {
    const query = from(name);
    query.delete = () => ({ eq(key, value) {
      assert.equal(key, "nonce");
      assert.equal(used[0].nonce, value);
      used.pop();
      return { error: null };
    } });
    query.insert = entry => {
      if (used.some(r => r.nonce === entry.nonce)) return { error: true };
      used.push(entry);
      return { error: null };
    };
    return query;
  };
  const route = loadTs("app/api/leave/mail-action/route.ts", {
    "@/lib/auth/get-api-user": { getServiceSupabase: () => db },
    "@/lib/leave/access": { isLeaveCeo: async () => true, checkLeaveAccess: async (admin, user) => ({ admin, user }) },
    "@/lib/leave/mail-action": action, "@/lib/leave/change-request": change, "@/lib/leave/mail": mail,
    "@/lib/leave/decideBirthday": {}, "@/lib/leave/decideWeekend": {}, "@/lib/leave/decideChange": {},
    "@/lib/leave/weekend-approver": {}, "@/lib/mail/hub-email": { escapeHtml: String },
    "@/lib/leave/decideNegative": { decideNegative: async (gate, body) => {
      if (++attempts === 1) throw new Error("합성 예외");
      if (attempts === 2) return Response.json({ ok: false }, { status: 409 });
      decisions.push({ actor: gate.user.id, ...body });
      return Response.json({ ok: true });
    } }
  });
  const path = await action.approvalLink(db, item.kind, item.id, item.actor);
  const url = new URL(path, "https://example.invalid");
  const token = url.searchParams.get("token");
  const submit = () => route.POST(new Request(url, { method: "POST",
    body: new URLSearchParams({ token, confirm: "approve", action: "reject", actor: "다른 사람", days: "30" }) }));
  const get = () => route.GET(new Request(url));
  assert.match(await (await get()).text(), /승인합니다/);
  assert.equal((await get()).status, 200);
  assert.equal(used.length + decisions.length, 0);
  assert.equal((await submit()).status, 503);
  assert.equal(used.length, 0);
  assert.equal((await submit()).status, 409);
  assert.equal(used.length, 0);
  assert.equal((await submit()).status, 200);
  assert.equal((await submit()).status, 409);
  assert.equal((await get()).status, 409);
  assert.equal(used[0].approver_id, item.actor);
  assert.deepEqual(decisions, [{ actor: item.actor, id: row.id, action: "approve", startOn: row.start_on, endOn: row.end_on, days: 1 }]);
});

test("퇴사일 당일까지 통과하고 다음 날에는 안내 화면과 접근 거부만 반환한다", async t => {
  env(t, { NEXT_PUBLIC_SUPABASE_URL: "https://example.invalid", SUPABASE_SECRET_KEY: "합성", NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "합성" });
  const record = { user_id: "가상", leave_date: staff.kstToday() };
  const profile = { id: record.user_id, role: "멤버" };
  const db = fakeDb({ leave_staff: [record], profiles: [profile] });
  let sessionUser = { id: record.user_id };
  const signedOut = [];
  const { updateSession } = loadTs("lib/supabase/middleware.ts", {
    "@/lib/leave/staff-status": staff, "@/lib/leave/rules": rules,
    "@supabase/supabase-js": { createClient: () => db },
    "@supabase/ssr": { createServerClient: () => ({ auth: { getUser: async () => ({ data: { user: sessionUser } }), signOut: async options => signedOut.push(options) } }) },
    "@/lib/auth/website-tester": { getProfileRole: async () => "멤버", isWebsiteTesterRole: () => false },
    "next/server": { NextResponse: { next: () => "통과", redirect: url => url.pathname, json: Response.json } }
  });
  const visit = pathname => updateSession({ nextUrl: { pathname }, url: "https://example.invalid" + pathname });
  assert.equal(await visit("/hub"), "통과");
  assert.equal(await visit("/departed"), "/");
  sessionUser = null;
  assert.equal(await visit("/departed"), "/");
  sessionUser = { id: record.user_id };
  record.leave_date = "2020-01-01";
  assert.equal(await visit("/hub"), "/departed");
  assert.equal(await visit("/settings"), "/departed");
  assert.equal((await visit("/api/leave/requests")).status, 403);
  assert.equal(await visit("/departed"), "통과");
  assert.deepEqual(signedOut, [{ scope: "local" }]);
  record.leave_date = null;
  profile.status = "퇴사";
  assert.equal(await visit("/hub"), "/departed");
  record.user_id = profile.id = [...rules.LEAVE_TEST_USER_IDS][0];
  sessionUser = { id: record.user_id };
  assert.equal(await visit("/hub"), "/departed");
  profile.status = "근무";
  assert.equal(await visit("/hub"), "통과");
  record.leave_date = "2020-01-01";
  assert.equal(await visit("/hub"), "/departed");
});

test("운영 확정 메일에는 시험 표시와 노션 준비 문구를 넣지 않는다", async t => {
  env(t, { VERCEL_ENV: "production", LEAVE_MAIL_LIVE: "1", RESEND_API_KEY: "합성", RESEND_FROM_EMAIL: "test@example.invalid" });
  const db = fakeDb({ leave_requests: [row], profiles: [{ id: row.user_id, email: "owner@example.invalid" }],
    leave_staff: [{ user_id: row.user_id }] });
  const send = () => mail.sendLeaveConfirmedMail(db, row.user_id, { id: row.id, type: "annual", startOn: row.start_on,
    endOn: row.end_on, days: 1, remainingAfter: 6, daysInBalanceYear: 1, notion: "skipped", balanceYear: "2026" });
  await send();
  assert.equal(sent.at(-1).to, "owner@example.invalid");
  assert.doesNotMatch(sent.at(-1).html + sent.at(-1).subject, /시험|원래 받을 사람|노션 등록은 오픈 뒤|>\s*-\s*</);
  process.env.VERCEL_ENV = "preview";
  await send();
  assert.match(sent.at(-1).html, /노션 등록은 오픈 뒤/);
  assert.equal(sent.at(-1).to, "tjlee@apollonworks.com");
});

test("생일 반차 수정 요청과 처리 결과는 바뀐 날짜만 비교하고 요청 사유와 잔액을 남긴다", async t => {
  env(t, { VERCEL_ENV: "preview", LEAVE_MAIL_ACTION_SECRET: crypto.randomUUID(), RESEND_API_KEY: "합성", RESEND_FROM_EMAIL: "test@example.invalid" });
  const orig = { ...row, leave_type: "birthday_half", status: "confirmed", days: 0.5 };
  const request = { id: crypto.randomUUID(), request_id: row.id, user_id: row.user_id, status: "open", request_kind: "change",
    new_start_on: "2026-12-22", new_end_on: "2026-12-22", new_half: "pm", reason: "일정 변경" };
  const db = fakeDb({ leave_requests: [orig], leave_change_requests: [request],
    profiles: [{ id: item.actor, email: "review@example.invalid" }, { id: row.user_id, email: "owner@example.invalid" }],
    leave_staff: [{ user_id: item.actor, position: "대표" }, { user_id: row.user_id, hire_date: "2020-01-01" }] });
  const from = db.from;
  db.from = name => { const q = from(name); q.or = () => q; return q; };
  await mail.notifyCeoChangeRequest(db, "가상", request.id, orig.leave_type, orig.start_on, orig.end_on);
  const before = sent.at(-1).html;
  assert.match(before, /mail-action/);
  await mail.sendChangeResultMail(db, row.user_id, row.id, orig.start_on, "changed", request.new_start_on, request.new_end_on,
    null, orig.leave_type, { orig, target: change.readChangeTarget(request) });
  const after = sent.at(-1).html;
  assert.doesNotMatch(after, /mail-action/);
  for (const html of [before, after]) {
    assert.match(html, /<s>2026년 12월 21일.*<\/s> → <b.*2026년 12월 22일/);
    assert.equal(html.match(/일수/g)?.length, 1);
    assert.match(html, /일정 변경/);
    assert.match(html, /처리 뒤 남은 연차/);
    assert.doesNotMatch(html, /일수 변화|0.50일 →|>\s*-\s*</);
  }
});

test("보고 시간을 수정한 건과 처리된 건에는 승인 링크를 만들지 않는다", async t => {
  env(t, { LEAVE_MAIL_ACTION_SECRET: crypto.randomUUID() });
  const report = { id: row.id, status: "reported", hours: 5, recognized_hours: null };
  const db = fakeDb({ leave_weekend_work: [report] });
  const link = () => action.approvalLink(db, "final", row.id, item.actor);
  assert.ok(await link());
  report.recognized_hours = 4;
  assert.equal(await link(), undefined);
  report.recognized_hours = 5;
  report.status = "done";
  assert.equal(await link(), undefined);
});

test("재직 중인 이전 담당자 대신 현재 담당자 또는 대표에게만 보고 승인 메일을 보낸다", async t => {
  env(t, { VERCEL_ENV: "production", LEAVE_MAIL_LIVE: "1", RESEND_API_KEY: "합성", RESEND_FROM_EMAIL: "test@example.invalid", LEAVE_MAIL_ACTION_SECRET: crypto.randomUUID() });
  const project = { id: "사업", sv_user_id: "신임" };
  const report = { id: row.id, user_id: row.user_id, project_id: project.id, work_on: "2026-12-12",
    status: "reported", leader_approved_by: "전임", sv_id: "전임", report_first_approved_at: null, hours: 5 };
  const profiles = ["전임", "신임", "대표"].map((id, i) => ({ id, name: id, email: i + "@example.invalid" }));
  const db = fakeDb({ profiles, hub_projects: [project], leave_weekend_work: [report],
    leave_staff: profiles.map(({ id }) => ({ user_id: id, position: id === "대표" ? id : "직원" })) });
  const from = db.from;
  db.from = name => { const q = from(name); q.or = () => q; return q; };
  for (const sv of ["신임", null]) {
    project.sv_user_id = sv;
    const approval = (await weekend.loadWeekendApprovals(db, [report])).get(report.id);
    assert.equal(approval.approverId, sv);
    assert.equal(weekend.canReviewWeekend(approval, "전임", false), false);
    assert.equal(weekend.canReviewWeekend(approval, "신임", false), !!sv);
    assert.equal(weekend.canReviewWeekend(approval, "대표", true), true);
    const count = sent.length;
    await mail.notifyWeekendReportReview(db, report);
    assert.deepEqual(sent.slice(count).map(m => m.to), [profiles[sv ? 1 : 2].email]);
    const ticket = action.verifyAction(sent.at(-1).html.match(/mail-action\?token=([\w.-]+)/)[1]);
    assert.equal(ticket.actor, sv ?? "대표");
    assert.equal(ticket.kind, approval.stage);
  }
});

test("휴일 근무 처리는 객체가 아닌 본문을 승인 판정 전에 거부한다", async () => {
  const route = loadTs("app/api/leave/weekend/[id]/route.ts", {
    "next/server": { NextResponse: { json: Response.json } },
    "@/lib/leave/decideWeekend": {}, "@/lib/leave/access": {}
  });
  for (const value of [null, [], 0, true, "승인"]) {
    const response = await route.POST({ json: async () => value }, { params: Promise.resolve({ id: "0".repeat(36) }) });
    assert.equal(response.status, 400);
  }
});

test("대표 수정 요청 메일은 원본을 제외하고 연장 후 연도별 장부 잔여를 표시한다", async t => {
  env(t, { VERCEL_ENV: "preview", LEAVE_MAIL_ACTION_SECRET: "", RESEND_API_KEY: "합성", RESEND_FROM_EMAIL: "test@example.invalid" });
  const original = { ...row, status: "confirmed", start_on: "2026-12-14", end_on: "2026-12-16", days: 3 };
  const db = fakeDb({
    leave_requests: [original],
    leave_change_requests: [{ id: "수정", request_id: row.id, user_id: row.user_id, request_kind: "change",
      created_at: "2026-12-15T00:00:00Z", new_start_on: original.start_on, new_end_on: "2027-01-04" }],
    profiles: [{ id: item.actor, email: "review@example.invalid" }],
    leave_staff: [{ user_id: item.actor, position: "대표" }, { user_id: row.user_id, hire_date: "2020-06-11" }],
    leave_grants: [{ id: "부여", user_id: row.user_id, kind: "annual", year: 2026, granted_on: "2026-01-01", expires_on: "2026-12-31", days: 17 }]
  });
  const from = db.from;
  db.from = name => { const q = from(name); q.or = () => q; return q; };
  await mail.notifyCeoChangeRequest(db, "합성", "수정", "annual", original.start_on, original.end_on);
  assert.match(sent.at(-1).html, /2026년 3\.00일 · 2027년 18\.00일/);
});

test("신청자 칸은 소속과 직위가 같으면 한 번만 쓴다 (이택진 · 대표)", async t => {
  env(t, { VERCEL_ENV: "preview", LEAVE_MAIL_ACTION_SECRET: "", RESEND_API_KEY: "합성", RESEND_FROM_EMAIL: "test@example.invalid" });
  const build = (dept, position) => {
    const db = fakeDb({ leave_requests: [row], profiles: [{ id: item.actor, email: "review@example.invalid" }, { id: row.user_id, name: "이택진", email: "owner@example.invalid" }],
      leave_staff: [{ user_id: item.actor, position: "대표" }, { user_id: row.user_id, dept, position }] });
    const from = db.from;
    db.from = name => { const q = from(name); q.or = () => q; return q; };
    return mail.notifyNegativeRequest(db, row.user_id, row.id, row.leave_type, row.start_on, row.end_on, { balanceYear: "2026", remainingBefore: 0, days: 1 });
  };
  await build("대표", "대표");
  assert.match(sent.at(-1).html, /이택진 · 대표</);
  assert.doesNotMatch(sent.at(-1).html, /대표 · 대표/);
  await build("개발팀", "대표");
  assert.match(sent.at(-1).html, /이택진 · 개발팀 · 대표</);
});