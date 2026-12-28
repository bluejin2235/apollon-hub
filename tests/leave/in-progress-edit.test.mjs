import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { test } from "node:test";
import { fakeDb, loadTs } from "../luna/helpers.cjs";

const hooks = registerHooks({
  resolve(name, context, resolve) {
    if (name.startsWith("@/")) return resolve("../../" + name.slice(2) + ".ts", context);
    if (context.parentURL?.endsWith(".ts") && name.startsWith(".")) return resolve(name + ".ts", context);
    return resolve(name, context);
  }
});
const progress = await import("../../lib/leave/in-progress-edit.ts");
const change = await import("../../lib/leave/change-request.ts");
const rules = await import("../../lib/leave/rules.ts");
const edit = await import("../../lib/leave/edit.ts");
const calc = await import("../../lib/leave/calc.ts");
const legacy = await import("../../lib/leave/legacy.ts");
const overview = await import("../../lib/leave/overview.ts");
const ledger = await import("../../lib/leave/ledger-db.ts");
const ongoingChange = await import("../../lib/leave/ongoing-change.ts");
hooks.deregister();

const today = "2026-12-15";
const item = { kind: "annual", startOn: "2026-12-14", endOn: "2026-12-16", days: 3 };
const plan = (endOn, original = item, holidays = new Set()) =>
  progress.ongoingEdit(original, today, { ...original, endOn }, holidays);

test("시작 전에는 단축과 연장 가능, 시작일과 종료일은 모두 진행 중", () => {
  assert.equal(progress.annualPhase(item, "2026-12-13"), "before");
  for (const date of [item.startOn, today, item.endOn]) assert.equal(progress.annualPhase(item, date), "ongoing");
  assert.equal(progress.annualPhase(item, "2026-12-17"), "ended");
  for (const [endOn, days] of [[today, 2], ["2026-12-17", 4]]) {
    assert.equal(change.changeDays(item, { ...item, endOn }, new Set(), "2026-12-13"), days);
  }
});

test("오늘까지 잠그고 미래분만 단축, 시작일과 종류는 고정", () => {
  assert.equal(plan(item.startOn).error, "이미 쓴 날(12/14~12/15)은 줄일 수 없습니다.");
  assert.deepEqual(plan(today), { used: 2, days: 2, delta: -1 });
  assert.deepEqual(plan("2026-12-17"), { used: 2, days: 4, delta: 1 });
  for (const patch of [{ kind: "half_am" }, { startOn: today }]) {
    assert.ok(progress.ongoingEdit(item, today, { ...item, ...patch }, new Set()).error);
  }
});

test("금요일부터 월요일까지 연장하면 하루만 추가하고 공휴일과 전사 휴일도 제외", () => {
  const fri = { ...item, endOn: "2026-12-18", days: 5 };
  assert.equal(plan("2026-12-21", fri).delta, 1);
  assert.equal(plan("2026-12-23", fri, new Set(["2026-12-21", "2026-12-22"])).delta, 1);
});

test("반차와 시간 단위 사용량을 보존하고 연장한 근무일만 더한다", () => {
  const half = { kind: "half_pm", startOn: today, endOn: today, days: 0.5 };
  assert.equal(plan(item.endOn, half).days, 1.5);
  assert.equal(plan(today, { ...half, endOn: item.endOn, days: 1.5 }).days, 0.5);
  assert.equal(plan(item.endOn, { ...half, kind: "annual", days: 0.25 }).days, 1.25);
  assert.equal(plan(today, { ...half, kind: "annual", endOn: item.endOn, days: 1.25 }).days, 0.25);
  assert.ok(plan(item.startOn, half).error);
});

test("한국 시각으로 접수일을 판별하고 승인일에 이미 쓴 날을 다시 잠근다", () => {
  const after = "2026-12-17";
  assert.equal(progress.lockedEnd(item, after, "2026-12-13T15:00:00Z"), item.endOn);
  assert.equal(progress.lockedEnd(item, after, "2026-12-16T15:00:00Z"), null);
  assert.equal(change.changeDays(item, { ...item, endOn: today }, new Set(), after, "2026-12-15T12:00:00Z"), null);
});

test("장부에서 첫날의 반차·시간 단위와 다음 해에 추가한 종일을 나누어 차감한다", async () => {
  for (const [kind, first] of [["half_am", 0.5], ["annual", 0.25]]) {
    const admin = fakeDb({
      leave_staff: [{ user_id: "본인", hire_date: "2020-06-11" }],
      leave_requests: [{ id: "연장", user_id: "본인", status: "confirmed", leave_type: kind,
        start_on: "2026-12-31", end_on: "2027-01-04", days: first + 1 }],
      leave_holidays: [{ holiday_on: "2027-01-01", kind: "public" }]
    });
    const result = await ledger.loadLedger(admin, "본인", today);
    assert.deepEqual(result.uses.filter(use => use.id === "r:연장").map(use => [use.date, use.days]),
      [["2026-12-31", first], ["2027-01-04", 1]]);
  }
});

const id = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";
const user = { id: "본인" };
const body = { id, requestKind: "change", newStartOn: item.startOn, newEndOn: "2026-12-17", reason: "일정 변경" };
function server(asOf = today, grant = 17, pending = [], original = item) {
  const admin = fakeDb({
    leave_requests: [{ id, status: original.status ?? "confirmed", user_id: user.id, leave_type: original.kind, start_on: original.startOn, end_on: original.endOn, days: original.days }],
    leave_change_requests: pending,
    leave_staff: [{ user_id: user.id, hire_date: "2020-06-11" }],
    leave_grants: [{ id: "부여", user_id: user.id, kind: "annual", year: 2026, granted_on: "2026-01-01", expires_on: "2026-12-31", days: grant }]
  });
  const from = admin.from;
  admin.from = table => {
    const query = from(table);
    query.update = query.insert;
    return query;
  };
  const db = { ...ledger, kstToday: () => asOf };
  const deps = {
    "next/server": { NextResponse: { json: Response.json }, after: () => {} },
    "./in-progress-edit": progress, "./change-request": change, "./ledger-db": db,
    "./ongoing-change": ongoingChange, "@/lib/leave/ongoing-change": ongoingChange,
    "./request-overlap": { findLeaveOverlap: async () => ({ data: [], error: null }) },
    "@/lib/leave/access": { requireLeaveUser: async () => ({ admin, user }) },
    "@/lib/leave/ledger-db": db, "@/lib/leave/edit": edit, "@/lib/leave/rules": rules,
    "@/lib/leave/change-request": change, "@/lib/leave/in-progress-edit": progress,
    "@/lib/leave/calc": calc, "@/lib/leave/carry": {}, "@/lib/leave/congrats": {},
    "@/lib/leave/mail": { leaveMailLive: () => false }, "@/lib/leave/menstrual": {}, "@/lib/leave/request-confirmation": { createNotionEvent: async () => "skipped" },
    "@/lib/leave/weekend-edit": {}, "@/lib/leave/notion-sink": {}
  };
  const actions = loadTs("lib/leave/request-edit.ts", deps);
  const { POST } = loadTs("app/api/leave/annual/change-request/route.ts", { ...deps, "@/lib/leave/request-edit": actions });
  return { admin, ...actions, send: (patch) => POST({ json: async () => ({ ...body, ...patch }) }) };
}

test("서버는 오늘 시작한 연차도 직접 수정·취소를 막고 수정 요청만 저장한다", async () => {
  const { admin, send, editLeave, cancelLeave } = server(item.startOn);
  assert.equal((await editLeave(admin, user, false, id, {})).status, 403);
  assert.equal((await cancelLeave(admin, user, false, id)).status, 403);
  assert.equal((await send({})).status, 200);
  assert.deepEqual(admin.calls.filter(x => x.mutation).map(x => x.table), ["leave_change_requests"]);
});

test("진행 중 연차는 단축 · 시작일 변경 · 종류 바꾸기 · 취소를 모두 대표 승인 요청으로 받는다 (12-24 시안)", async () => {
  const { admin, send } = server();
  // 원본 종류를 속이거나, 아무것도 안 바꾸거나, 날짜가 거꾸로면 거부
  for (const patch of [{ kind: "half_am" }, { newEndOn: item.endOn }, { newStartOn: item.endOn, newEndOn: item.startOn }, { requestKind: undefined }]) {
    assert.equal((await send(patch)).status, 400, JSON.stringify(patch));
  }
  assert.equal(admin.calls.some(x => x.mutation), false);
  for (const patch of [{ newEndOn: item.startOn }, { newStartOn: today, newEndOn: today }, { newHalf: "am", newEndOn: item.startOn }, { requestKind: "cancel" }]) {
    assert.equal((await send(patch)).status, 200, JSON.stringify(patch));
  }
  const saved = admin.calls.filter(x => x.mutation).map(x => x.mutation);
  assert.deepEqual(saved.map(row => [row.request_kind, row.new_start_on, row.new_end_on, row.new_half ?? null]), [
    ["change", item.startOn, item.startOn, null], ["change", today, today, null], ["change", item.startOn, item.startOn, "am"], ["cancel", null, null, null]
  ]);
  // 요청만 저장하고 원본 연차는 그대로 (대표 승인 전 반영 없음)
  assert.equal(admin.calls.some(x => x.table === "leave_requests" && x.mutation), false);
});

test("끝난 연차는 대표도 직접 수정할 수 없고 기존 기록 수정 요청은 가능", async () => {
  const { admin, send, editLeave } = server("2026-12-17");
  assert.equal((await editLeave(admin, user, true, id, body)).status, 403);
  assert.equal((await send({ newStartOn: today })).status, 200);
});

test("원본 3일을 중복 차감하지 않고 추가 부족분 1일에 동의해야 접수", async () => {
  const { admin, send } = server(today, 3);
  const response = await send({});
  assert.equal(response.status, 400);
  assert.equal((await response.json()).negativeDays, 1);
  assert.equal((await send({ negativeConsent: true, expectedNegativeDays: 0.5 })).status, 400);
  assert.equal((await send({ negativeConsent: true, expectedNegativeDays: 1 })).status, 200);
  assert.equal(admin.calls.find(x => x.mutation).mutation.negative_consent_days, 1);
});

test("승인에서는 이미 쓴 날 단축도 반영하되 동의한 날짜 밖의 추가 마이너스는 막는다", async () => {
  const pending = { id: "요청", request_id: id, user_id: user.id, status: "open", created_at: "2026-12-15T01:00:00Z",
    request_kind: "change", new_start_on: item.startOn, new_end_on: body.newEndOn, negative_consent_days: 1 };
  const { admin, editLeave } = server(item.endOn, 3, [pending]);
  const apply = (endOn, leaveType) => editLeave(admin, user, true, id, { startOn: item.startOn, endOn, ...(leaveType ? { leaveType } : {}) }, pending.id);
  assert.equal((await apply("2026-12-18")).status, 409);
  assert.equal(admin.calls.some(x => x.mutation), false);
  assert.equal((await apply(body.newEndOn)).status, 200);
  const saved = admin.calls.filter(x => x.mutation);
  assert.equal(saved.length, 1);
  assert.equal(saved[0].table, "leave_requests");
  assert.equal(saved[0].mutation.days, 4);
  assert.equal(saved[0].mutation.negative_consent_at, pending.created_at);
  assert.equal(saved[0].mutation.decided_by, user.id);
  // 이미 쓴 날까지 줄이기 (대표 승인) · 연차 → 오전 반차 바꾸기
  const shortened = await apply(item.startOn);
  assert.equal(shortened.status, 200);
  assert.equal(admin.calls.filter(x => x.mutation).at(-1).mutation.days, 1);
  assert.equal((await apply(item.startOn, "half_am")).status, 200);
  assert.deepEqual([admin.calls.filter(x => x.mutation).at(-1).mutation.leave_type, admin.calls.filter(x => x.mutation).at(-1).mutation.days], ["half_am", 0.5]);
});

test("진행 중 오후 반차를 종일로 바꿔 마이너스가 생기면 급여 공제 동의가 있어야 요청이 접수된다", async () => {
  const half = { kind: "half_pm", startOn: today, endOn: today, days: 0.5 };
  const { admin, send } = server(today, 0.5, [], half);
  const ask = { newStartOn: today, newEndOn: today, newHalf: "full" };
  const preview = await (await send({ ...ask, preview: true, reason: "" })).json();
  assert.equal(preview.days, 1);
  assert.equal(preview.negativeDays, 0.5);
  const refused = await send(ask);
  assert.equal(refused.status, 400);
  assert.equal((await refused.json()).code, "negative_consent_required");
  assert.equal(admin.calls.some(x => x.mutation), false);
  assert.equal((await send({ ...ask, negativeConsent: true, expectedNegativeDays: 0.5 })).status, 200);
  const row = admin.calls.find(x => x.mutation).mutation;
  assert.deepEqual([row.new_half, row.negative_consent_days], ["full", 0.5]);
});

test("첫날이 0.25일인 끝난 옛 연차를 하루 옮겨 승인해도 첫날 소수 일수를 그대로 둔다", async () => {
  const original = { ...item, days: 2.25 };
  const pending = { id: "요청", user_id: user.id, request_id: id, status: "open", created_at: "2026-12-17T01:00:00Z",
    request_kind: "change", new_start_on: today, new_end_on: "2026-12-17" };
  const { admin, editLeave } = server("2026-12-18", 17, [pending], original);
  assert.equal((await editLeave(admin, user, true, id, { startOn: today, endOn: "2026-12-17" }, pending.id)).status, 200);
  assert.equal(admin.calls.filter(c => c.mutation).at(-1).mutation.days, 2.25);
});

test("수정 요청 일수 계산 · 막힌 이유 문구", () => {
  const holidays = new Set();
  assert.equal(ongoingChange.annualChangeDays("half_pm", "2026-12-23", "2026-12-24", holidays), 1.5);
  assert.equal(ongoingChange.annualChangeDays("annual", "2026-12-23", "2026-12-23", holidays), 1);
  assert.equal(ongoingChange.annualChangeDays("half_am", "2026-12-26", "2026-12-26", holidays), null);
  assert.equal(ongoingChange.kindForHalf("full", "half_pm"), "annual");
  assert.equal(ongoingChange.kindForHalf(null, "half_pm"), "half_pm");
  const base = { choice: "kind", changed: true, reason: "사유", negativeDays: 0, consent: false };
  assert.equal(ongoingChange.blockedReason({ ...base, choice: null }), "바꿀 내용을 먼저 고르세요");
  assert.equal(ongoingChange.blockedReason({ ...base, changed: false }), "바꿀 내용을 먼저 고르세요");
  assert.equal(ongoingChange.blockedReason({ ...base, reason: " " }), "사유를 적어 주세요");
  assert.equal(ongoingChange.blockedReason({ ...base, negativeDays: 0.5 }), "급여 공제에 동의해 주세요");
  assert.equal(ongoingChange.blockedReason({ ...base, negativeDays: 0.5, consent: true }), "");
});

test("종일 연차는 승인·확정 조회·이월 모두 휴일과 이월분 만료일을 반영한다", async () => {
  const admin = fakeDb({
    leave_grants: [
      { id: "전년", user_id: user.id, kind: "carryover", year: 2026, days: 2, granted_on: "2026-01-01", expires_on: item.startOn },
      { id: "올해", user_id: user.id, kind: "annual", year: 2026, days: 5, granted_on: "2026-01-01", expires_on: "2026-12-31" }
    ],
    leave_holidays: [{ holiday_on: today, kind: "public" }],
    leave_requests: [{ id, user_id: user.id, status: "confirmed", leave_type: "annual", start_on: item.startOn, end_on: item.endOn, days: 2 }]
  });
  for (const opts of [{ approval: { excludeId: id, date: item.startOn, endOn: item.endOn, days: 2 } }, {}, { cutoff: true }]) {
    const result = await ledger.loadLedger(admin, user.id, "2026-12-31", opts);
    assert.deepEqual(result.uses.map(u => [u.date, u.from[0].lotId]), [[item.startOn, "g:전년"], [item.endOn, "g:올해"]]);
    assert.equal(calc.yearEndCarry(result).carry, 4);
  }
});

test("첫해 월차가 둘째 날 생기면 기존 확정 반차와 수정안 모두 첫날 0.5일만 검사한다", async () => {
  const { accrualViolation } = server();
  const prior = { id: "이전", user_id: user.id, status: "confirmed", leave_type: "half_am", start_on: "2026-12-10", days: 0.5 };
  const half = { ...prior, id, leave_type: "half_pm", start_on: today, end_on: item.endOn, days: 1.5 };
  const check = (rows, extra) => accrualViolation(fakeDb({ leave_requests: rows }), user.id, "2026-10-16", extra);
  assert.equal(await check([prior, half], null), null);
  const extra = { kind: "half_pm", date: today, endOn: item.endOn, days: 1.5 };
  assert.equal(await check([prior], extra), null);
  assert.equal((await check([prior], { ...extra, kind: "annual", days: 2 })).used, 1.5);
});

test("미리보기는 저장 없이 원본을 제외하고 올해 잔여와 다음 해 이월 예정 잔여를 구분한다", async () => {
  const { admin, send } = server();
  const preview = async newEndOn => (await send({ preview: true, reason: "", newEndOn })).json();
  assert.deepEqual((await preview(body.newEndOn)).balances, [{ year: "2026", remaining: 13 }]);
  assert.deepEqual((await preview("2027-01-04")).balances, [{ year: "2026", remaining: 3 }, { year: "2027", remaining: 18 }]);
  assert.equal(admin.calls.some(call => call.mutation), false);
});

test("종료된 연장 반차는 기간을 옮겨도 첫날 반차와 이후 종일을 접수·승인에 유지한다", async () => {
  const original = { ...item, kind: "half_pm", days: 2.5 };
  const pending = { id: "요청", user_id: user.id, request_id: id, status: "open", created_at: "2026-12-17T01:00:00Z" };
  const { admin, send, editLeave } = server("2026-12-18", 17, [pending], original);
  const end = change.shiftChangeEnd(item.startOn, item.endOn, today);
  assert.equal(change.validateChangeDates(original.kind, today, end, "pm"), false);
  assert.equal((await send({ newStartOn: today, newEndOn: end, newHalf: "pm" })).status, 200);
  assert.equal(admin.calls.find(c => c.mutation).mutation.new_end_on, end);
  assert.equal((await editLeave(admin, user, true, id, { startOn: today, endOn: end }, pending.id)).status, 200);
  assert.equal(admin.calls.filter(c => c.mutation).at(-1).mutation.days, 2.5);
  assert.equal(change.changeDays({ ...item, days: 2.25 }, { ...item, startOn: today, endOn: end }, new Set(), "2026-12-18"), 2.25);
});

test("시작일이 오늘이고 하루 연장을 선택해도 같은 날짜 버튼은 한 번만 표시한다", () => {
  assert.deepEqual(progress.editDates(item, item.startOn, body.newEndOn), [item.startOn, item.endOn, body.newEndOn]);
});

test("오늘 시작하는 승인 대기 연차는 직접 수정과 철회가 가능하다", async () => {
  const pending = { ...item, status: "requested" };
  assert.equal(progress.annualPhase(pending, item.startOn), null);
  const { admin, editLeave, cancelLeave } = server(item.startOn, 17, [], pending);
  assert.equal((await editLeave(admin, user, false, id, { startOn: today, endOn: today })).status, 200);
  assert.equal((await cancelLeave(admin, user, false, id)).status, 200);
  assert.equal(admin.calls.filter(c => c.mutation).at(-1).mutation.status, "cancelled");
});

test("입사 1주년 전날 부족한 월차를 중간 근무일에서 잡고 휴일은 건너뛴다", async () => {
  const { accrualViolation } = server("2026-12-13");
  const db = fakeDb({ leave_requests: [{ id: "이전", user_id: user.id, status: "confirmed",
    leave_type: "annual", start_on: "2026-11-02", end_on: "2026-11-13", days: 10 }] });
  const extra = { ...item, date: item.startOn };
  const check = holidays => accrualViolation(db, user.id, "2025-12-16", extra, undefined, undefined, new Set(holidays));
  assert.deepEqual(await check([]), { date: today, accrued: 11, used: 12 });
  assert.equal(await check([today]), null);
});

function calendarDb(kind, days, holidays = [], status = "근무", range = item) {
  const db = fakeDb({
    profiles: [{ id: user.id, name: "가상", status }],
    leave_staff: [{ user_id: user.id, hire_date: "2020-06-11", leave_date: null }],
    leave_holidays: holidays.map(holiday_on => ({ holiday_on, kind: "public" })),
    leave_requests: [{ id, user_id: user.id, status: "confirmed", leave_type: kind,
      start_on: range.startOn, end_on: range.endOn, days }]
  });
  const from = db.from;
  db.from = table => {
    const query = from(table);
    query.or = query.lte = query.lt = () => query;
    return query;
  };
  return db;
}

test("개인 대장은 사흘 신청을 한 줄로 표시하고 퇴사일이 비어도 퇴사 상태를 반영한다", async () => {
  const db = calendarDb("annual", 3, [], "퇴사");
  for (const privateView of [true, false]) {
    const result = await legacy.buildLegacyResponse(db, user.id, true, privateView, today);
    if (privateView) assert.equal(result.person.departed, true);
    const year = result.years.find(row => row.year === 2026);
    assert.equal(year.monthly[11], 3);
    assert.deepEqual(year.daily.filter(row => row.startOn === item.startOn).map(row => [row.endOn, row.days]), [[item.endOn, 3]]);
  }
});

test("오전과 오후 반차를 연장하면 두 달력에서 첫날만 반차이고 이후 근무일은 종일이다", async () => {
  for (const [kind, label] of [["half_am", "morning"], ["half_pm", "afternoon"]]) {
    const db = calendarDb(kind, 2.5, [today]);
    const month = await overview.buildCalendarMonth(db, item.startOn, item.endOn);
    const annual = await overview.buildAnnualTeam(db, today);
    for (const events of [month, annual.team]) {
      assert.deepEqual(events.map(row => [row.kind, row.startOn, row.endOn, row.days]),
        [[label, item.startOn, item.startOn, 0.5], ["whole", item.endOn, item.endOn, 1]]);
    }
  }
});

test("새 공휴일로 사라진 내일 사용분은 오늘로 옮기지 않고 연장할 때도 제외한다", async () => {
  const holidays = new Set([item.endOn]);
  assert.deepEqual(plan(item.endOn, item, holidays), { used: 2, days: 2, delta: -1 });
  assert.deepEqual(plan("2026-12-17", item, holidays), { used: 2, days: 3, delta: 0 });
  const db = calendarDb("annual", 3, [...holidays]);
  const result = await ledger.loadLedger(db, user.id, today);
  assert.deepEqual(result.uses.map(day => [day.date, day.days]), [[item.startOn, 1], [today, 1]]);
  assert.deepEqual(progress.annualUses(item.startOn, item.endOn, 2, 1, new Set([today, item.endOn]), today),
    [{ date: item.startOn, days: 1 }]);
  assert.deepEqual(progress.annualUses(today, today, 0.5, 0.5, new Set([today]), today), [{ date: today, days: 0.5 }]);
  assert.deepEqual(progress.annualUses(item.endOn, item.endOn, 1, 1, holidays, today), []);
});

test("월을 넘긴 신청은 한 줄로 남기고 월별 사용량만 나눈다", async () => {
  const range = { startOn: "2026-11-30", endOn: "2026-12-02" };
  const db = calendarDb("annual", 3, [], "근무", range);
  const result = await legacy.buildLegacyResponse(db, user.id, false, true, today);
  const year = result.years.find(row => row.year === 2026);
  assert.deepEqual(year.monthly.slice(10), [1, 2]);
  assert.deepEqual(year.daily.filter(row => row.requestId === id).map(row => row.days), [3]);
});

test("미래 하루가 휴일이 되면 개인 대장과 요약에 저장 당시 일수가 되살아나지 않는다", async () => {
  const db = calendarDb("annual", 1, [item.endOn], "근무", { ...item, startOn: item.endOn });
  const result = await legacy.buildLegacyResponse(db, user.id, false, true, today);
  const year = result.years.find(row => row.year === 2026);
  assert.equal(year.daily.find(row => row.requestId === id).days, 0);
  assert.equal(year.monthly[11], 0);
  const personal = await overview.buildAnnualPersonal(db, user.id, "가상", today);
  assert.equal(personal.mine[0].days, 0);
});
