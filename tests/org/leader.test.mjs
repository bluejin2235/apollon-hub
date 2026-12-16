import test from "node:test";
import assert from "node:assert/strict";
import { leaderLabel } from "../../lib/org/leader.ts";

const units = [
  { id: "p1", parent_id: null },
  { id: "t1", parent_id: "p1" }
];
const who = (job_title, org_unit_id) => ({ job_title, org_unit_id });

test("팀 소속은 직책이 팀장일 때만 팀 리더", () => {
  assert.equal(leaderLabel(who("팀장", "t1"), units), "팀 리더");
  assert.equal(leaderLabel(who(" 팀장 ", "t1"), units), "팀 리더");
  assert.equal(leaderLabel(who("이사", "t1"), units), null);
  assert.equal(leaderLabel(who("대리", "t1"), units), null);
});

test("파트 소속은 직책이 대표 · 이사 · 팀장일 때 파트 리더(팀 소속 대표는 아님)", () => {
  assert.equal(leaderLabel(who("대표", "p1"), units), "파트 리더");
  assert.equal(leaderLabel(who("대표", "t1"), units), null);
  assert.equal(leaderLabel(who("이사", "p1"), units), "파트 리더");
  assert.equal(leaderLabel(who("팀장", "p1"), units), "파트 리더");
  assert.equal(leaderLabel(who("사원", "p1"), units), null);
});

test("소속이 없거나 직책이 비면 리더가 아니다", () => {
  assert.equal(leaderLabel(who("팀장", null), units), null);
  assert.equal(leaderLabel(who("팀장", "없는곳"), units), null);
  assert.equal(leaderLabel(who(null, "t1"), units), null);
  assert.equal(leaderLabel(who("", "p1"), units), null);
});
