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
const { forecastBalance } = await import("../../lib/leave/annual.ts");
const calc = await import("../../lib/leave/calc.ts");
const birthday = await import("../../lib/leave/birthday.ts");
const overview = await import("../../lib/leave/overview.ts");
const { findLeaveOverlap } = await import("../../lib/leave/request-overlap.ts");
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
    assert.deepEqual(ledger.nextYearBalance, { forecastRemaining: 33, carry: 16, used: 0, remaining: 16, uses: [] });
    expectApproval(ledger, "confirmed", "2026", 16, 0, 0);
    assert.equal(ledger.totalRemaining, 12);

    const saved = fixture({ grants, requests: [annual("2026-12-01"), annual("2026-12-28", "2027-01-06", 7)] });
    const after = await loadLedger(saved, userId, today, { includeNextYearBalance: true });
    assert.deepEqual(after.nextYearBalance, {
      forecastRemaining: 26, carry: 12, used: 3, remaining: 9, uses: [{ date: "2027-01-04", days: 3, kind: "annual" }]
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

// 블루진 12-28: 신청한 날짜가 속한 해의 연차(그 해 부여 예정분 + 이월 예정)로 판정한다.
test("올해 4일을 차감한 이월 예정이 2일이어도 다음 해 3일은 다음 해 부여 예정분으로 확정", async () => {
  const admin = fixture({ grants: [], requests: [annual("2026-12-01", "2026-12-15", 11)] });
  const ledger = await assess(admin, "2026-12-28", "2027-01-06");
  assert.equal(ledger.nextYearBalance.carry, 6);
  expectApproval(ledger, "confirmed", "2026", 6, 0, 0);
});

test("올해 날짜 신청은 올해 남은 연차로만 판정한다 (내년 부여 예정분을 당겨 쓰지 않음)", async () => {
  const admin = fixture({ requests: [annual("2026-12-01", "2026-12-23", 17)] });
  expectApproval(await assess(admin, "2026-12-28"), "requested", "2026", 0, 1, 1);
  // 연말을 걸치면 날짜별로 각 해 기준: 12/30 · 12/31 이틀만 마이너스, 1/4 는 2027 부여 예정분
  const cross = await assess(admin, "2026-12-30", "2027-01-04");
  assert.equal(cross.approval.negativeDays, 2);
});

test("내년 1월 신청: 뒤에 확정된 5일이 있어도 내년 부여 예정분 안이면 마이너스 아님 (이택진 1/8)", async () => {
  // 올해 남은 3.5일(이월 예정) + 2027 부여 예정 17일. 2027-01-18~22 5일이 이미 확정.
  const admin = fixture({ requests: [annual("2026-12-01", "2026-12-18", 13.5), annual("2027-01-18", "2027-01-22", 5)] });
  const ledger = await assess(admin, "2027-01-08");
  const reason = expectApproval(ledger, "confirmed", "2027", 20.5, 0, 0);
  assert.equal(reason, "2027년 부여 예정분 포함");
});

test("내년 부여 예정분과 이월 예정을 다 쓰고 넘는 만큼만 마이너스", async () => {
  // 이월 예정 3.5 + 부여 예정 17 = 20.5일. 2027년에 20일 확정 → 남은 0.5일
  const admin = fixture({ requests: [annual("2026-12-01", "2026-12-18", 13.5), annual("2027-02-01", "2027-02-26", 20)] });
  expectApproval(await assess(admin, "2027-01-08", "2027-01-08", "half_am"), "confirmed", "2027", 20.5, 0, 0);
  const over = await assess(admin, "2027-01-08");
  assert.equal(over.approval.status, "requested");
  assert.equal(over.approval.negativeDays, 0.5);
  // 3월: 그 해 확정 사용 20일을 뺀 뒤 0.5일 남음 → 이틀 신청하면 1.5일 마이너스
  expectApproval(await assess(admin, "2027-03-02", "2027-03-03"), "requested", "2027", 0.5, 1.5, 1.5);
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
    "@/lib/leave/birthday": birthday,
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
  expectApproval(ledger, "requested", "2027", -1, 1, 2); // 마이너스 18일을 2027 부여 예정 17일에서 먼저 뺀다
});

test("7월 예약의 마이너스는 2월 신청의 새 마이너스에서 제외", async () => {
  const admin = fixture({ requests: [annual("2026-12-01"), annual("2027-07-05")] });
  expectApproval(await assess(admin, "2027-02-05"), "confirmed", "2027", 33, 0, 0);
  expectApproval(await assess(admin, "2027-07-06"), "confirmed", "2027", 16, 0, 0); // 이월 16일은 6/30 소멸, 부여 예정 17일에서 7/5 하루 사용
});

test("해 넘김 예약과 다른 다음 해 예약을 한 번씩 차감", async () => {
  const admin = fixture({ requests: [annual("2026-12-01"), annual("2026-12-28", "2027-01-06", 7),
    annual("2027-01-07")] });
  const ledger = await assess(admin, "2027-01-08");
  assert.equal(ledger.nextYearBalance.carry, 12);
  assert.equal(ledger.nextYearBalance.used, 4);
  expectApproval(ledger, "confirmed", "2027", 25, 0, 0);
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

test("창립기념일을 근무일에서 제외하고 장부에서는 차감하지 않는다", async () => {
  const admin = fixture();
  const { data } = await ledgerModule.loadLedgerHolidays(admin, 2022, 2027);
  const dates = new Set(data.map((row) => row.holiday_on));
  const foundation = data.filter((row) => row.kind === "foundation");
  assert.deepEqual(foundation.map((row) => row.holiday_on), [
    "2022-06-10", "2023-06-09", "2024-06-11", "2025-06-11", "2026-06-11", "2027-06-11"
  ]);
  assert.ok(foundation.every((row) => row.days === 0 && row.label === "창립기념일"));
  assert.equal(rules.requestDays("annual", "2027-06-10", "2027-06-14", dates), 2);
  assert.equal(rules.requestDays("half_pm", "2027-06-11", "2027-06-11", dates), null);
  const ledger = await loadLedger(admin, userId, today);
  assert.ok(!ledger.uses.some((use) => use.id.startsWith("h:") && dates.has(use.date)));

  const collision = fakeDb({ leave_holidays: [
    { holiday_on: "2026-06-11", label: "공휴일", days: 1, kind: "public" },
    { holiday_on: "2027-06-11", label: "창립기념일", days: 1, kind: "company" }
  ] });
  const { data: merged } = await ledgerModule.loadLedgerHolidays(collision, 2026, 2027);
  assert.deepEqual(merged.map(({ holiday_on, days }) => [holiday_on, days]), [
    ["2026-06-10", 0], ["2026-06-11", 1], ["2027-06-11", 0]
  ]);
});

test("공통의 전사 달력 일정은 제외하고 본인 생일 반차는 앞 근무일에 표시한다", async () => {
  const [testId] = rules.LEAVE_TEST_USER_IDS;
  const row = { id: "birthday", user_id: testId, leave_type: "birthday_half", status: "confirmed",
    start_on: "2027-06-11", end_on: "2027-06-11", event_on: "2027-06-11", days: 0.5, reason: birthday.AUTO_BIRTHDAY_REASON };
  const tables = {
    leave_staff: [{ user_id: testId, hire_date: "2020-06-11", leave_date: null }],
    leave_requests: [row],
    profiles: [{ id: testId, name: "공통" }]
  };
  const admin = fakeDb(tables);
  const originalFrom = admin.from;
  admin.from = (table) => {
    const query = originalFrom(table);
    const values = (key, matches) => (tables[table] ?? []).map((entry) => entry[key]).filter(matches);
    query.lt = (key, value) => query.in(key, values(key, (entry) => entry < value));
    query.lte = (key, value) => query.in(key, values(key, (entry) => entry <= value));
    query.or = (condition) => {
      assert.equal(condition, "status.in.(requested,rejected),and(status.eq.cancelled,leave_type.eq.birthday_half)");
      return query.in("status", ["requested", "rejected", "cancelled"]);
    };
    return query;
  };
  assert.equal(rules.isLeaveStaffId(testId), false);
  assert.equal(rules.isLeaveStaffId(userId), true);
  const calendar = await overview.buildCalendarMonth(admin, "2027-06-01", "2027-06-30");
  assert.deepEqual(calendar, []);
  const team = await overview.buildAnnualTeam(admin, today);
  assert.deepEqual(team.everyone, []);
  assert.deepEqual(team.team, []);
  const own = await overview.buildAnnualPersonal(admin, testId, "공통", today);
  assert.equal(own.me.userId, testId);
  assert.deepEqual([own.mine[0].startOn, own.mine[0].endOn, own.mine[0].birthdayEventOn],
    ["2027-06-10", "2027-06-10", "2027-06-11"]);
  assert.equal((await findLeaveOverlap(admin, testId, "2027-06-10", "2027-06-10")).data[0].id, row.id);
  assert.deepEqual((await findLeaveOverlap(admin, testId, "2027-06-11", "2027-06-11")).data, []);
  assert.ok(!admin.calls.some((call) => call.mutation));
});


test("예상 잔액은 리프레시 만료일과 이월 기한을 실제 장부와 같은 순서로 적용한다", async () => {
  const refresh = [{ id: "가", user_id: userId, status: "done", work_on: "2026-12-12",
    hours: 8, refresh_days: 1.5, expires_on: "2027-03-12" }];
  for (const date of ["2027-03-12", "2027-03-15", "2027-07-01"]) {
    const requests = [annual(date)];
    const projected = await loadLedger(fixture({ refresh, requests }), userId, today, { includeNextYearBalance: true });
    const forecast = forecastBalance("2020-06-11", 2027, projected.nextYearBalance);
    const actual = await loadLedger(fixture({ refresh, requests, grants: [grant(2027, 17),
      { ...grant(2027, 17), id: "이월", kind: "carryover", expires_on: "2027-06-30" }] }), userId, "2027-01-01");
    assert.equal(forecast.remaining, actual.totalRemaining);
    assert.equal(forecast.refresh, 1.5);
    assert.equal(actual.uses.at(-1).from[0].lotId, date === "2027-03-12" ? "w:가" : date === "2027-03-15" ? "g:이월" : "g:annual-2027");
  }
});
