import test from "node:test";
import assert from "node:assert/strict";
import { JOB_TITLES, acceptableJobTitle, jobTitleChoices } from "../../lib/org/job-titles.ts";

test("직책 4개와 표기 「매니져」", () => {
  assert.deepEqual([...JOB_TITLES], ["대표", "이사", "팀장", "매니져"]);
});

test("목록 안 값이면 선택지는 4개 그대로", () => {
  const list = jobTitleChoices("팀장");
  assert.equal(list.length, 4);
  assert.ok(list.every((item) => !item.legacy));
});

test("목록 밖 저장 값은 선택지에 하나 더 보인다", () => {
  const list = jobTitleChoices("부장");
  assert.equal(list.length, 5);
  assert.deepEqual(list[4], { value: "부장", label: "부장", legacy: true });
});

test("비어 있으면 선택지는 4개", () => {
  assert.equal(jobTitleChoices(null).length, 4);
  assert.equal(jobTitleChoices("").length, 4);
});

test("서버는 빈 값 · 4개 · 지금 저장된 값만 받는다", () => {
  assert.equal(acceptableJobTitle(null, "부장"), true);
  assert.equal(acceptableJobTitle("", "부장"), true);
  assert.equal(acceptableJobTitle("이사", null), true);
  assert.equal(acceptableJobTitle("부장", "부장"), true);
  assert.equal(acceptableJobTitle("부장", "차장"), false);
  assert.equal(acceptableJobTitle("부장", null), false);
  assert.equal(acceptableJobTitle("매니저", null), false);
});
