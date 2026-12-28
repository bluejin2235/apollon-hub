// 건강검진 반차 (블루진 12-28): 반일만 · 연차 차감 없음 · 신청 즉시 확정 · 사유는 저장하지 않는다.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { test } from "node:test";
import { fakeDb, loadTs } from "../luna/helpers.cjs";

const hooks = registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith("@/")) return nextResolve("../../" + specifier.slice(2) + ".ts", context);
    if (context.parentURL?.endsWith(".ts") && specifier.startsWith(".")) return nextResolve(specifier + ".ts", context);
    return nextResolve(specifier, context);
  }
});
const ledgerModule = await import("../../lib/leave/ledger-db.ts");
const { loadLedger } = ledgerModule;
const { recalcCarryAfter } = await import("../../lib/leave/carry.ts");
const rules = await import("../../lib/leave/rules.ts");
const calc = await import("../../lib/leave/calc.ts");
const birthday = await import("../../lib/leave/birthday.ts");
const change = await import("../../lib/leave/change-request.ts");
const all = await import("../../lib/leave/all-mail.ts");
const phase = await import("../../lib/leave/in-progress-edit.ts");
hooks.deregister();

const today = "2026-12-14";
const userId = "synthetic";
const holidays = new Set(["2027-01-01"]);
const annual = (start, end = start, days = 1) => ({
  id: start, user_id: userId, leave_type: "annual", status: "confirmed", start_on: start, end_on: end, days
});
const health = (date, type = "health_am") => ({
  id: "h-" + date, user_id: userId, leave_type: type, status: "confirmed", start_on: date, end_on: date, days: 0.5
});
function fixture(requests = [], errors = {}) {
  return fakeDb({
    leave_staff: [{ user_id: userId, hire_date: "2020-06-11", leave_date: null }],
    leave_grants: [{ id: "annual-2026", user_id: userId, kind: "annual", year: 2026, granted_on: "2026-01-01", expires_on: "2026-12-31", days: 17 }],
    leave_requests: requests,
    leave_holidays: [{ holiday_on: "2027-01-01", kind: "public", days: 1 }],
    leave_weekend_work: []
  }, errors);
}

test("종류 값: 오전 · 오후 두 가지이고 신청 종류 목록에 들어 있다", () => {
  assert.deepEqual([...rules.HEALTH_CHECK_TYPES], ["health_am", "health_pm"]);
  assert.ok(rules.HEALTH_CHECK_TYPES.every((type) => rules.LEAVE_TYPES.includes(type) && rules.NO_DEDUCT_TYPES.includes(type)));
  assert.equal(rules.healthCheckType("am"), "health_am");
  assert.equal(rules.healthCheckType("pm"), "health_pm");
  assert.equal(rules.healthCheckType("full"), null); // 종일은 없다
  assert.equal(rules.healthCheckText("health_pm"), "건강검진 반차 · 오후");
  assert.equal(rules.healthCheckText("half_pm"), null);
});

test("반일만: 근무일 하루 0.5일, 여러 날 · 주말 · 공휴일은 안 된다", () => {
  for (const type of rules.HEALTH_CHECK_TYPES) {
    assert.equal(rules.requestDays(type, "2027-01-08", "2027-01-08", holidays), 0.5);
    assert.equal(rules.requestDays(type, "2027-01-08", "2027-01-11", holidays), null); // 여러 날
    assert.equal(rules.requestDays(type, "2027-01-09", "2027-01-09", holidays), null); // 토요일
    assert.equal(rules.requestDays(type, "2027-01-01", "2027-01-01", holidays), null); // 공휴일
  }
});

test("연차 잔여 · 마이너스 · 내년 판정에 들어가지 않는다", async () => {
  const base = [annual("2026-12-01", "2026-12-18", 13.5), annual("2027-01-18", "2027-01-22", 5)];
  const withHealth = [...base, health("2026-12-21"), health("2026-12-22", "health_pm"), health("2027-01-05"), health("2027-02-03", "health_pm")];
  const options = { approval: { date: "2027-01-08", endOn: "2027-01-08", days: 1 }, includeNextYearBalance: true };
  const plain = await loadLedger(fixture(base), userId, today, options);
  const mixed = await loadLedger(fixture(withHealth), userId, today, options);
  assert.equal(mixed.totalRemaining, plain.totalRemaining);
  assert.equal(mixed.debt, plain.debt);
  assert.deepEqual(mixed.approval, plain.approval);
  assert.deepEqual(mixed.nextYearBalance, plain.nextYearBalance);
  assert.ok(!mixed.uses.some((use) => use.id.includes("h-")));

  // 연차를 다 쓴 사람도 건강검진 반차로는 마이너스가 생기지 않는다
  const empty = [annual("2026-12-01", "2026-12-23", 17)];
  const before = await loadLedger(fixture(empty), userId, today);
  const after = await loadLedger(fixture([...empty, health("2026-12-28")]), userId, today);
  assert.equal(before.totalRemaining, 0);
  assert.equal(after.totalRemaining, 0);
  assert.equal(after.debt, 0);
});

function route(admin, sent = []) {
  return loadTs("app/api/leave/requests/route.ts", {
    "next/server": { NextResponse: { json: Response.json }, after: () => {} },
    "@/lib/leave/access": { requireLeaveUser: async () => ({ admin, user: { id: userId } }) },
    "@/lib/leave/mail": { leaveMailLive: () => false },
    "@/lib/leave/request-confirmation": {
      createNotionEvent: async (...args) => { sent.push(["notion", args[3]]); return "skipped"; },
      mailConfirmed: async (...args) => { sent.push(["mail", args[3]]); }
    },
    "@/lib/leave/all-mail": { notifyAllStaff: async (_admin, notice) => { sent.push(["all", notice.type, notice.days]); } },
    "@/lib/leave/request-overlap": { findLeaveOverlap: async () => ({ data: [], error: null }) },
    "@/lib/leave/ledger-db": { ...ledgerModule, kstToday: () => today, loadLedger: async () => { throw new Error("건강검진 반차는 장부를 읽지 않는다"); } },
    "@/lib/leave/calc": calc,
    "@/lib/leave/carry": { recalcCarryAfter },
    "@/lib/leave/rules": rules,
    "@/lib/leave/birthday": birthday,
    "@/lib/leave/menstrual": {},
    "@/lib/leave/annual": {},
    "@/lib/leave/edit": {},
    "@/lib/leave/cert": {},
    "@/lib/leave/congrats": {},
    "@/lib/leave/request-edit": {}
  });
}

test("신청 즉시 확정: 대표 승인 · 공제 동의 없이 0.5일, 사유는 보내도 저장하지 않는다", async () => {
  const admin = fixture([annual("2026-12-01", "2026-12-23", 17)]); // 남은 연차 0일이어도 확정
  const sent = [];
  const { POST } = route(admin, sent);
  const response = await POST({ json: async () => ({ leaveType: "health_pm", startOn: "2027-01-08", endOn: "2027-01-08", reason: "위내시경", negativeConsent: true }) });
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.deepEqual({ status: body.status, days: body.days, warnNegative: body.warnNegative }, { status: "confirmed", days: 0.5, warnNegative: false });
  const [saved] = admin.calls.filter((call) => call.mutation);
  assert.equal(saved.table, "leave_requests");
  assert.deepEqual({ type: saved.mutation.leave_type, start: saved.mutation.start_on, end: saved.mutation.end_on, days: saved.mutation.days, status: saved.mutation.status, reason: saved.mutation.reason },
    { type: "health_pm", start: "2027-01-08", end: "2027-01-08", days: 0.5, status: "confirmed", reason: null });
  assert.equal(Object.hasOwn(saved.mutation, "negative_consent_at"), false);
  assert.ok(!JSON.stringify(saved.mutation).includes("위내시경"));
  assert.deepEqual(sent, [["notion", "health_pm"], ["mail", "health_pm"], ["all", "health_pm", 0.5]]);
});

test("종일 · 여러 날 · 주말은 거절하고 저장하지 않는다", async () => {
  const admin = fixture();
  const { POST } = route(admin);
  for (const body of [
    { leaveType: "health_am", startOn: "2027-01-08", endOn: "2027-01-11" },
    { leaveType: "health_am", startOn: "2027-01-09", endOn: "2027-01-09" },
    { leaveType: "health_full", startOn: "2027-01-08", endOn: "2027-01-08" },
    { leaveType: "health_am", startOn: "2027-01-08", endOn: "2027-01-08", preview: true }
  ]) {
    const response = await POST({ json: async () => body });
    assert.equal(response.status, 400, JSON.stringify(body));
  }
  assert.equal(admin.calls.filter((call) => call.mutation).length, 0);
});

test("DB 종류 제약이 아직 안 바뀌었으면 이유를 알려 준다", async () => {
  const admin = fixture();
  const from = admin.from;
  admin.from = (table) => {
    const query = from(table);
    if (table === "leave_requests") query.insert = () => ({ select: () => ({ single: async () => ({ data: null, error: { code: "23514", message: "leave_requests_leave_type_check" } }) }) });
    return query;
  };
  const { POST } = route(admin);
  const response = await POST({ json: async () => ({ leaveType: "health_am", startOn: "2027-01-08", endOn: "2027-01-08" }) });
  assert.equal(response.status, 409);
  const body = await response.json();
  assert.equal(body.code, "health_check_unavailable");
  assert.equal(body.error, rules.HEALTH_CHECK_DB_PENDING);
});

// 블루진 12-28: 「건강검진은 1년에 한 번만 할 수 있도록 하면 돼. 나한테 승인받을 필요 없고.」
const post = (admin, body, sent) => route(admin, sent).POST({ json: async () => body });
const mutations = (admin) => admin.calls.filter((call) => call.mutation);

test("1년에 한 번: 같은 해 두 번째 신청은 거절한다 (오전 · 오후 합쳐서)", async () => {
  for (const status of ["confirmed", "requested"]) {
    const admin = fixture([{ ...health("2027-01-08", "health_am"), status }]);
    for (const leaveType of ["health_am", "health_pm"]) {
      const response = await post(admin, { leaveType, startOn: "2027-11-02", endOn: "2027-11-02" });
      assert.equal(response.status, 409, status + " " + leaveType);
      const body = await response.json();
      assert.equal(body.code, "health_check_limit");
      assert.equal(body.usedOn, "2027-01-08");
      assert.equal(body.error, "2027년 건강검진 반차는 이미 신청했습니다 (1월 8일). 건강검진 반차는 1년에 한 번만 쓸 수 있습니다.");
    }
    assert.equal(mutations(admin).length, 0);
  }
});

test("1년에 한 번: 취소 · 반려된 건은 세지 않아 다시 신청할 수 있다", async () => {
  const admin = fixture([{ ...health("2027-01-08"), status: "cancelled" }, { ...health("2027-02-03"), id: "h-2", status: "rejected" }]);
  const response = await post(admin, { leaveType: "health_pm", startOn: "2027-03-02", endOn: "2027-03-02" });
  assert.equal(response.status, 200);
  assert.equal((await response.json()).status, "confirmed"); // 승인 없이 바로 확정
  assert.equal(mutations(admin).length, 1);
});

test("1년에 한 번: 해가 다르면 각각 신청할 수 있다", async () => {
  const admin = fixture([health("2026-12-21")]);
  const next = await post(admin, { leaveType: "health_am", startOn: "2027-01-08", endOn: "2027-01-08" });
  assert.equal(next.status, 200);
  const same = await post(admin, { leaveType: "health_am", startOn: "2026-12-28", endOn: "2026-12-28" });
  assert.equal(same.status, 409);
  assert.equal((await same.json()).usedOn, "2026-12-21");
  // 다른 사람의 기록 · 다른 종류(반차 · 보건 휴가)는 세지 않는다
  const others = fixture([{ ...health("2027-01-05"), user_id: "other" }, { ...health("2027-01-06"), id: "half", leave_type: "half_am" }]);
  assert.equal((await post(others, { leaveType: "health_am", startOn: "2027-01-08", endOn: "2027-01-08" })).status, 200);
});

test("1년에 한 번: 본인 건을 수정할 때는 자기 자신을 세지 않는다", async () => {
  const limit = loadTs("lib/leave/health-check.ts", { "@/lib/leave/rules": rules });
  const admin = fixture([health("2027-01-08"), health("2026-12-21")]);
  // 날짜 · 오전↔오후 수정: 같은 해 안에서 옮기는 것은 통과
  assert.equal(await limit.healthCheckUsedInYear(admin, userId, "2027-03-02", "h-2027-01-08"), undefined);
  // 자기 자신이 아니면 막힌다
  assert.equal((await limit.healthCheckUsedInYear(admin, userId, "2027-03-02"))?.startOn, "2027-01-08");
  // 이미 쓴 다른 해로 옮기는 수정은 막힌다
  assert.equal((await limit.healthCheckUsedInYear(admin, userId, "2026-12-28", "h-2027-01-08"))?.startOn, "2026-12-21");
  // 화면 안내용: 올해부터 이미 쓴 해
  assert.deepEqual(await limit.healthCheckUsedYears(admin, userId, today), { 2026: "2026-12-21", 2027: "2027-01-08" });
  // 확인에 실패하면 통과시키지 않는다
  assert.equal(await limit.healthCheckUsedInYear(fixture([], { leave_requests: { message: "합성 실패" } }), userId, "2027-03-02"), null);
  const source = readFileSync(new URL("../../lib/leave/request-edit.ts", import.meta.url), "utf8");
  assert.match(source, /healthCheckUsedInYear\(admin, targetId, startOn, id\)/);
});

test("1년에 한 번: 신청 화면은 날짜를 고르기 전에 이미 쓴 해를 안내하고 막는다", () => {
  const source = readFileSync(new URL("../../components/leave-annual/health-check-view.tsx", import.meta.url), "utf8");
  assert.match(source, /\/api\/leave\/requests\?healthCheckUsage/);
  assert.match(source, /건강검진 반차는 이미 신청했습니다/);
  assert.match(source, /const ready = !!used && valid && !off && !past && !usedOn;/);
  assert.match(source, /disabled=\{!ready\}/);
});

test("수정 요청: 하루만, 오전 ↔ 오후만 바꿀 수 있다 (연차 수정 팝업 대상 아님)", () => {
  assert.equal(change.changeHalfFor("health_am"), "am");
  assert.equal(change.changeHalfFor("health_pm"), "pm");
  assert.equal(change.canChangeHalf("health_am"), true);
  assert.equal(change.validateChangeDates("health_am", "2027-01-08", "2027-01-08", "pm"), true);
  assert.equal(change.validateChangeDates("health_am", "2027-01-08", "2027-01-11", "pm"), false); // 여러 날
  assert.equal(change.validateChangeDates("health_am", "2027-01-08", "2027-01-08", "full"), false); // 종일
  assert.equal(change.extendedHalf("health_am", "2027-01-08", "2027-01-11"), false);
  // 진행 중 연차 수정 팝업(연차 · 반차 전용)과 사용분 잠금은 건강검진 반차에 적용되지 않는다
  assert.equal(phase.annualPhase({ status: "confirmed", kind: "health_am", startOn: today, endOn: today, days: 0.5 }, today), null);
});

test("전사 메일 · 달력 · 내 연차에 「건강검진 반차」로 표시한다", () => {
  const notice = { source: "req", id: "1", userId, type: "health_am", startOn: "2027-01-08", endOn: "2027-01-08", days: 0.5, action: "등록" };
  assert.equal(all.allStaffSummary(notice, "가상직원"), "[건강검진 반차] 가상직원 — 1/8(금) 0.5일 · 등록");
  assert.equal(all.allStaffSentence(notice, "가상직원"), "가상직원님이 1/8(금) 오전에 건강검진 반차를 사용합니다. 업무에 참고해 주세요.");
  assert.equal(all.allStaffSentence({ ...notice, type: "health_pm", action: "취소" }, "가"), "가님이 1/8(금) 건강검진 반차를 취소하였습니다. 업무에 참고해 주세요.");
  assert.match(all.allStaffCardHtml(notice, "가상직원"), /건강검진 반차/);
  const read = (file) => readFileSync(new URL("../../" + file, import.meta.url), "utf8");
  assert.match(read("lib/leave/overview.ts"), /health_am: "health_am",\s+health_pm: "health_pm"/);
  assert.match(read("components/leave-annual/views.tsx"), /health_am: "건강검진 반차 · 오전",\s+health_pm: "건강검진 반차 · 오후"/);
  assert.match(read("components/leave-annual/views.tsx"), /<h2>건강검진 반차<\/h2>\s+<div className="between">\s+<strong className="accent">차감 없음<\/strong>/);
  assert.match(read("components/leave-annual/ledger-ui.tsx"), /health_am: "건강검진 반차", health_pm: "건강검진 반차"/);
  assert.match(read("lib/leave/mail.ts"), /health_am: "건강검진 반차\(오전\)", health_pm: "건강검진 반차\(오후\)"/);
});

test("신청 화면은 사유 · 검진 내용을 묻지도 보내지도 않는다", () => {
  const source = readFileSync(new URL("../../components/leave-annual/health-check-view.tsx", import.meta.url), "utf8");
  assert.doesNotMatch(source, /textarea|reason|병명|진단/);
  assert.match(source, /body: JSON\.stringify\(\{ leaveType: healthCheckType\(half\), startOn: date, endOn: date \}\)/);
});
