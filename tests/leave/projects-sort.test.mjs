import assert from "node:assert/strict";
import { test } from "node:test";
import { columns, nextSort, sortProjects } from "../../app/projects/sort.ts";

test("숫자 순서로 정렬하고 중복 코드와 서버 순서를 보존한다", () => {
  const rows = ["A26B04", "A21B10", "A26B04", "A21B02", "A21B3"].map((code, id) => ({ code, id }));
  const asc = nextSort(null, "code");
  const desc = nextSort(asc, "code");
  const reset = nextSort(desc, "code");
  const ids = (sort) => sortProjects(rows, sort).map((row) => row.id);
  assert.deepEqual(ids(asc), [3, 4, 1, 0, 2]);
  assert.deepEqual(ids(desc), [0, 2, 1, 4, 3]);
  assert.equal(reset, null);
  assert.deepEqual(ids(reset), [0, 1, 2, 3, 4]);
  assert.deepEqual(nextSort(desc, "name"), { key: "name", direction: "ascending" });
});

test("일곱 열 모두 한글을 정렬하고 양방향에서 빈 값은 마지막에 둔다", () => {
  const empty = ["선택", "-", "", null, " "];
  for (const [key] of columns) {
    const rows = ["하늘", ...empty, "가을"].map((value) => ({ [key]: value }));
    const values = (sort) => sortProjects(rows, sort).map((row) => row[key]);
    const asc = nextSort(null, key);
    assert.deepEqual(values(asc), ["가을", "하늘", ...empty]);
    assert.deepEqual(values(nextSort(asc, key)), ["하늘", "가을", ...empty]);
  }
});
