import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { test } from "node:test";
import { fakeDb, loadTs } from "../luna/helpers.cjs";

const hooks = registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith("@/")) {
      return nextResolve("../../" + specifier.slice(2) + ".ts", context);
    }
    if (context.parentURL?.endsWith(".ts") && specifier.startsWith(".")) {
      return nextResolve(specifier + ".ts", context);
    }
    return nextResolve(specifier, context);
  }
});
const ledgerModule = await import("../../lib/leave/ledger-db.ts");
const { loadLedger } = ledgerModule;
const { recalcCarryAfter } = await import("../../lib/leave/carry.ts");
const rules = await import("../../lib/leave/rules.ts");
const calc = await import("../../lib/leave/calc.ts");
hooks.deregister();

const today = "2026-12-14";
const userId = "synthetic";
const holiday = "2027-01-01";
const holidays = new Set([holiday]);
const grant = (year, days) => ({
  id: "annual-" + year, user_id: userId, kind: "annual", year,
  granted_on: year + "-01-01", expires_on: year + "-12-31", days
});
const annual = (start, end = start, days = 1) => ({
  id: start, user_id: userId, leave_type: "annual", status: "confirmed",
  start_on: start, end_on: end, days
});
function fixture({ grants = [grant(2026, 17)], requests = [annual("2026-12-01")],
  leaveDate = null, refresh = [] } = {}) {
  return fakeDb({
    leave_staff: [{ user_id: userId, hire_date: "2020-06-11", leave_date: leaveDate }],
    leave_grants: grants,
    leave_requests: requests,
    leave_holidays: [{ holiday_on: holiday, kind: "public", days: 1 }],
    leave_weekend_work: refresh
  });
}
function assess(admin, date, endOn = date, type = "annual", options = {}) {
  const days = rules.requestDays(type, date, endOn, holidays);
  assert.notEqual(days, null);
  return loadLedger(admin, userId, today, {
    approval: { date, endOn, days, ...options }, includeNextYearBalance: true
  });
}
function expectApproval(ledger, status, balanceYear, remainingBefore, negativeDays, cumulativeNegativeDays) {
  const { balanceReason, ...approval } = ledger.approval;
  assert.deepEqual(approval, { status, balanceYear, remainingBefore, negativeDays, cumulativeNegativeDays });
  return balanceReason;
}

for (const [label, grants] of [["실제 부여", [grant(2026, 17)]], ["올해 계산용 부여", []]]) {
  test("오류 44와 연말·연초 경계 – " + label, async () => {
    const admin = fixture({ grants });
    const ledger = await assess(admin, "2026-12-28", "2027-01-06");
    assert.deepEqual(ledger.nextYearBalance, { carry: 16, used: 0, remaining: 16, uses: [] });
    expectApproval(ledger, "confirmed", "2026", 16, 0, 0);
    assert.equal(ledger.totalRemaining, 12);

    const saved = fixture({ grants, requests: [annual("2026-12-01"), annual("2026-12-28", "2027-01-06", 7)] });
    const after = await loadLedger(saved, userId, today, { includeNextYearBalance: true });
    assert.deepEqual(after.nextYearBalance, {
      carry: 12, used: 3, remaining: 9, uses: [{ date: "2027-01-04", days: 3, kind: "annual" }]
    });

    for (const start of ["2026-12-28", "2026-12-29", "2026-12-30", "2026-12-31", holiday, "2027-01-04"]) {
      for (const end of ["2026-12-31", holiday, "2027-01-03", "2027-01-04", "2027-01-06"]) {
        if (!rules.requestDays("annual", start, end, holidays)) continue;
        const result = await assess(admin, start, end);
        assert.equal(result.approval.status, "confirmed", start + " ~ " + end);
        assert.equal(result.approval.negativeDays, 0, start + " ~ " + end);
      }
    }
  });
}

test("올해 4일을 차감한 이월 예정이 2일이면 다음 해 1일만 마이너스", async () => {
  const admin = fixture({ grants: [], requests: [annual("2026-12-01", "2026-12-15", 11)] });
  const ledger = await assess(admin, "2026-12-28", "2027-01-06");
  assert.equal(ledger.nextYearBalance.carry, 6);
  expectApproval(ledger, "requested", "2026", 6, 1, 1);
});

test("신청 경로에서 마이너스 동의 없이 7일을 확정", async () => {
  const admin = fixture({ grants: [] });
  const { POST } = loadTs("app/api/leave/requests/route.ts", {
    "next/server": { NextResponse: { json: Response.json } },
    "@/lib/leave/access": { requireLeaveUser: async () => ({ admin, user: { id: userId } }) },
    "@/lib/leave/mail": { leaveMailLive: () => false },
    "@/lib/leave/request-confirmation": { createNotionEvent: async () => "skipped", mailConfirmed: async () => {} },
    "@/lib/leave/request-overlap": { findLeaveOverlap: async () => ({ data: [], error: null }) },
    "@/lib/leave/ledger-db": { ...ledgerModule, kstToday: () => today },
    "@/lib/leave/calc": calc,
    "@/lib/leave/carry": { recalcCarryAfter },
    "@/lib/leave/rules": rules,
    "@/lib/leave/menstrual": {},
    "@/lib/leave/annual": {},
    "@/lib/leave/edit": {},
    "@/lib/leave/cert": {},
    "@/lib/leave/congrats": {},
    "@/lib/leave/request-edit": {}
  });
  const body = { leaveType: "annual", startOn: "2026-12-28", endOn: "2027-01-06" };
  const preview = await POST({ json: async () => ({ ...body, preview: true }) });
  assert.equal(preview.status, 200);
  expectApproval({ approval: await preview.json() }, "confirmed", "2026", 16, 0, 0);

  const response = await POST({ json: async () => body });
  assert.equal(response.status, 200);
  const { status, days, warnNegative } = await response.json();
  assert.deepEqual({ status, days, warnNegative }, { status: "confirmed", days: 7, warnNegative: false });
  const [saved] = admin.calls.filter((call) => call.mutation);
  assert.equal(saved.mutation.status, "confirmed");
  assert.equal(Object.hasOwn(saved.mutation, "negative_consent_at"), false);
});

test("2월 신청에 전년도 마이너스 18일을 이월", async () => {
  const admin = fixture({ requests: [annual("2026-10-01", "2026-11-18", 35)] });
  const ledger = await assess(admin, "2027-02-05");
  expectApproval(ledger, "requested", "2027", -18, 1, 19);
});

test("7월 예약의 마이너스는 2월 신청의 새 마이너스에서 제외", async () => {
  const admin = fixture({ requests: [annual("2026-12-01"), annual("2027-07-05")] });
  expectApproval(await assess(admin, "2027-02-05"), "confirmed", "2027", 16, 0, 0);
  expectApproval(await assess(admin, "2027-07-06"), "requested", "2027", -1, 1, 2);
});

test("해 넘김 예약과 다른 다음 해 예약을 한 번씩 차감", async () => {
  const admin = fixture({ requests: [annual("2026-12-01"), annual("2026-12-28", "2027-01-06", 7),
    annual("2027-01-07")] });
  const ledger = await assess(admin, "2027-01-08");
  assert.equal(ledger.nextYearBalance.carry, 12);
  assert.equal(ledger.nextYearBalance.used, 4);
  expectApproval(ledger, "confirmed", "2027", 8, 0, 0);
});

test("퇴사자는 다음 해 이월 예정 및 자동 확정 대상에서 제외", async () => {
  const ledger = await assess(fixture({ leaveDate: "2026-12-31" }), "2027-02-05");
  assert.equal(ledger.nextYearBalance, undefined);
  expectApproval(ledger, "requested", "2027", 0, 1, 1);
});

test("일반 신청·반차·리프레시 차감", async () => {
  const admin = fixture({ refresh: [{ id: "refresh", user_id: userId, status: "done",
    work_on: "2026-12-12", hours: 4, refresh_days: 0.75, expires_on: "2027-03-12" }] });
  expectApproval(await assess(admin, "2026-12-28"), "confirmed", "2026", 16.75, 0, 0);
  const half = await assess(admin, "2026-12-28", "2026-12-28", "half_am");
  expectApproval(half, "confirmed", "2026", 16.75, 0, 0);
  assert.equal(half.lots.find((lot) => lot.kind === "refresh").remaining, 0.25);
});

test("소급 재계산은 전년도 사용분만 차감하여 이월", async () => {
  const admin = fixture({ grants: [grant(2026, 17), grant(2027, 17)],
    requests: [annual("2026-12-01"), annual("2026-12-28", "2027-01-06", 7)] });
  await recalcCarryAfter(admin, userId, "2026-12-28", "2027-01-06", true);
  assert.deepEqual(admin.calls.filter((call) => call.mutation).map((call) => ({
    year: call.mutation.year, kind: call.mutation.kind, days: call.mutation.days
  })), [{ year: 2027, kind: "carryover", days: 12 }]);
});
