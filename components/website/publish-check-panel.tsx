"use client";

import type { CheckWorks } from "@/lib/website/types";
import { PROBLEM_FLAGS, WARN_FLAGS } from "@/lib/website/checks";
import { PUBLISH_MSG_ALT, PUBLISH_MSG_SUMMARY } from "@/lib/website/api-fail-message";
import {
  isMissingAlt,
  isNumericOnlyAlt,
  isShortAlt,
  isTemporaryAlt,
  isWeakEnglishAlt
} from "@/lib/website/placeholder-alt";
import { formatSmallBodyImageTitle, formatSmallBodyImageWhere } from "@/lib/website/spec";
import {
  KEY_ALT_REVIEW_EN_TITLE,
  KEY_ALT_REVIEW_EN_WHERE,
  KEY_ALT_REVIEW_TITLE,
  KEY_ALT_REVIEW_WHERE
} from "@/lib/website/alt-review";
import { isLongEdgeTooSmall } from "@/lib/website/image-long-edge";
import { listSmallWorkBodyImages } from "@/lib/website/small-body-image";
import type { EditorTab, WorkDetail } from "@/lib/website/work-detail";
import { aiUnconfirmedBySection, asLoc, countAiUnconfirmed } from "@/lib/website/work-detail";

export type CheckItemKind = "problem" | "warn";

export type WorkCheckItem = {
  flag:
    | (typeof PROBLEM_FLAGS)[number]
    | (typeof WARN_FLAGS)[number]
    | `video:${string}`
    | "missing_summary"
    | "creator_words_empty"
    | "creator_words_missing_ko"
    | "creator_words_missing_en"
    | "missing_location_en"
    | "weak_english_alt"
    | "short_alt"
    | "temp_alt"
    | "numeric_alt"
    | "key_alt_review"
    | "key_alt_review_en";
  kind: CheckItemKind;
  tab: EditorTab;
  title: string;
  where: string;
  blockId?: string;
  /** 기본정보 탭 안 특정 칸으로 스크롤 */
  focusId?: string;
};

const TAB_NAME: Record<EditorTab, string> = {
  basic: "기본정보",
  content: "본문",
  interview: "Creator’s Word",
  credits: "크레딧",
  faq: "FAQ",
  related: "연결",
  history: "이력"
};

function whereLine(tab: EditorTab, detail: string) {
  return `${TAB_NAME[tab]} · ${detail}`;
}

/** 국문 대체 텍스트가 없거나 의미 없는 본문 이미지 */
export function findMissingWorkImageAlts(work: WorkDetail): { count: number; blockId?: string } {
  let count = 0;
  let blockId: string | undefined;
  const sections = [...(work.work_sections ?? [])]
    .filter((section) => section.kind !== "interview")
    .sort((a, b) => a.sort - b.sort);
  for (const section of sections) {
    const blocks = [...(section.content_blocks ?? [])].sort((a, b) => a.sort - b.sort);
    for (const block of blocks) {
      for (const image of block.block_images ?? []) {
        if (!isMissingAlt(asLoc(image.alt).ko)) continue;
        count += 1;
        if (!blockId) blockId = block.id;
      }
    }
  }
  return { count, blockId };
}

/** 영문 대체 텍스트가 비었거나 임시·한글인 칸 수 (대표 + 본문) */
export function countWeakWorkEnglishAlts(
  work: WorkDetail,
  keyAltEn?: string | null
): number {
  let n = 0;
  const keyEn = keyAltEn ?? asLoc(work.key_image_alt).en;
  if (isWeakEnglishAlt(keyEn)) n += 1;
  const sections = [...(work.work_sections ?? [])]
    .filter((section) => section.kind !== "interview")
    .sort((a, b) => a.sort - b.sort);
  for (const section of sections) {
    for (const block of section.content_blocks ?? []) {
      for (const image of block.block_images ?? []) {
        if (isWeakEnglishAlt(asLoc(image.alt).en)) n += 1;
      }
    }
  }
  return n;
}

function countWorkKoAlts(
  work: WorkDetail,
  keyAltKo: string | null | undefined,
  test: (text: string) => boolean
): number {
  let n = 0;
  if (test(keyAltKo ?? asLoc(work.key_image_alt).ko)) n += 1;
  for (const section of work.work_sections ?? []) {
    if (section.kind === "interview") continue;
    for (const block of section.content_blocks ?? []) {
      for (const image of block.block_images ?? []) {
        if (test(asLoc(image.alt).ko)) n += 1;
      }
    }
  }
  return n;
}

/** 국문 대체 텍스트가 한 글자인 칸 수 (대표 + 본문). 공개는 막지 않는다 */
export function countShortWorkAlts(work: WorkDetail, keyAltKo?: string | null): number {
  return countWorkKoAlts(work, keyAltKo, isShortAlt);
}

/** 국문 대체 텍스트가 「임시」 같은 임시값인 칸 수 (대표 + 본문). 공개는 막지 않는다 — 나중에 채울 목록 */
export function countTemporaryWorkAlts(work: WorkDetail, keyAltKo?: string | null): number {
  return countWorkKoAlts(work, keyAltKo, isTemporaryAlt);
}

/** 국문 대체 텍스트가 숫자만인 칸 수 (「1987」 등, 대표 + 본문). 공개는 막지 않는다 */
export function countNumericWorkAlts(work: WorkDetail, keyAltKo?: string | null): number {
  return countWorkKoAlts(work, keyAltKo, isNumericOnlyAlt);
}

/** 공개 전 점검 — 빠진 항목만. 플래그 집합은 바꾸지 않는다. */
export function buildWorkCheckItems(
  work: WorkDetail,
  check: CheckWorks,
  opts?: {
    hasCardImage?: boolean;
    summaryKo?: string | null;
    keyAltKo?: string | null;
    keyAltEn?: string | null;
    locationEn?: string | null;
    /** 대표 이미지를 바꾼 뒤 남은 설명 — 확인 필요 (국문은 차단, 영문은 경고) */
    keyAltReview?: { ko: boolean; en: boolean };
  }
): WorkCheckItem[] {
  const aiCount = countAiUnconfirmed(work);
  const aiSub = aiUnconfirmedBySection(work);
  const hasCard =
    opts?.hasCardImage !== undefined ? opts.hasCardImage : Boolean(work.card_image?.trim());
  const keyTooSmall = isLongEdgeTooSmall(work.key_image_width, work.key_image_height);
  const smallBody = listSmallWorkBodyImages(work);
  const bodySmallCount = smallBody.length;
  const firstSmall = smallBody[0];
  const summaryKo = opts?.summaryKo ?? work.summary?.ko ?? "";
  const keyAltKo = opts?.keyAltKo ?? work.key_image_alt?.ko ?? "";
  const locationEn = opts?.locationEn ?? work.location_en ?? "";
  const missingBodyAlts = findMissingWorkImageAlts(work);
  const weakEnCount = countWeakWorkEnglishAlts(work, opts?.keyAltEn);
  const shortAltCount = countShortWorkAlts(work, opts?.keyAltKo);
  const tempAltCount = countTemporaryWorkAlts(work, opts?.keyAltKo);
  const numericAltCount = countNumericWorkAlts(work, opts?.keyAltKo);

  const all: WorkCheckItem[] = [
    {
      flag: "missing_summary",
      kind: "problem",
      tab: "basic",
      title: PUBLISH_MSG_SUMMARY,
      where: whereLine("basic", "검색과 AI 가 이 프로젝트를 읽습니다"),
      focusId: "work-field-summary"
    },
    {
      flag: "missing_key_alt",
      kind: "problem",
      tab: "basic",
      title: PUBLISH_MSG_ALT,
      where: whereLine("basic", "이미지를 못 보는 사람과 AI 가 읽습니다"),
      focusId: "work-field-key-alt"
    },
    {
      flag: "key_alt_review",
      kind: "problem",
      tab: "basic",
      title: KEY_ALT_REVIEW_TITLE,
      where: whereLine("basic", KEY_ALT_REVIEW_WHERE),
      focusId: "work-field-key-alt"
    },
    {
      flag: "key_alt_review_en",
      kind: "warn",
      tab: "basic",
      title: KEY_ALT_REVIEW_EN_TITLE,
      where: whereLine("basic", KEY_ALT_REVIEW_EN_WHERE),
      focusId: "work-field-key-alt"
    },
    {
      flag: "no_key_image",
      kind: "problem",
      tab: "basic",
      title: "대표 이미지가 없습니다",
      where: whereLine("basic", "목록 카드·링크 공유에 쓰는 대표 이미지를 올려 주세요")
    },
    {
      flag: "key_image_size_unknown",
      kind: "problem",
      tab: "basic",
      title: "대표 이미지 크기 정보가 없습니다",
      where: whereLine("basic", "대표 이미지를 다시 올리면 가로·세로 크기가 함께 저장됩니다")
    },
    {
      flag: "key_image_too_small",
      kind: "problem",
      tab: "basic",
      title: "대표 이미지 긴 변이 1600 미만입니다",
      where: whereLine("basic", "긴 변이 1600 이상이어야 합니다")
    },
    {
      flag: "no_card_image",
      kind: "problem",
      tab: "basic",
      title: "썸네일에 쓸 이미지가 없습니다",
      where: whereLine("basic", "목록 카드와 링크 공유에 쓸 이미지를 고르세요")
    },
    {
      flag: "no_sections",
      kind: "problem",
      tab: "content",
      title: "본문 섹션이 없습니다",
      where: whereLine("content", "블록을 위에서부터 쌓는 순서가 페이지 왼쪽 앵커 메뉴 순서가 됩니다")
    },
    {
      flag: "missing_image_alt",
      kind: "problem",
      tab: "content",
      title:
        missingBodyAlts.count > 1
          ? `본문 이미지에 대체 텍스트가 없습니다 · ${missingBodyAlts.count}곳`
          : "본문 이미지에 대체 텍스트가 없습니다",
      where: whereLine("content", "대체 텍스트를 채워 주세요. 화면에 안 보입니다"),
      blockId: missingBodyAlts.blockId
    },
    {
      flag: "weak_english_alt",
      kind: "warn",
      tab: "basic",
      title: `영문 대체 텍스트 없음 ${weakEnCount}건`,
      where: whereLine(
        "basic",
        "영문을 채우거나, 영문 칸에 한글이 들어가지 않게 고쳐 주세요. 비어 있어도 공개할 수 있습니다"
      ),
      focusId: "work-field-key-alt"
    },
    {
      flag: "temp_alt",
      kind: "warn",
      tab: "basic",
      title: `대체 텍스트가 임시값입니다 ${tempAltCount}건`,
      where: whereLine("basic", "「임시」처럼 나중에 채울 값입니다. 무엇이 어디에 있는지 한 문장으로 바꿔 주세요. 그대로 공개할 수 있습니다"),
      focusId: "work-field-key-alt"
    },
    {
      flag: "short_alt",
      kind: "warn",
      tab: "basic",
      title: `대체 텍스트가 한 글자입니다 ${shortAltCount}건`,
      where: whereLine("basic", "무엇이 어디에 있는지 한 문장으로 쓰면 더 좋습니다. 그대로 공개할 수 있습니다"),
      focusId: "work-field-key-alt"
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
      focusId: "work-field-key-alt"
    },
    {
      flag: "ai_unconfirmed",
      kind: "problem",
      tab: "content",
      title:
        aiCount > 0 ? `AI가 만든 캡션 ${aiCount}개가 확인 전입니다` : "AI가 만든 캡션이 확인 전입니다",
      where: whereLine(
        "content",
        aiSub || "이미지를 다 넣으신 뒤 [AI로 채우기]를 누르면 대체 텍스트·캡션 초안을 만듭니다"
      )
    },
    {
      flag: "body_image_too_small",
      kind: "warn",
      tab: "content",
      title: formatSmallBodyImageTitle(bodySmallCount || check.body_image_too_small_count || 0),
      where: whereLine(
        "content",
        firstSmall
          ? formatSmallBodyImageWhere(firstSmall.blockIndex)
          : formatSmallBodyImageWhere(1)
      ),
      blockId: firstSmall?.blockId
    },
    {
      flag: "empty_blocks",
      kind: "warn",
      tab: "content",
      title: "이미지가 없는 본문 블록이 있습니다",
      where: whereLine(
        "content",
        check.empty_block_count && check.empty_block_count > 0
          ? `이미지가 없는 블록이 ${check.empty_block_count}개 있습니다. 화면에 안 나옵니다`
          : "이미지가 없는 블록이 있습니다. 화면에 안 나옵니다"
      )
    },
    {
      flag: "no_small_loop",
      kind: "warn",
      tab: "basic",
      title: "배경 루프 영상이 없습니다",
      where: whereLine(
        "basic",
        "T-S · 작은 화면용을 올리지 않으면 작은 카드는 영상 없이 대표 이미지만 보입니다"
      )
    },
    {
      flag: "faq_on_but_empty",
      kind: "warn",
      tab: "faq",
      title: "FAQ가 비어 있습니다",
      where: whereLine("faq", "필수는 아니지만 AI 인용 가능성이 크게 떨어집니다")
    },
    {
      flag: "too_many_anchors",
      kind: "warn",
      tab: "content",
      title: "목차 앵커가 너무 많습니다",
      where: whereLine("content", "블록은 8개까지. 9개째부터는 앵커 메뉴가 화면에서 넘칩니다")
    },
    {
      flag: "missing_location_en",
      kind: "warn",
      tab: "basic",
      title: "위치가 비어 있습니다",
      where: whereLine("basic", "도시, 국가 순으로 영문으로 적습니다. 비어 있어도 공개할 수 있습니다"),
      focusId: "work-field-location"
    },
    {
      flag: "no_tags",
      kind: "warn",
      tab: "basic",
      title: "태그가 없습니다",
      where: whereLine("basic", "목록 필터에서 찾을 수 없습니다")
    },
    {
      flag: "no_related",
      kind: "warn",
      tab: "related",
      title: "관련 워크가 연결되지 않았습니다",
      where: whereLine("related", "상세 하단에서 갈 곳이 없습니다")
    },
    {
      flag: "no_internal_folder",
      kind: "warn",
      tab: "basic",
      title: "내부 폴더가 없습니다",
      where: whereLine("basic", "나중에 루나가 이 워크와 내부 자료를 같은 프로젝트로 인식합니다")
    },
    {
      flag: "duplicate_captions",
      kind: "warn",
      tab: "content",
      title: `캡션이 중복됩니다 (${check.duplicate_caption_count ?? 0}건)`,
      where: whereLine("content", "같은 문장이 반복되면 AI 가 인용하지 않습니다")
    },
    {
      flag: "duplicate_alts",
      kind: "warn",
      tab: "content",
      title: `대체 텍스트가 중복됩니다 (${check.duplicate_alt_count ?? 0}건)`,
      where: whereLine("content", "같은 문장이 반복되면 AI 가 인용하지 않습니다")
    }
  ];

  return all.filter((item) => {
    if (item.flag === "missing_summary") {
      return !summaryKo.trim();
    }
    if (item.flag === "missing_key_alt") {
      return isMissingAlt(keyAltKo);
    }
    if (item.flag === "missing_image_alt") {
      return missingBodyAlts.count > 0 || Boolean(check.missing_image_alt);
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
    if (item.flag === "no_card_image") return !hasCard;
    if (item.flag === "key_image_too_small") return keyTooSmall;
    if (item.flag === "body_image_too_small") return bodySmallCount > 0;
    if (item.flag === "missing_summary_en") return false;
    if (item.flag === "missing_location_en") return !locationEn.trim();
    return Boolean(check[item.flag as keyof CheckWorks]);
  });
}

export function WorkPublishCheckList({
  items,
  onGo,
  overlay = false
}: {
  items: WorkCheckItem[];
  onGo: (item: WorkCheckItem) => void;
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
