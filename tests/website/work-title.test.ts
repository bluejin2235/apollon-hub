import assert from "node:assert/strict";
import { describe, it } from "node:test";

import "./stats-env";

import { workDisplayTitle, workTitleText } from "../../lib/website/work-title";
import { buildTitles, pageTitleFromPath } from "../../components/website/stats/content-data";
import { workTitle } from "../../lib/website/checks";
import { homeTitle } from "../../lib/website/home";
import { hitTitle } from "../../components/website/content-picker-modal";
import type { SearchHit } from "../../lib/website/api";
import type { InsightListItem, WorkListItem } from "../../lib/website/types";

describe("workDisplayTitle — 홈페이지와 같은 규칙", () => {
  it("국문 제목 칸이 있으면 앞뒤 공백을 빼고 그 값", () => {
    assert.deepEqual(workDisplayTitle({ ko: "Star Avenue", en: "Star Avenue" }, "  스타 애비뉴  "), {
      ko: "스타 애비뉴",
      en: "Star Avenue"
    });
  });

  it("국문 제목 칸이 비거나 공백뿐이면 title.ko", () => {
    assert.equal(workDisplayTitle({ ko: "가나", en: "AB" }, null).ko, "가나");
    assert.equal(workDisplayTitle({ ko: "가나", en: "AB" }, undefined).ko, "가나");
    assert.equal(workDisplayTitle({ ko: "가나", en: "AB" }, "   ").ko, "가나");
  });

  it("영문은 늘 title.en, 제목이 없으면 빈 값", () => {
    assert.deepEqual(workDisplayTitle(null, "스타"), { ko: "스타", en: "" });
    assert.deepEqual(workDisplayTitle(undefined, null), { ko: "", en: "" });
  });
});

describe("workTitleText — 한 줄 이름", () => {
  it("국문 → 영문 → fallback 순서", () => {
    assert.equal(workTitleText({ ko: "Eng", en: "Eng" }, "국문", "slug"), "국문");
    assert.equal(workTitleText({ ko: "  ", en: "Only En" }, null, "slug"), "Only En");
    assert.equal(workTitleText(null, "", "slug"), "slug");
    assert.equal(workTitleText(null, null), "");
  });
});

function work(slug: string, title: WorkListItem["title"], search?: string | null): WorkListItem {
  return { slug, title, search_title_ko: search } as WorkListItem;
}

describe("화면별 워크 이름", () => {
  it("통계: /works/<slug> 경로 이름이 국문 제목 칸을 따른다. 인사이트는 그대로", () => {
    const titles = buildTitles(
      [work("star", { ko: "Star Avenue", en: "Star Avenue" }, "스타 애비뉴"), work("old", { ko: "옛 제목", en: "Old" })],
      [{ slug: "note", title: { ko: "인사이트", en: "Insight" } } as InsightListItem]
    );
    assert.equal(pageTitleFromPath("/works/star", titles), "스타 애비뉴");
    // 12-02 블루진: 영문 경로는 영문 제목
    assert.equal(pageTitleFromPath("/en/works/star", titles), "Star Avenue");
    assert.equal(pageTitleFromPath("/works/old", titles), "옛 제목");
    assert.equal(pageTitleFromPath("/insight/note", titles), "인사이트");
  });

  it("워크 목록·대시보드 workTitle", () => {
    assert.equal(workTitle(work("star", { ko: "Star Avenue", en: "Star Avenue" }, "스타 애비뉴")), "스타 애비뉴");
    assert.equal(workTitle(work("star", { ko: "", en: "Star Avenue" })), "star");
  });

  it("홈 편성 후보 homeTitle", () => {
    assert.equal(homeTitle({ title: { ko: "Eng", en: "Eng" }, search_title_ko: "국문", slug: "s" }), "국문");
    assert.equal(homeTitle({ title: { ko: "", en: "Eng" }, slug: "s" }), "Eng");
  });

  it("연결 고르기 hitTitle: 워크만 국문 제목 칸을 본다", () => {
    const base = { id: "1", slug: "s", key_image: null, category: null, status: "published" };
    const workHit: SearchHit = { ...base, type: "work", title: { ko: "Eng", en: "Eng" }, search_title_ko: "국문" };
    const insightHit: SearchHit = { ...base, type: "insight", title: { ko: "인사이트" }, search_title_ko: "무시" };
    assert.equal(hitTitle(workHit), "국문");
    assert.equal(hitTitle(insightHit), "인사이트");
    assert.equal(hitTitle({ ...base, type: "page", title: "About" }), "About");
  });
});
