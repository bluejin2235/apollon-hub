import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { isUserTyping } from "../../components/website/use-auto-partial-save";
import { mergeReloadedDraft } from "../../lib/website/reload-draft";

const doc = (el: Record<string, unknown> | null) => ({ activeElement: el as unknown as Element | null });

describe("isUserTyping — 글 칸에 커서가 있으면 자동 저장을 미룬다", () => {
  it("글 칸", () => {
    assert.equal(isUserTyping(doc({ tagName: "INPUT", type: "text" })), true);
    assert.equal(isUserTyping(doc({ tagName: "INPUT", type: "url" })), true);
    assert.equal(isUserTyping(doc({ tagName: "TEXTAREA" })), true);
    assert.equal(isUserTyping(doc({ tagName: "DIV", isContentEditable: true })), true);
  });

  it("글 칸이 아님", () => {
    assert.equal(isUserTyping(doc(null)), false);
    assert.equal(isUserTyping(doc({ tagName: "BODY" })), false);
    assert.equal(isUserTyping(doc({ tagName: "BUTTON" })), false);
    assert.equal(isUserTyping(doc({ tagName: "INPUT", type: "checkbox" })), false);
    assert.equal(isUserTyping(doc({ tagName: "INPUT", type: "file" })), false);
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
