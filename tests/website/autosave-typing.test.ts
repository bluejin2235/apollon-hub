import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { armAutoSaveTimer, setComposingForTest } from "../../components/website/use-auto-partial-save";
import { mergeReloadedDraft } from "../../lib/website/reload-draft";

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe("armAutoSaveTimer — 입력 멈춤 뒤 저장, 한글 조합 중에는 미룸", () => {
  it("멈춘 뒤 정한 시간에 저장", async () => {
    setComposingForTest(false);
    const ref: { current: ReturnType<typeof setTimeout> | null } = { current: null };
    let runs = 0;
    armAutoSaveTimer(ref, () => (runs += 1), 20);
    await wait(5);
    assert.equal(runs, 0);
    await wait(40);
    assert.equal(runs, 1);
  });

  it("다시 입력하면 처음부터 다시 기다림", async () => {
    setComposingForTest(false);
    const ref: { current: ReturnType<typeof setTimeout> | null } = { current: null };
    let runs = 0;
    armAutoSaveTimer(ref, () => (runs += 1), 30);
    await wait(20);
    armAutoSaveTimer(ref, () => (runs += 1), 30);
    await wait(20);
    assert.equal(runs, 0);
    await wait(30);
    assert.equal(runs, 1);
  });

  it("조합 중이면 저장하지 않고, 조합이 끝나면 저장", async () => {
    setComposingForTest(true);
    const ref: { current: ReturnType<typeof setTimeout> | null } = { current: null };
    let runs = 0;
    armAutoSaveTimer(ref, () => (runs += 1), 10);
    await wait(40);
    assert.equal(runs, 0);
    setComposingForTest(false);
    await wait(700);
    assert.equal(runs, 1);
  });
});

describe("mergeReloadedDraft — 저장 뒤 불러오기가 쓰는 글을 덮지 않는다", () => {
  const base = { title: "옛 제목", subtitle: "옛 부제", slug: "a" };

  it("처음 불러오기는 서버 값", () => {
    const fresh = { ...base };
    assert.deepEqual(mergeReloadedDraft(null, fresh, null, new Map(), 0), fresh);
  });

  it("저장 요청 뒤에 더 쓴 칸은 화면 값", () => {
    const prev = { ...base, title: "새 제목 더 씀" };
    const fresh = { ...base, title: "새 제목" };
    const edited = new Map([["title", 5]]);
    assert.equal(mergeReloadedDraft(prev, fresh, base, edited, 4).title, "새 제목 더 씀");
  });

  it("아직 저장 안 된 다른 칸은 화면 값", () => {
    const prev = { ...base, title: "새 제목", subtitle: "고치는 중" };
    const fresh = { ...base, title: "새 제목" };
    const edited = new Map([["title", 3], ["subtitle", 2]]);
    const out = mergeReloadedDraft(prev, fresh, base, edited, 4);
    assert.equal(out.subtitle, "고치는 중");
    assert.equal(out.title, "새 제목");
  });

  it("서버가 바꾼 값(정리된 주소 등)은 서버 값", () => {
    const prev = { ...base, slug: "A B" };
    const fresh = { ...base, slug: "a-b" };
    const edited = new Map([["slug", 2]]);
    assert.equal(mergeReloadedDraft(prev, fresh, base, edited, 4).slug, "a-b");
  });

  it("안 고친 칸은 서버 값", () => {
    const prev = { ...base };
    const fresh = { ...base, subtitle: "다른 사람이 바꿈" };
    assert.equal(mergeReloadedDraft(prev, fresh, base, new Map(), 0).subtitle, "다른 사람이 바꿈");
  });
});
