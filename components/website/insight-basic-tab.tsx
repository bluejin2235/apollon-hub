"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ImageUploader } from "@/components/website/image-uploader";
import {
  AltReviewNotice,
  AltSuggestStatusLine,
  confirmOverwriteAlt
} from "@/components/website/alt-suggest-ui";
import {
  altReviewState,
  confirmAltReview,
  markAltReviewOnReplace,
  moveAltReviewSrc
} from "@/lib/website/alt-review";
import { useKeyAltReview } from "@/lib/website/alt-review-store";
import { CardLengthCount, CardLengthWarn } from "@/components/website/insight-card-length";
import {
  requestAltSuggest,
  resolveImageUrlForAlt,
  shouldAutoFillAlt,
  type AltSuggestStatus
} from "@/lib/website/alt-suggest-client";
import { hasExistingAlt, isSameAltTarget, mergeAiAlt } from "@/lib/website/alt-suggest-apply";
import {
  InsightCropModal,
  ratioFromSize,
  ratioMeta,
  type InsightCropRatio
} from "@/components/website/insight-crop-modal";
import { useFullSave } from "@/components/website/full-save-registry";
import { PartialSaveBtn, type PartialSaveState } from "@/components/website/partial-save-btn";
import { useAutoPartialSave } from "@/components/website/use-auto-partial-save";
import { TagPicker } from "@/components/website/tag-picker";
import { showToast } from "@/components/website/toast";
import { locField } from "@/components/website/work-editor-ui";
import { setInsightTags, updateInsight, generateInsightSlug } from "@/lib/website/api";
import { apiFailMessage } from "@/lib/website/api-fail-message";
import {
  KEY_POINTS_MAX,
  keyPointLines,
  keyPointsPatch,
  type InsightBasicDraft,
  type InsightDetail,
  type KeyImageRatio
} from "@/lib/website/insight-detail";
import type { WebsiteCategory } from "@/lib/website/types";
import { workFolderPrefix } from "@/lib/website/upload-path";
import { mediaUrl } from "@/lib/website/work-detail";
import "./ui/work-admin.css";

type Props = {
  draft: InsightBasicDraft;
  onChange: (patch: Partial<InsightBasicDraft>) => void;
  insight: InsightDetail;
  categories: WebsiteCategory[];
  siteUrl: string;
  onReload: () => Promise<void>;
};

type HelpBody = {
  title: string;
  use: string;
  rule: string;
  note: React.ReactNode;
  empty: string;
};

const HELP = {
  cat: {
    title: "분류",
    use: "목록 필터와 상세 상단에 나옵니다",
    rule: "목록 필터와 상세 상단에 나옵니다",
    note: "분류에 따라 달라지는 칸은 뉴스 하나뿐입니다.",
    empty: "공개할 수 없습니다"
  },
  title: {
    title: "제목",
    use: "목록 카드 · 상세 맨 위 · 브라우저 탭 · 검색 결과 제목 · 링크 공유 제목",
    rule: "목록 카드 · 상세 맨 위 · 브라우저 탭 · 검색 결과 제목 · 링크 공유 제목",
    note: "검색 결과에는 앞부분만 표시됩니다",
    empty: "공개할 수 없습니다"
  },
  sub: {
    title: "부제",
    use: "제목 아래. 줄바꿈이 그대로 나옵니다",
    rule: "줄바꿈이 그대로 나옵니다",
    note: "제목 아래. 줄바꿈이 그대로 나옵니다",
    empty: "그 칸은 라벨만 남고 값이 빈칸으로 나옵니다"
  },
  pub: {
    title: "공개일",
    use: "목록 정렬 기준",
    rule: "목록 정렬 기준",
    note: "목록 정렬 기준",
    empty: "공개할 수 없습니다"
  },
  tag: {
    title: "태그",
    use: "워크 목록 위 필터. 상세 페이지에는 나오지 않습니다",
    rule: "3~6개. 너무 많으면 필터가 지저분해집니다",
    note: "없는 태그를 치면 새로 만들 수 있습니다. 이미 있는 것을 쓰는 편이 낫습니다",
    empty: "필터에서 이 워크를 찾을 수 없습니다"
  },
  news: {
    title: "출처",
    use: "상세 상단 날짜 옆에 「출처 ZDNET」처럼 나옵니다. 원문 주소가 있으면 링크가 걸리고, 없으면 글로만 나옵니다",
    rule: "선택. 비워도 공개됩니다",
    note: "출처 이름 · 원문 주소(없어도 됨) · 보도일. 출처 이름은 길어도 됩니다. 예: 에스원 리서치팀, 「2026년 3분기 오피스시장 동향 보고서」 기획주제 「미디어 아키텍처와 부동산 공간의 진화」. 모든 분류에서 같습니다",
    empty: "상세 상단에 출처 줄이 나오지 않습니다"
  },
  key: {
    title: "대표 이미지",
    use: "목록 카드와 상세 맨 위에 쓰입니다. 인사이트는 배경 영상이 없습니다.",
    rule: "올릴 때 — 비율·크기 제한 없음. 자른 긴 변 800 이상. 저장 — 고른 비율로 잘라 한 장만",
    note: (
      <>
        목록은 비율이 다른 카드가 섞여 리듬을 만듭니다.
        <br />
        긴 글·인터뷰는 세로(3:4), 사진 한 장이면 정사각(1:1),
        <br />
        가볍게 지나가는 뉴스는 가로(16:9)가 어울립니다.
      </>
    ),
    empty: "공개할 수 없습니다"
  },
  slug: {
    title: "주소",
    use: "이 워크의 웹 주소. 검색엔진이 이 글자를 읽습니다",
    rule: "영문 소문자와 하이픈만. 제목의 뜻이 담기게 씁니다",
    note: "공개한 뒤에 바꾸면 그동안 쌓인 검색 순위가 사라지고, 외부에 걸린 링크가 끊깁니다",
    empty: "공개할 수 없습니다"
  },
  sum: {
    title: "한 줄 요약",
    use: "구글 검색 결과에서 제목 아래 나오는 설명문. 링크를 공유할 때도 이 글이 보입니다. 목록 카드에 마우스를 올리면 이 글이 나옵니다",
    rule: "무엇을 어떻게 바꿨는지 한 문장으로. 검색하는 사람이 이 글을 보고 누를지 정합니다",
    note: "검색 결과에는 앞부분만 표시됩니다",
    empty: "공개할 수 없습니다. 검색 결과에 설명이 없으면 클릭률이 떨어집니다"
  },
  alt: {
    title: "대체 텍스트",
    use: "이미지가 안 뜰 때 그 자리에 나오는 글. 화면 읽기 프로그램이 읽어주고, 검색엔진과 AI 도 이 글로 이미지를 이해합니다",
    rule: "보이는 것을 그대로 씁니다",
    note: "「이미지」 「사진」 같은 말은 넣지 마세요. 무엇이 찍혀 있는지만 적습니다",
    empty: "공개할 수 없습니다"
  }
} satisfies Record<string, HelpBody>;

function filled(value: string | null | undefined) {
  return Boolean(value?.trim());
}

function isPlaceholderKey(src: string) {
  return !src.trim() || /placeholder-wide/i.test(src);
}

function isPlaceholderSlug(slug: string) {
  return !slug.trim() || /^insight-\d+$/i.test(slug.trim());
}

function isDefaultTitle(title: { ko: string; en: string }) {
  const ko = title.ko.trim();
  const en = title.en.trim();
  if (!ko && !en) return true;
  return (ko === "새 글" || !ko) && (en === "New" || !en);
}

/**
 * 대표 이미지 접이만 수동.
 * 자동저장 제외: 비율·자르기 모달 「확인」 전에 원본이 확정되면 안 됨.
 */
function useMediaManualPartialSave(onReload: () => Promise<void>) {
  const { savedTick } = useFullSave();
  const [state, setState] = useState<PartialSaveState>("idle");

  useEffect(() => {
    if (savedTick === 0) return;
    setState((cur) => (cur === "saving" ? cur : "saved"));
    const t = window.setTimeout(
      () => setState((cur) => (cur === "saved" ? "idle" : cur)),
      2000
    );
    return () => window.clearTimeout(t);
  }, [savedTick]);

  const markDirty = useCallback(() => {
    setState((cur) => (cur === "saving" ? cur : "dirty"));
  }, []);

  const save = useCallback(
    async (build: () => Promise<boolean> | boolean) => {
      setState("saving");
      const ok = await build();
      if (!ok) {
        setState("dirty");
        return false;
      }
      setState("saved");
      window.setTimeout(() => setState((cur) => (cur === "saved" ? "idle" : cur)), 2000);
      await onReload();
      return true;
    },
    [onReload]
  );

  return { state, markDirty, save };
}

function HelpPanel({
  open,
  body,
  onClose
}: {
  open: boolean;
  body: HelpBody;
  onClose: () => void;
}) {
  return (
    <div className={open ? "qp on" : "qp"}>
      <div className="qph">
        <b>{body.title}</b>
        <button type="button" className="xb" onClick={onClose}>
          ×
        </button>
      </div>
      <dl>
        <dt>쓰임</dt>
        <dd>{body.use}</dd>
        <dt>기준</dt>
        <dd>{body.rule}</dd>
        <dt>주의</dt>
        <dd>{body.note}</dd>
        <dt>비면</dt>
        <dd>{body.empty}</dd>
      </dl>
    </div>
  );
}

export function InsightBasicTab({ draft, onChange, insight, categories, siteUrl, onReload }: Props) {
  const uploadRoot = workFolderPrefix(draft.slug || insight.slug, insight.id);
  const keyFilled = !isPlaceholderKey(draft.key_image);
  const tags = [...(insight.insight_tags ?? [])].sort((a, b) => a.sort - b.sort);
  const [openHelp, setOpenHelp] = useState<keyof typeof HELP | null>(null);
  const [cropOpen, setCropOpen] = useState(false);
  const [keyAltAi, setKeyAltAi] = useState<AltSuggestStatus>("idle");
  const [slugBusy, setSlugBusy] = useState(false);
  const [slugError, setSlugError] = useState<string | null>(null);
  const draftRef = useRef(draft);
  draftRef.current = draft;
  const contentIdRef = useRef(insight.id);
  contentIdRef.current = insight.id;
  const keyAltSeqRef = useRef(0);
  const [keyAltReview, setKeyAltReview] = useKeyAltReview("insight", insight.id);
  const keyAltReviewState = altReviewState(keyAltReview, draft.key_image, draft.key_image_alt);
  useEffect(() => {
    // 화면을 떠나면 진행 중인 대표 이미지 설명 요청 결과는 버린다
    return () => {
      keyAltSeqRef.current += 1;
    };
  }, []);
  const lastLunaSlugRef = useRef<string | null>(null);
  const slugTimerRef = useRef<number | null>(null);
  const slugSeqRef = useRef(0);
  const canAutoSlug = insight.status !== "published";
  const mediaPartial = useMediaManualPartialSave(onReload);

  const buildKeyAltContext = useCallback(() => {
    const d = draftRef.current;
    const cat = categories.find((c) => c.id === d.category_id)?.label;
    return {
      kind: "insight" as const,
      titleKo: d.title.ko,
      titleEn: d.title.en,
      category: cat?.en?.trim() || cat?.ko?.trim() || null,
      locationCity: null,
      locationCountry: null,
      fileName: null as string | null
    };
  }, [categories]);

  const persistScreen = useCallback(async () => {
    const d = draftRef.current;
    const res = await updateInsight(insight.id, {
      category_id: d.category_id,
      title: d.title,
      subtitle: d.subtitle,
      search_title: d.search_title,
      press_outlet: d.press_outlet.trim() || null,
      press_outlet_en: d.press_outlet_en.trim() || null,
      press_href: d.press_href.trim() || null,
      press_date: d.press_date.trim() || null,
      ...(d.key_points_supported ? { key_points: keyPointsPatch(d.key_points) } : {})
    });
    if (!res.ok) {
      showToast({ tone: "error", message: apiFailMessage(res) });
      return false;
    }
    await onReload();
    return true;
  }, [insight.id, onReload]);

  const screenAuto = useAutoPartialSave({
    persist: persistScreen,
    flushId: `insight-basic-screen:${insight.id}`
  });

  /** 공개일 칸을 사람이 바꿨을 때만 보낸다 */
  const persistPublishedAt = useCallback(async () => {
    const d = draftRef.current;
    const baseline = (insight.published_at ?? "").slice(0, 10);
    const next = (d.published_at || "").slice(0, 10);
    if (next === baseline) return true;
    const res = await updateInsight(insight.id, {
      published_at: next || null,
      publishedAtManual: true
    });
    if (!res.ok) {
      showToast({ tone: "error", message: apiFailMessage(res) });
      return false;
    }
    await onReload();
    return true;
  }, [insight.id, insight.published_at, onReload]);

  const publishedAtAuto = useAutoPartialSave({
    persist: persistPublishedAt,
    flushId: `insight-basic-published-at:${insight.id}`
  });

  /** 슬러그 칸은 schedule 안 함. 요약·alt 자동/부분 저장 시 현재 슬러그 동봉. */
  const persistSearch = useCallback(async () => {
    const d = draftRef.current;
    const res = await updateInsight(insight.id, {
      slug: d.slug,
      summary: d.summary,
      key_image_alt: d.key_image_alt
    });
    if (!res.ok) {
      showToast({
        tone: "error",
        message: apiFailMessage(res, {
          summaryKo: d.summary.ko,
          keyAltKo: d.key_image_alt.ko
        })
      });
      return false;
    }
    await onReload();
    return true;
  }, [insight.id, onReload]);

  const searchAuto = useAutoPartialSave({
    persist: persistSearch,
    flushId: `insight-basic-search:${insight.id}`
  });

  const chosenRatio: InsightCropRatio =
    draft.key_image_ratio ||
    ratioFromSize(draft.key_image_width, draft.key_image_height) ||
    "3:4";
  const ratio = ratioMeta(chosenRatio);
  const keyUrl = mediaUrl(siteUrl, keyFilled ? draft.key_image : null);

  const screenDone = [
    filled(draft.category_id),
    filled(draft.title.ko),
    filled(draft.subtitle.ko),
    filled(draft.published_at),
    tags.length > 0
  ].filter(Boolean).length;
  const mediaDone = [keyFilled].filter(Boolean).length;
  const searchDone = [
    filled(draft.slug),
    filled(draft.summary.ko),
    filled(draft.key_image_alt.ko)
  ].filter(Boolean).length;

  function toggleHelp(id: keyof typeof HELP) {
    setOpenHelp((cur) => (cur === id ? null : id));
  }

  function writeDraft(next: Partial<InsightBasicDraft>) {
    draftRef.current = { ...draftRef.current, ...next };
    onChange(next);
  }

  function patchScreen(next: Partial<InsightBasicDraft>) {
    writeDraft(next);
    screenAuto.schedule();
  }

  function patchMedia(next: Partial<InsightBasicDraft>) {
    mediaPartial.markDirty();
    writeDraft(next);
  }

  function patchSearch(next: Partial<InsightBasicDraft>) {
    writeDraft(next);
    if ("slug" in next && !("summary" in next) && !("key_image_alt" in next)) {
      searchAuto.markDirty();
      return;
    }
    if ("summary" in next || "key_image_alt" in next) {
      searchAuto.schedule();
    } else {
      searchAuto.markDirty();
    }
  }

  const fillKeyAltFromAi = useCallback(
    async (imageSrc: string, fileName: string | null, force: boolean) => {
      const url = resolveImageUrlForAlt(siteUrl, imageSrc);
      if (!url) {
        setKeyAltAi("failed");
        return;
      }
      const before = { ...draftRef.current.key_image_alt };
      if (!force && !shouldAutoFillAlt(before.ko)) return;
      if (force && !confirmOverwriteAlt(hasExistingAlt(before))) return;
      // 새 요청이 시작되면 이전 요청 결과는 버린다
      const started = { contentId: contentIdRef.current, src: imageSrc, seq: ++keyAltSeqRef.current };
      setKeyAltAi("loading");
      const result = await requestAltSuggest({
        imageUrl: url,
        context: { ...buildKeyAltContext(), fileName }
      });
      const current = {
        contentId: contentIdRef.current,
        src: draftRef.current.key_image,
        seq: keyAltSeqRef.current
      };
      if (!isSameAltTarget(started, current)) {
        // 그사이 이미지가 바뀌었거나 지워졌거나 새 요청이 나감 — 이 결과는 버림
        if (started.seq === current.seq) setKeyAltAi("idle");
        return;
      }
      if (!result) {
        setKeyAltAi("failed");
        return;
      }
      const next = mergeAiAlt({ before, now: draftRef.current.key_image_alt, result, force });
      if (!next) {
        setKeyAltAi("kept");
        return;
      }
      writeDraft({ key_image_alt: next });
      searchAuto.schedule();
      setKeyAltAi("filled");
    },
    [siteUrl, buildKeyAltContext, searchAuto]
  );

  async function fillSlugFromTitle(title: { ko: string; en: string }, opts?: { force?: boolean }) {
    if (!canAutoSlug) return;
    if (!opts?.force && isDefaultTitle(title)) return;
    if (!title.ko.trim() && !title.en.trim()) return;
    const current = draftRef.current.slug;
    if (!opts?.force) {
      const userLocked =
        !isPlaceholderSlug(current) &&
        (lastLunaSlugRef.current == null || current !== lastLunaSlugRef.current);
      if (userLocked) return;
    }
    const seq = ++slugSeqRef.current;
    setSlugBusy(true);
    setSlugError(null);
    const res = await generateInsightSlug(title);
    if (seq !== slugSeqRef.current) return;
    setSlugBusy(false);
    if (!res.ok) {
      setSlugError(res.reason);
      showToast({ tone: "error", message: res.reason });
      if (!draftRef.current.slug.trim()) {
        patchSearch({ slug: `insight-${Date.now()}` });
      }
      return;
    }
    lastLunaSlugRef.current = res.slug;
    patchSearch({ slug: res.slug });
  }

  function scheduleSlugFromTitle(title: { ko: string; en: string }) {
    if (!canAutoSlug) return;
    if (slugTimerRef.current) window.clearTimeout(slugTimerRef.current);
    slugTimerRef.current = window.setTimeout(() => {
      void fillSlugFromTitle(title);
    }, 700);
  }

  useEffect(() => {
    return () => {
      if (slugTimerRef.current) window.clearTimeout(slugTimerRef.current);
    };
  }, []);

  async function saveMedia() {
    return mediaPartial.save(async () => {
      const d = draftRef.current;
      const res = await updateInsight(insight.id, {
        key_image: d.key_image || null,
        key_image_width: d.key_image ? d.key_image_width : null,
        key_image_height: d.key_image ? d.key_image_height : null,
        key_image_ratio: d.key_image ? d.key_image_ratio || null : null
      });
      if (!res.ok) {
        showToast({
          tone: "error",
          message: apiFailMessage(res, {
            summaryKo: d.summary.ko,
            keyAltKo: d.key_image_alt.ko
          })
        });
        return false;
      }
      return true;
    });
  }

  return (
    <div className="wa">
      <section className="grp">
        <div className="grph">
          <h3>화면에 나오는 것</h3>
          <div className="grpr">
            <span className={screenDone >= 5 ? "cnt" : "cnt warn"}>{screenDone} / 5</span>
            <PartialSaveBtn state={screenAuto.buttonState} onClick={() => void screenAuto.flush()} />
          </div>
        </div>

        <div className="box">
          <div className="f">
            <div className="fl">
              <span className="nm">분류</span>
              <span className="rq">*</span>
              <button type="button" className="q" onClick={() => toggleHelp("cat")}>
                ?
              </button>
            </div>
            <div className="chips">
              {categories.map((item) => {
                const on = draft.category_id === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    className={on ? "btn sm acc" : "btn sm"}
                    onClick={() => patchScreen({ category_id: item.id })}
                  >
                    {item.label?.ko || item.label?.en || item.id}
                  </button>
                );
              })}
            </div>
            <p className="hint-line">목록 필터와 상세 상단에 나옵니다</p>
            <HelpPanel open={openHelp === "cat"} body={HELP.cat} onClose={() => setOpenHelp(null)} />
          </div>

          <div className="f">
            <div className="fl">
              <span className="nm">제목</span>
              <span className="rq">*</span>
              <button type="button" className="q" onClick={() => toggleHelp("title")}>
                ?
              </button>
              <CardLengthCount field="title" value={draft.title} />
            </div>
            <div className="seclang">
              <span className="tag">국문</span>
              <input
                className="i"
                value={draft.title.ko}
                onChange={(e) => {
                  const title = locField(draft.title, "ko", e.target.value);
                  patchScreen({ title });
                  scheduleSlugFromTitle(title);
                }}
                onBlur={() => void screenAuto.flush()}
              />
            </div>
            <div className="seclang">
              <span className="tag">영문</span>
              <input
                className="i"
                value={draft.title.en}
                placeholder="영문 제목"
                onChange={(e) => {
                  const title = locField(draft.title, "en", e.target.value);
                  patchScreen({ title });
                  scheduleSlugFromTitle(title);
                }}
                onBlur={() => void screenAuto.flush()}
              />
            </div>
            <CardLengthWarn field="title" value={draft.title} />
            <p className="hint-line">검색 결과에는 앞부분만 표시됩니다</p>
            <HelpPanel
              open={openHelp === "title"}
              body={HELP.title}
              onClose={() => setOpenHelp(null)}
            />
          </div>

          <div className="f">
            <div className="fl">
              <span className="nm">검색 제목</span>
              <span className="cc">
                국문 {draft.search_title.ko.length} · 영문 {draft.search_title.en.length}
              </span>
            </div>
            <div className="seclang">
              <span className="tag">국문</span>
              <input
                className="i"
                maxLength={120}
                value={draft.search_title.ko}
                onChange={(e) =>
                  patchScreen({ search_title: locField(draft.search_title, "ko", e.target.value) })
                }
                onBlur={() => void screenAuto.flush()}
              />
            </div>
            <div className="seclang">
              <span className="tag">영문</span>
              <input
                className="i"
                lang="en"
                maxLength={120}
                value={draft.search_title.en}
                onChange={(e) =>
                  patchScreen({ search_title: locField(draft.search_title, "en", e.target.value) })
                }
                onBlur={() => void screenAuto.flush()}
              />
            </div>
            <p className="hint-line">
              브라우저 탭과 검색 결과·공유 제목에만 나옵니다. 화면의 큰 제목은 바뀌지 않습니다. 비우면 위 제목이 쓰입니다.
            </p>
          </div>

          <div className="f">
            <div className="fl">
              <span className="nm">부제</span>
              <button type="button" className="q" onClick={() => toggleHelp("sub")}>
                ?
              </button>
              <span className="cc">
                국문 {draft.subtitle.ko.length} · 영문 {draft.subtitle.en.length}
              </span>
            </div>
            <div className="seclang">
              <span className="tag">국문</span>
              <textarea
                className="i"
                rows={2}
                value={draft.subtitle.ko}
                onChange={(e) =>
                  patchScreen({ subtitle: locField(draft.subtitle, "ko", e.target.value) })
                }
                onBlur={() => void screenAuto.flush()}
              />
            </div>
            <div className="seclang">
              <span className="tag">영문</span>
              <textarea
                className="i"
                rows={2}
                placeholder="영문 부제"
                value={draft.subtitle.en}
                onChange={(e) =>
                  patchScreen({ subtitle: locField(draft.subtitle, "en", e.target.value) })
                }
                onBlur={() => void screenAuto.flush()}
              />
            </div>
            <p className="hint-line">제목 아래. 줄바꿈이 그대로 나옵니다</p>
            <HelpPanel open={openHelp === "sub"} body={HELP.sub} onClose={() => setOpenHelp(null)} />
          </div>

          <div className="f">
            <div className="row-pub">
              <div>
                <div className="fl">
                  <span className="nm">공개일</span>
                  <span className="rq">*</span>
                  <button type="button" className="q" onClick={() => toggleHelp("pub")}>
                    ?
                  </button>
                </div>
                <input
                  className="i"
                  type="date"
                  value={draft.published_at}
                  onChange={(e) => {
                    writeDraft({ published_at: e.target.value });
                    publishedAtAuto.schedule();
                  }}
                  onBlur={() => void publishedAtAuto.flush()}
                />
                <p className="hint-line">목록 정렬 기준</p>
              </div>
              <div>
                <div className="fl">
                  <span className="nm">태그</span>
                  <button type="button" className="q" onClick={() => toggleHelp("tag")}>
                    ?
                  </button>
                </div>
                <TagPicker
                  workId={insight.id}
                  selectedIds={tags.map((t) => t.tag_id)}
                  onReload={onReload}
                  saveTags={setInsightTags}
                />
                <HelpPanel
                  open={openHelp === "tag"}
                  body={HELP.tag}
                  onClose={() => setOpenHelp(null)}
                />
              </div>
            </div>
            <HelpPanel open={openHelp === "pub"} body={HELP.pub} onClose={() => setOpenHelp(null)} />
          </div>

          <div className="catbox" data-insight-news-fields>
              <div className="h">출처</div>
              <div className="row-news">
                <div>
                  <input
                    className="i"
                    value={draft.press_outlet}
                    onChange={(e) => patchScreen({ press_outlet: e.target.value })}
                    onBlur={() => void screenAuto.flush()}
                  />
                  <p className="hint-line">출처 이름 (매체 이름·자료 이름, 길어도 됩니다)</p>
                </div>
                <div>
                  <input
                    className="i"
                    value={draft.press_href}
                    onChange={(e) => patchScreen({ press_href: e.target.value })}
                    onBlur={() => void screenAuto.flush()}
                  />
                  <p className="hint-line">원문 주소 (없으면 링크 없이 글로만 나옵니다)</p>
                </div>
                <div>
                  <input
                    className="i"
                    value={draft.press_date}
                    onChange={(e) => patchScreen({ press_date: e.target.value })}
                    onBlur={() => void screenAuto.flush()}
                  />
                  <p className="hint-line">보도일</p>
                </div>
              </div>
              <div className="row-news-en">
                <input
                  className="i"
                  lang="en"
                  value={draft.press_outlet_en}
                  onChange={(e) => patchScreen({ press_outlet_en: e.target.value })}
                  onBlur={() => void screenAuto.flush()}
                />
                <p className="hint-line">
                  출처 이름 (영문). 영문 페이지에 나옵니다. 비우면 영문 페이지에도 위 국문 출처가 나옵니다
                </p>
              </div>
              <p className="hint-line">선택입니다. 비우면 상세 상단에 출처 줄이 나오지 않습니다</p>
              <button type="button" className="q" onClick={() => toggleHelp("news")}>
                ?
              </button>
              <HelpPanel
                open={openHelp === "news"}
                body={HELP.news}
                onClose={() => setOpenHelp(null)}
              />
            </div>

          {draft.key_points_supported ? (
            <div className="f" id="insight-field-key-points">
              <div className="fl">
                <span className="nm">이 글의 요점 (3줄)</span>
                <span className="cc">
                  국문 {keyPointLines(draft.key_points.ko).length} · 영문{" "}
                  {keyPointLines(draft.key_points.en).length} / {KEY_POINTS_MAX}
                </span>
              </div>
              <div className="seclang">
                <span className="tag">국문</span>
                <textarea
                  className="i"
                  rows={3}
                  placeholder={"한 줄에 한 요점\n예) 미디어 아키텍처는 미디어를 중심에 두고 공간을 설계하는 일이다."}
                  value={draft.key_points.ko}
                  onChange={(e) =>
                    patchScreen({ key_points: locField(draft.key_points, "ko", e.target.value) })
                  }
                  onBlur={() => void screenAuto.flush()}
                />
              </div>
              <div className="seclang">
                <span className="tag">영문</span>
                <textarea
                  className="i"
                  rows={3}
                  lang="en"
                  placeholder="One key point per line"
                  value={draft.key_points.en}
                  onChange={(e) =>
                    patchScreen({ key_points: locField(draft.key_points, "en", e.target.value) })
                  }
                  onBlur={() => void screenAuto.flush()}
                />
              </div>
              {keyPointLines(draft.key_points.ko).length > KEY_POINTS_MAX ||
              keyPointLines(draft.key_points.en).length > KEY_POINTS_MAX ? (
                <p className="hint-line warn">3줄까지만 저장됩니다. 4번째 줄부터는 지워 주세요</p>
              ) : null}
              <p className="hint-line">
                선택입니다. 상세 페이지 날짜 아래 「이 글의 요점」 상자에 번호를 붙여 나옵니다. 비우면 상자가 나오지 않습니다. 영문을 비우면 영문 페이지에만 나오지 않습니다
              </p>
            </div>
          ) : null}
        </div>
      </section>

      <section className="grp">
        <div className="grph">
          <h3>대표 이미지</h3>
          <div className="grpr">
            <span className={mediaDone >= 1 ? "cnt" : "cnt warn"}>{mediaDone} / 1</span>
            {/* 대표 이미지: 크롭 모달 취소 가능해야 해서 자동저장 제외 */}
            <PartialSaveBtn state={mediaPartial.state} onClick={() => void saveMedia()} />
          </div>
        </div>
        <p className="grpd">목록 카드와 상세 맨 위에 쓰입니다. 인사이트는 배경 영상이 없습니다.</p>

        <div className="box">
          <div className="keyrow">
            <div>
              {keyFilled && keyUrl ? (
                <div className={`keyimg ${ratio.cls}`}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={keyUrl} alt="" />
                  <span className="ratio-tag">{ratio.tag}</span>
                </div>
              ) : null}
              <ImageUploader
                bucket="insights"
                folder={`${uploadRoot}/key`}
                accept="image"
                contentType="insight"
                contentId={insight.id}
                multiple={false}
                kind="insight-key"
                appearance="filecard"
                hideThumb={keyFilled}
                siteUrl={siteUrl}
                value={keyFilled ? draft.key_image : null}
                emptyHint="자른 긴 변이 800 이상이어야 합니다."
                extraActions={
                  keyFilled ? (
                    <button
                      type="button"
                      className="btn sm acc"
                      onClick={() => setCropOpen(true)}
                    >
                      비율·자르기
                    </button>
                  ) : undefined
                }
                onUploaded={(files) => {
                  const first = files[0];
                  if (!first) return;
                  const inferred = ratioFromSize(first.width, first.height);
                  // 사진을 바꿨으면 남은 설명은 지우지 않고 「확인 필요」로 표시
                  const prevKey = draftRef.current.key_image;
                  setKeyAltReview(
                    !isPlaceholderKey(prevKey) && prevKey !== first.src
                      ? markAltReviewOnReplace(draftRef.current.key_image_alt, first.src)
                      : null
                  );
                  patchMedia({
                    key_image: first.src,
                    key_image_width: first.width,
                    key_image_height: first.height,
                    key_image_ratio: (inferred as KeyImageRatio | null) || draft.key_image_ratio || ""
                  });
                  void fillKeyAltFromAi(first.src, first.name, false);
                }}
                onClear={() =>
                  patchMedia({
                    key_image: "",
                    key_image_width: null,
                    key_image_height: null,
                    key_image_ratio: ""
                  })
                }
              />
            </div>
            <div>
              <p className="spec">
                <b>올릴 때</b> — 비율·크기 제한 없음. 자른 긴 변 800 이상
                <br />
                <b>저장</b> — 고른 비율로 잘라 한 장만
                <br />
                {draft.key_image_width && draft.key_image_height ? (
                  <span className="now">
                    지금 {ratio.tag} · {draft.key_image_width} × {draft.key_image_height}
                  </span>
                ) : null}
              </p>
              <p className="hint-line">
                목록은 비율이 다른 카드가 섞여 리듬을 만듭니다.
                <br />
                긴 글·인터뷰는 세로(3:4), 사진 한 장이면 정사각(1:1),
                <br />
                가볍게 지나가는 뉴스는 가로(16:9)가 어울립니다.
              </p>
              <button type="button" className="q" onClick={() => toggleHelp("key")}>
                ?
              </button>
              <HelpPanel
                open={openHelp === "key"}
                body={HELP.key}
                onClose={() => setOpenHelp(null)}
              />
            </div>
          </div>
        </div>
      </section>

      <section className="grp">
        <div className="grph">
          <h3>검색과 AI 가 읽는 것</h3>
          <div className="grpr">
            <span className={searchDone >= 3 ? "cnt" : "cnt warn"}>{searchDone} / 3</span>
            <PartialSaveBtn state={searchAuto.buttonState} onClick={() => void searchAuto.flush()} />
          </div>
        </div>
        <p className="grpd">
          화면에는 안 보이지만 구글과 AI 가 읽어갑니다. 비면 검색에서 잡히지 않습니다.
        </p>

        <div className="box">
          <div className="f">
            <div className="fl">
              <span className="nm">주소</span>
              <span className="rq">*</span>
              <button type="button" className="q" onClick={() => toggleHelp("slug")}>
                ?
              </button>
            </div>
            <div className="slugrow">
              <span className="pre">apollonworks.com/insight/</span>
              {/* 슬러그: 디바운스 자동저장 없음 — 부분 저장으로만 확정 */}
              <input
                className="i"
                value={draft.slug}
                onChange={(e) => patchSearch({ slug: e.target.value })}
              />
              {canAutoSlug ? (
                <button
                  type="button"
                  className="btn sm slug-remake"
                  disabled={slugBusy || isDefaultTitle(draft.title)}
                  onClick={() => void fillSlugFromTitle(draft.title, { force: true })}
                >
                  {slugBusy ? "만드는 중…" : "다시 만들기"}
                </button>
              ) : null}
            </div>
            {slugError ? <p className="hint-line warn">{slugError}</p> : null}
            <p className="hint-line warn">공개한 뒤에는 바꾸지 마세요. 검색 순위가 초기화됩니다</p>
            <HelpPanel
              open={openHelp === "slug"}
              body={HELP.slug}
              onClose={() => setOpenHelp(null)}
            />
          </div>

          <div className="f" id="insight-field-summary">
            <div className="fl">
              <span className="nm">한 줄 요약</span>
              <span className="rq">*</span>
              <button type="button" className="q" onClick={() => toggleHelp("sum")}>
                ?
              </button>
              <CardLengthCount field="summary" value={draft.summary} />
            </div>
            <div className="two">
              <textarea
                className="i"
                rows={2}
                value={draft.summary.ko}
                onChange={(e) =>
                  patchSearch({ summary: { ...draft.summary, ko: e.target.value } })
                }
                onBlur={() => void searchAuto.flush()}
              />
              <textarea
                className="i"
                rows={2}
                value={draft.summary.en}
                onChange={(e) =>
                  patchSearch({ summary: { ...draft.summary, en: e.target.value } })
                }
                onBlur={() => void searchAuto.flush()}
              />
            </div>
            <CardLengthWarn field="summary" value={draft.summary} />
            <p className="hint-line">검색 결과에는 앞부분만 표시됩니다</p>
            <HelpPanel open={openHelp === "sum"} body={HELP.sum} onClose={() => setOpenHelp(null)} />
          </div>

          <div className="f" id="insight-field-key-alt">
            <div className="fl">
              <span className="nm">대체 텍스트</span>
              <span className="rq">*</span>
              <button type="button" className="q" onClick={() => toggleHelp("alt")}>
                ?
              </button>
              <span className="cc">
                국문 {draft.key_image_alt.ko.length} · 영문 {draft.key_image_alt.en.length}
              </span>
            </div>
            <div className="two">
              <input
                className={keyAltReviewState.ko ? "i need-check" : "i"}
                value={draft.key_image_alt.ko}
                onChange={(e) => {
                  if (keyAltAi !== "idle") setKeyAltAi("idle");
                  patchSearch({
                    key_image_alt: { ...draft.key_image_alt, ko: e.target.value }
                  });
                }}
                onBlur={() => void searchAuto.flush()}
              />
              <input
                className={keyAltReviewState.en ? "i need-check" : "i"}
                value={draft.key_image_alt.en}
                onChange={(e) => {
                  if (keyAltAi !== "idle") setKeyAltAi("idle");
                  patchSearch({
                    key_image_alt: { ...draft.key_image_alt, en: e.target.value }
                  });
                }}
                onBlur={() => void searchAuto.flush()}
              />
            </div>
            <AltReviewNotice
              state={keyAltReviewState}
              onKeep={(lang) => setKeyAltReview(confirmAltReview(keyAltReview, lang))}
            />
            <AltSuggestStatusLine
              status={keyAltAi}
              canRewrite={Boolean(draft.key_image?.trim())}
              onRewrite={() => void fillKeyAltFromAi(draft.key_image, null, true)}
            />
            <p className="hint-line">이미지를 못 보는 사람과 AI 가 읽습니다</p>
            <HelpPanel open={openHelp === "alt"} body={HELP.alt} onClose={() => setOpenHelp(null)} />
          </div>
        </div>
      </section>

      <InsightCropModal
        open={cropOpen}
        src={draft.key_image}
        siteUrl={siteUrl}
        folder={`${uploadRoot}/key`}
        ratios={["1:1", "3:4", "16:9"]}
        initialRatio={chosenRatio}
        onClose={() => setCropOpen(false)}
        onSaved={(next) => {
          // 같은 사진을 다시 자른 것 — 확인 필요 상태는 새 주소로 이어 간다
          setKeyAltReview(moveAltReviewSrc(keyAltReview, draft.key_image, next.src));
          patchMedia({
            key_image: next.src,
            key_image_width: next.width,
            key_image_height: next.height,
            key_image_ratio: next.ratio
          });
        }}
      />
    </div>
  );
}
