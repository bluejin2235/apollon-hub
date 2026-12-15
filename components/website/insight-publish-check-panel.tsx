"use client";

import { PUBLISH_MSG_ALT, PUBLISH_MSG_SUMMARY } from "@/lib/website/api-fail-message";
import type { CheckInsights } from "@/lib/website/types";
import {
  INSIGHT_CHECK_LABEL,
  INSIGHT_PROBLEM_FLAGS,
  INSIGHT_WARN_FLAGS
} from "@/lib/website/checks";
import {
  isMissingAlt,
  isNumericOnlyAlt,
  isShortAlt,
  isTemporaryAlt,
  isWeakEnglishAlt
} from "@/lib/website/placeholder-alt";
import {
  KEY_ALT_REVIEW_EN_TITLE,
  KEY_ALT_REVIEW_EN_WHERE,
  KEY_ALT_REVIEW_TITLE,
  KEY_ALT_REVIEW_WHERE
} from "@/lib/website/alt-review";
import {
  formatSmallBodyImageTitle,
  formatSmallBodyImageWhere
} from "@/lib/website/spec";
import { listSmallInsightBodyImages } from "@/lib/website/small-body-image";
import {
  countInsightAiUnconfirmed,
  type InsightDetail,
  type InsightEditorTab
} from "@/lib/website/insight-detail";
import { asLoc } from "@/lib/website/work-detail";

export type InsightCheckItemKind = "problem" | "warn";

export type InsightCheckItem = {
  flag:
    | (typeof INSIGHT_PROBLEM_FLAGS)[number]
    | (typeof INSIGHT_WARN_FLAGS)[number]
    | "weak_english_alt"
    | "short_alt"
    | "temp_alt"
    | "numeric_alt"
    | "key_alt_review"
    | "key_alt_review_en";
  kind: InsightCheckItemKind;
  tab: InsightEditorTab;
  title: string;
  where: string;
  /** 본문 탭에서 펼칠 블록 */
  blockId?: string;
  focusId?: string;
};

const TAB_NAME: Record<InsightEditorTab, string> = {
  basic: "기본정보",
  content: "본문",
  related: "연결",
  history: "이력"
};

type InsightServerFlag =
  | (typeof INSIGHT_PROBLEM_FLAGS)[number]
  | (typeof INSIGHT_WARN_FLAGS)[number];

const FLAG_TAB: Record<InsightServerFlag, InsightEditorTab> = {
  missing_summary_en: "basic",
  missing_key_alt: "basic",
  no_key_image: "basic",
  key_image_size_unknown: "basic",
  key_image_too_small: "basic",
  no_tags: "basic",
  stale_draft: "basic",
  no_blocks: "content",
  missing_body_en: "content",
  missing_qa_en: "content",
  empty_blocks: "content",
  missing_image_alt: "content",
  ai_unconfirmed: "content",
  body_image_too_small: "content",
  no_related: "related"
};

const FLAG_SUB: Record<InsightServerFlag, string> = {
  missing_summary_en: "검색과 AI 가 이 글을 읽습니다",
  missing_key_alt: "이미지를 못 보는 사람과 AI 가 읽습니다",
  no_key_image: "목록 카드·링크 공유에 쓰는 대표 이미지를 올려 주세요.",
  key_image_size_unknown: "대표 이미지를 다시 올리면 가로·세로 크기가 함께 저장됩니다.",
  key_image_too_small: "긴 변이 800 이상이어야 합니다.",
  no_blocks: "본문 탭에서 블록을 쌓아 주세요. 섹션은 없습니다.",
  missing_image_alt: "대체 텍스트를 채워 주세요. 화면에 안 보입니다.",
  ai_unconfirmed: "AI가 만든 캡션을 확인해야 공개할 수 있습니다.",
  missing_body_en: "글 블록의 영문을 채워 주세요.",
  missing_qa_en: "질문·답변 블록의 영문을 채워 주세요.",
  empty_blocks: "비어 있는 블록은 화면에 안 나옵니다.",
  body_image_too_small: "본문 이미지 긴 변이 1600 미만입니다.",
  no_tags: "3~6개",
  no_related: "화면에는 4개가 나옵니다",
  stale_draft: "초안이 오래되었습니다. 내용을 확인하고 저장하세요."
};

export type MissingImageAltSpot = {
  blockId: string;
  blockIndex: number;
  imageIndex: number;
  label: string;
};

function orderedInsightBlocks(insight: InsightDetail) {
  const sections = [...(insight.insight_sections ?? [])].sort((a, b) => a.sort - b.sort);
  const sectionIds = new Set(sections.map((s) => s.id));
  const blocks = [...(insight.insight_blocks ?? [])].sort((a, b) => a.sort - b.sort);
  const ordered = [
    ...sections.flatMap((section) => blocks.filter((b) => b.section_id === section.id)),
    ...blocks.filter((b) => !b.section_id || !sectionIds.has(b.section_id))
  ];
  const seen = new Set<string>();
  return ordered.filter((b) => {
    if (seen.has(b.id)) return false;
    seen.add(b.id);
    return true;
  });
}

/** 국문 대체 텍스트가 빈 본문 이미지 위치 (공개 막음) */
export function findMissingInsightImageAlts(insight: InsightDetail): MissingImageAltSpot[] {
  const unique = orderedInsightBlocks(insight);
  const spots: MissingImageAltSpot[] = [];
  unique.forEach((block, blockIndex) => {
    const images = [...(block.insight_images ?? [])].sort((a, b) => a.sort - b.sort);
    images.forEach((image, imageIndex) => {
      const alt = asLoc(image.alt);
      if (!isMissingAlt(alt.ko)) return;
      spots.push({
        blockId: block.id,
        blockIndex: blockIndex + 1,
        imageIndex: imageIndex + 1,
        label: `본문 ${blockIndex + 1}번째 블록 · 이미지 ${imageIndex + 1}장`
      });
    });
  });
  return spots;
}

/** 영문 대체 텍스트가 비었거나 임시·한글인 칸 수 (대표 + 본문) */
export function countWeakInsightEnglishAlts(
  insight: InsightDetail,
  keyAltEn?: string | null
): number {
  let n = 0;
  const keyEn = keyAltEn ?? asLoc(insight.key_image_alt).en;
  if (isWeakEnglishAlt(keyEn)) n += 1;
  for (const block of orderedInsightBlocks(insight)) {
    for (const image of block.insight_images ?? []) {
      if (isWeakEnglishAlt(asLoc(image.alt).en)) n += 1;
    }
  }
  return n;
}

function countInsightKoAlts(
  insight: InsightDetail,
  keyAltKo: string | null | undefined,
  test: (text: string) => boolean
): number {
  let n = 0;
  if (test(keyAltKo ?? asLoc(insight.key_image_alt).ko)) n += 1;
  for (const block of orderedInsightBlocks(insight)) {
    for (const image of block.insight_images ?? []) {
      if (test(asLoc(image.alt).ko)) n += 1;
    }
  }
  return n;
}

/** 국문 대체 텍스트가 한 글자인 칸 수 (대표 + 본문). 공개는 막지 않는다 */
export function countShortInsightAlts(insight: InsightDetail, keyAltKo?: string | null): number {
  return countInsightKoAlts(insight, keyAltKo, isShortAlt);
}

/** 국문 대체 텍스트가 「임시」 같은 임시값인 칸 수 (대표 + 본문). 공개는 막지 않는다 — 나중에 채울 목록 */
export function countTemporaryInsightAlts(insight: InsightDetail, keyAltKo?: string | null): number {
  return countInsightKoAlts(insight, keyAltKo, isTemporaryAlt);
}

/** 국문 대체 텍스트가 숫자만인 칸 수 (「1987」 등, 대표 + 본문). 공개는 막지 않는다 */
export function countNumericInsightAlts(insight: InsightDetail, keyAltKo?: string | null): number {
  return countInsightKoAlts(insight, keyAltKo, isNumericOnlyAlt);
}

function whereLine(tab: InsightEditorTab, detail: string) {
  return `${TAB_NAME[tab]} · ${detail}`;
}

function flagOn(check: CheckInsights, flag: InsightServerFlag): boolean {
  const value = check[flag];
  if (flag === "empty_blocks") return Number(value) > 0;
  return Boolean(value);
}

export function buildInsightCheckItems(
  insight: InsightDetail,
  check: CheckInsights,
  opts?: {
    summaryKo?: string | null;
    keyAltKo?: string | null;
    keyAltEn?: string | null;
    /** 대표 이미지를 바꾼 뒤 남은 설명 — 확인 필요 (국문은 차단, 영문은 경고) */
    keyAltReview?: { ko: boolean; en: boolean };
  }
): InsightCheckItem[] {
  const aiCount = countInsightAiUnconfirmed(insight);
  const missingAlts = findMissingInsightImageAlts(insight);
  const smallBody = listSmallInsightBodyImages(insight);
  const summaryKo = opts?.summaryKo ?? asLoc(insight.summary).ko;
  const keyAltKo = opts?.keyAltKo ?? asLoc(insight.key_image_alt).ko;
  const weakEnCount = countWeakInsightEnglishAlts(insight, opts?.keyAltEn);
  const shortAltCount = countShortInsightAlts(insight, keyAltKo);
  const tempAltCount = countTemporaryInsightAlts(insight, keyAltKo);
  const numericAltCount = countNumericInsightAlts(insight, keyAltKo);
  const all: InsightCheckItem[] = [
    ...INSIGHT_PROBLEM_FLAGS.map((flag) => {
      let title = INSIGHT_CHECK_LABEL[flag];
      let where = whereLine(FLAG_TAB[flag], FLAG_SUB[flag]);
      let blockId: string | undefined;
      let focusId: string | undefined;

      if (flag === "missing_summary_en") {
        title = PUBLISH_MSG_SUMMARY;
        focusId = "insight-field-summary";
      }
      if (flag === "missing_key_alt") {
        title = PUBLISH_MSG_ALT;
        focusId = "insight-field-key-alt";
      }

      if (flag === "ai_unconfirmed" && aiCount > 0) {
        title = `AI가 만든 캡션 ${aiCount}개가 확인 전입니다`;
      }

      if (flag === "missing_image_alt" && missingAlts.length > 0) {
        const first = missingAlts[0]!;
        title =
          missingAlts.length === 1
            ? `${first.label}에 대체 텍스트가 없습니다`
            : `${first.label}에 대체 텍스트가 없습니다 · 외 ${missingAlts.length - 1}곳`;
        where = whereLine(
          "content",
          missingAlts.length === 1
            ? "대체 텍스트를 채워 주세요. 화면에 안 보입니다."
            : missingAlts.map((s) => s.label).join(" · ")
        );
        blockId = first.blockId;
      }

      return {
        flag,
        kind: "problem" as const,
        tab: FLAG_TAB[flag],
        title,
        where,
        blockId,
        focusId
      };
    }),
    ...INSIGHT_WARN_FLAGS.map((flag) => {
      let title = INSIGHT_CHECK_LABEL[flag];
      let where = whereLine(FLAG_TAB[flag], FLAG_SUB[flag]);
      let blockId: string | undefined;
      if (flag === "empty_blocks" && Number(check.empty_blocks) > 0) {
        title = `비어 있는 블록이 ${Number(check.empty_blocks)}개 있습니다`;
      }
      if (flag === "body_image_too_small") {
        const first = smallBody[0];
        title = formatSmallBodyImageTitle(smallBody.length);
        where = whereLine(
          "content",
          first ? formatSmallBodyImageWhere(first.blockIndex) : formatSmallBodyImageWhere(1)
        );
        blockId = first?.blockId;
      }
      return {
        flag,
        kind: "warn" as const,
        tab: FLAG_TAB[flag],
        title,
        where,
        blockId
      };
    }),
    {
      flag: "weak_english_alt" as const,
      kind: "warn" as const,
      tab: "basic" as const,
      title: `영문 대체 텍스트 없음 ${weakEnCount}건`,
      where: whereLine(
        "basic",
        "영문을 채우거나, 영문 칸에 한글이 들어가지 않게 고쳐 주세요. 비어 있어도 공개할 수 있습니다"
      ),
      focusId: "insight-field-key-alt"
    },
    {
      flag: "temp_alt" as const,
      kind: "warn" as const,
      tab: "basic" as const,
      title: `대체 텍스트가 임시값입니다 ${tempAltCount}건`,
      where: whereLine("basic", "「임시」처럼 나중에 채울 값입니다. 무엇이 어디에 있는지 한 문장으로 바꿔 주세요. 그대로 공개할 수 있습니다"),
      focusId: "insight-field-key-alt"
    },
    {
      flag: "short_alt" as const,
      kind: "warn" as const,
      tab: "basic" as const,
      title: `대체 텍스트가 한 글자입니다 ${shortAltCount}건`,
      where: whereLine("basic", "무엇이 어디에 있는지 한 문장으로 쓰면 더 좋습니다. 그대로 공개할 수 있습니다"),
      focusId: "insight-field-key-alt"
    },
    {
      flag: "numeric_alt" as const,
      kind: "warn" as const,
      tab: "basic" as const,
      title: `대체 텍스트가 숫자만입니다 ${numericAltCount}건`,
      where: whereLine(
        "basic",
        "작품명이나 사진 속 숫자가 맞는지 확인해 주세요. 무엇인지 한 문장으로 쓰면 더 좋습니다. 그대로 공개할 수 있습니다"
      ),
      focusId: "insight-field-key-alt"
    },
    {
      flag: "key_alt_review" as const,
      kind: "problem" as const,
      tab: "basic" as const,
      title: KEY_ALT_REVIEW_TITLE,
      where: whereLine("basic", KEY_ALT_REVIEW_WHERE),
      focusId: "insight-field-key-alt"
    },
    {
      flag: "key_alt_review_en" as const,
      kind: "warn" as const,
      tab: "basic" as const,
      title: KEY_ALT_REVIEW_EN_TITLE,
      where: whereLine("basic", KEY_ALT_REVIEW_EN_WHERE),
      focusId: "insight-field-key-alt"
    }
  ];
  return all.filter((item) => {
    if (item.flag === "missing_summary_en") {
      return !summaryKo.trim();
    }
    if (item.flag === "missing_key_alt") {
      return isMissingAlt(keyAltKo);
    }
    if (item.flag === "missing_image_alt") {
      return missingAlts.length > 0 || flagOn(check, "missing_image_alt");
    }
    if (item.flag === "weak_english_alt") {
      return weakEnCount > 0;
    }
    if (item.flag === "temp_alt") return tempAltCount > 0;
    if (item.flag === "short_alt") {
      return shortAltCount > 0;
    }
    if (item.flag === "numeric_alt") return numericAltCount > 0;
    if (item.flag === "key_alt_review") return Boolean(opts?.keyAltReview?.ko);
    if (item.flag === "key_alt_review_en") return Boolean(opts?.keyAltReview?.en);
    if (item.flag === "body_image_too_small") return smallBody.length > 0;
    return flagOn(check, item.flag);
  });
}

export function InsightPublishCheckList({
  items,
  onGo,
  overlay = false
}: {
  items: InsightCheckItem[];
  onGo: (item: InsightCheckItem) => void;
  overlay?: boolean;
}) {
  if (items.length === 0) return null;

  return (
    <div className={overlay ? "pt-1" : "mt-3.5 border-t border-slate-200 pt-1"}>
      {items.map((item) => (
        <div
          key={item.flag}
          className="flex items-start gap-2.5 border-t border-slate-100 py-2 first:border-t-0"
        >
          <span
            className={`shrink-0 whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] ${
              item.kind === "problem"
                ? "bg-red-100 text-red-600"
                : "bg-amber-100 text-amber-700"
            }`}
          >
            {item.kind === "problem" ? "필수" : "권장"}
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-[13px] text-slate-900">{item.title}</p>
            <p className="mt-0.5 text-[11px] text-slate-400">{item.where}</p>
          </div>
          <button
            type="button"
            className="shrink-0 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] text-slate-600 hover:bg-slate-50"
            onClick={() => onGo(item)}
          >
            가기
          </button>
        </div>
      ))}
    </div>
  );
}
