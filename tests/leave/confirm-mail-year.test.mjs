// 확정 메일의 「신청 전 연차 · 처리 뒤 남은 연차」는 신청 날짜가 속한 해 기준 (블루진 12-28)
import assert from "node:assert/strict";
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
const rules = await import("../../lib/leave/rules.ts");
hooks.deregister();

const today = "2026-12-28";
const userId = "synthetic";
const row = (id, type, start, end, days) => ({ id, user_id: userId, leave_type: type, status: "confirmed", start_on: start, end_on: end, days });
function fixture(requests) {
  return fakeDb({
    leave_staff: [{ user_id: userId, hire_date: "2020-06-11", leave_date: null }],
    leave_grants: [{ id: "annual-2026", user_id: userId, kind: "annual", year: 2026, granted_on: "2026-01-01", expires_on: "2026-12-31", days: 17 }],
    leave_requests: requests,
    leave_holidays: [{ holiday_on: "2027-01-01", kind: "public", days: 1 }],
    leave_weekend_work: []
  });
}
// 메일 본문이 그리는 값 그대로: 신청 전 = remainingAfter + daysInBalanceYear, 처리 뒤 = remainingAfter
async function confirmed(requests, target, edited = false, balance) {
  const mails = [];
  const { mailConfirmed } = loadTs("lib/leave/request-confirmation.ts", {
    "./mail": { leaveMailLive: () => true, sendOwnLeaveStatusMail: async () => true,
      sendLeaveConfirmedMail: async (_admin, _user, p) => { mails.push(p); return true; } },
    "./notion-sink": {},
    "./ledger-db": { ...ledgerModule, kstToday: () => today },
    "./rules": rules
  });
  await mailConfirmed(fixture(requests), userId, target.id, target.leave_type, target.start_on, target.end_on, target.days, edited, "skipped", false, balance);
  assert.equal(mails.length, 1);
  const [p] = mails;
  return { year: p.balanceYear, before: p.remainingAfter + p.daysInBalanceYear, after: p.remainingAfter };
}

// 올해 13.5일 사용(남은 3.5일 = 이월 예정) + 2027 부여 예정 17일, 2027-01-18~22 5일은 이미 확정
const used2026 = row("a", "annual", "2026-12-01", "2026-12-18", 13.5);
const later2027 = row("b", "annual", "2027-01-18", "2027-01-22", 5);

test("내년 날짜 확정 메일은 내년 기준: 신청 전 20.50 → 처리 뒤 19.50 (이택진 1/8)", async () => {
  const target = row("new", "annual", "2027-01-08", "2027-01-08", 1);
  assert.deepEqual(await confirmed([used2026, later2027, target], target), { year: "2027", before: 20.5, after: 19.5 });
  // 반차도 같은 기준
  const half = row("new", "half_pm", "2027-01-08", "2027-01-08", 0.5);
  assert.deepEqual(await confirmed([used2026, later2027, half], half), { year: "2027", before: 20.5, after: 20 });
  // 수정 확정 메일: 고친 뒤 날짜가 내년이면 내년 기준
  assert.deepEqual(await confirmed([used2026, later2027, target], target, true), { year: "2027", before: 20.5, after: 19.5 });
});

test("내년 날짜: 그 날 이전에 확정된 내년 사용은 빼고 보여 준다", async () => {
  const target = row("new", "annual", "2027-02-01", "2027-02-02", 2);
  assert.deepEqual(await confirmed([used2026, later2027, target], target), { year: "2027", before: 15.5, after: 13.5 });
});

test("올해 날짜 확정 메일은 기존과 같다 (올해 기준)", async () => {
  const target = row("new", "annual", "2026-12-29", "2026-12-29", 1);
  // 올해 17 − 13.5 − 1 = 2.5일. 내년 확정분은 올해 숫자에 섞지 않는다
  assert.deepEqual(await confirmed([used2026, target], target), { year: "2026", before: 3.5, after: 2.5 });
});

test("연말을 걸친 신청은 시작일이 속한 해 기준이고 그 해에 쓴 날만 센다", async () => {
  const target = row("new", "annual", "2026-12-30", "2027-01-04", 3); // 12/30 · 12/31 + 1/4 (1/1 공휴일, 주말 제외)
  assert.deepEqual(await confirmed([used2026, target], target), { year: "2026", before: 3.5, after: 1.5 });
});

test("마이너스 승인 메일은 받은 판정 값을 그대로 쓴다", async () => {
  const target = row("new", "annual", "2027-01-08", "2027-01-08", 1);
  const balance = { status: "requested", balanceYear: "2027", remainingBefore: 0.5, negativeDays: 0.5, cumulativeNegativeDays: 0.5 };
  const mails = [];
  const { mailConfirmed } = loadTs("lib/leave/request-confirmation.ts", {
    "./mail": { leaveMailLive: () => true, sendLeaveConfirmedMail: async (_a, _u, p) => { mails.push(p); return true; } },
    "./notion-sink": {}, "./ledger-db": { ...ledgerModule, kstToday: () => today, loadLedger: async () => { throw new Error("장부를 다시 읽지 않는다"); } }, "./rules": rules
  });
  await mailConfirmed(fixture([target]), userId, "new", "annual", "2027-01-08", "2027-01-08", 1, false, "skipped", true, balance);
  assert.equal(mails[0].balance, balance);
  assert.equal(mails[0].approvedNegative, true);
});
