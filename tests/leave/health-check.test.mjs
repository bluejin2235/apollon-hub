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
  const admin = fixture([], { leave_requests: { code: "23514", message: "leave_requests_leave_type_check" } });
  const { POST } = route(admin);
  const response = await POST({ json: async () => ({ leaveType: "health_am", startOn: "2027-01-08", endOn: "2027-01-08" }) });
  assert.equal(response.status, 409);
  const body = await response.json();
  assert.equal(body.code, "health_check_unavailable");
  assert.equal(body.error, rules.HEALTH_CHECK_DB_PENDING);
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
