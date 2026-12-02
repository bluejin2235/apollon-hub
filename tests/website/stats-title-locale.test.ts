import assert from "node:assert/strict";
import { describe, it } from "node:test";

import "./stats-env";

import { buildTitles, pageTitleFromPath } from "../../components/website/stats/content-data";
import type { InsightListItem, WorkListItem } from "../../lib/website/types";

/** 12-02 블루진: 국문 줄은 국문 제목, 영문 줄은 영문 제목 */
const works = [
  {
    slug: "inspire-whale",
    title: { ko: "인스파이어 고래쇼", en: "INSPIRE Resort Whale Show 'Under the Blueland'" },
    search_title_ko: "인스파이어 리조트 고래쇼 「Under the Blueland」"
  },
  { slug: "ko-only", title: { ko: "국문만 있는 워크", en: "" }, search_title_ko: null }
] as unknown as WorkListItem[];

const insights = [
  { slug: "anchor", title: { ko: "디지털 앵커 테넌트", en: "Digital Anchor Tenant" } }
] as unknown as InsightListItem[];

const titles = buildTitles(works, insights);

describe("통계 제목은 경로 언어를 따른다", () => {
  it("국문 경로는 국문 제목 칸", () => {
    assert.equal(pageTitleFromPath("/works/inspire-whale", titles), "인스파이어 리조트 고래쇼 「Under the Blueland」");
    assert.equal(pageTitleFromPath("/insight/anchor", titles), "디지털 앵커 테넌트");
  });

  it("영문 경로는 영문 제목", () => {
    assert.equal(pageTitleFromPath("/en/works/inspire-whale", titles), "INSPIRE Resort Whale Show 'Under the Blueland'");
    assert.equal(pageTitleFromPath("/en/insight/anchor", titles), "Digital Anchor Tenant");
  });

  it("영문 제목이 비었을 때만 국문으로", () => {
    assert.equal(pageTitleFromPath("/en/works/ko-only", titles), "국문만 있는 워크");
  });

  it("영문 고정 화면은 영문 이름", () => {
    assert.equal(pageTitleFromPath("/en/insight", titles), "Insight");
    assert.equal(pageTitleFromPath("/insight", titles), "인사이트 목록");
    assert.equal(pageTitleFromPath("/en/about", titles), "About");
  });
});
