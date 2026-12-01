"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { getMeta, getWork, publishWork, publishWorkPreview, setWorkCategories, unhideWork, updateWork, generatePublishNote } from "@/lib/website/api";
import { apiFailMessage } from "@/lib/website/api-fail-message";
import { fillBasic, fillBody, fillFaq, fillRelated, PROBLEM_FLAGS } from "@/lib/website/checks";
import { isMissingAlt } from "@/lib/website/placeholder-alt";
import { altReviewState, NO_ALT_REVIEW, type AltReviewState } from "@/lib/website/alt-review";
import { useKeyAltReview } from "@/lib/website/alt-review-store";
import { applyTextDupChecks } from "@/lib/website/text-dup";
import { fallbackChangeNote, firstPublishNote, skipPublishCheck } from "@/lib/website/publish";
import type { WorkSiteVisibility } from "@/lib/website/types";
import { workDisplayTitle } from "@/lib/website/work-title";
import type { CheckWorks, WebsiteCategory } from "@/lib/website/types";
import {
  draftFromWork,
  formatSavedAt,
  creatorWordsBlockPublish,
  creatorWordsOf,
  creatorWordsWarnEn,
  interviewSectionOf,
  parseEditorTab,
  parseWorkDetail,
  worksPatchFromDraft,
  type EditorTab,
  type WorkBasicDraft,
  type WorkDetail
} from "@/lib/website/work-detail";
import {
  WorkPublishCheckList,
  buildWorkCheckItems,
  findMissingWorkImageAlts,
  type WorkCheckItem
} from "@/components/website/publish-check-panel";
import { buildVideoBlockCheckItems, findVideoBlockGaps } from "@/lib/website/video-block-check";
import { PublishModal } from "@/components/website/publish-modal";
import { ConfirmDialog } from "@/components/website/confirm-dialog";
import type { PartialSaveState } from "@/components/website/partial-save-btn";
import { useWebsitePermissions } from "@/components/website/website-permissions";
import { WorkBasicTab } from "@/components/website/work-basic-tab";
import { WorkContentTab } from "@/components/website/work-content-tab";
import { WorkCreditsTab, type CreditsTabHandle } from "@/components/website/work-credits-tab";
import { WorkFaqTab } from "@/components/website/work-faq-tab";
import { WorkHistoryTab } from "@/components/website/work-history-tab";
import { WorkInterviewTab } from "@/components/website/work-interview-tab";
import { WorkRelatedTab } from "@/components/website/work-related-tab";
import { FullSaveProvider, useFullSave } from "@/components/website/full-save-registry";
import { showToast } from "@/components/website/toast";
import { mergeReloadedDraft } from "@/lib/website/reload-draft";
import { isPreviewOpen, openPreview, PREVIEW_POPUP_BLOCKED, refreshPreview } from "@/lib/website/preview-window";

function barBtnClass(opts?: { accent?: boolean; off?: boolean; checkRed?: boolean }) {
  const base =
    "inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border px-3 py-1.5 text-[13px]";
  if (opts?.off) {
    return `${base} cursor-default border-slate-200 bg-white text-slate-500 opacity-40`;
  }
  if (opts?.checkRed) {
    return `${base} border-red-200 bg-white text-red-600 hover:bg-red-50`;
  }
  if (opts?.accent) {
    return `${base} border-indigo-200 bg-white text-indigo-600 hover:bg-indigo-50`;
  }
  return `${base} border-slate-200 bg-white text-slate-600 hover:bg-slate-50`;
}

function visibilityLabel(v: WorkSiteVisibility) {
  if (v === "live") return "공개";
  if (v === "hidden") return "감춤";
  return "초안";
}

function visibilityClass(v: WorkSiteVisibility) {
  if (v === "live") return "bg-emerald-100 text-emerald-700";
  if (v === "hidden") return "bg-amber-100 text-amber-700";
  return "bg-slate-100 text-slate-600";
}

const TABS: { id: EditorTab; label: string }[] = [
  { id: "basic", label: "기본정보" },
  { id: "content", label: "본문" },
  { id: "interview", label: "Creator’s Word" },
  { id: "credits", label: "크레딧" },
  { id: "faq", label: "FAQ" },
  { id: "related", label: "연결" },
  { id: "history", label: "이력" }
];

function dotClass(state: "ok" | "warn" | "empty") {
  if (state === "ok") return "bg-emerald-500";
  if (state === "warn") return "bg-amber-500";
  return "bg-slate-300";
}

function tabDot(tab: EditorTab, check: CheckWorks | null, work: WorkDetail | null): "ok" | "warn" | "empty" {
  if (tab === "basic") {
    if (
      !work?.summary?.ko?.trim() ||
      isMissingAlt(work?.key_image_alt?.ko)
    ) {
      return "warn";
    }
    if (!work.location_en?.trim()) return "warn";
    return fillBasic(check);
  }
  if (tab === "content") {
    if (work && findMissingWorkImageAlts(work).count > 0) return "warn";
    return fillBody(check);
  }
  if (tab === "interview") {
    if (!work || !interviewSectionOf(work)) return "empty";
    if (creatorWordsBlockPublish(work)) return "warn";
    if (creatorWordsWarnEn(work)) return "warn";
    return creatorWordsOf(work).length > 0 ? "ok" : "empty";
  }
  if (tab === "credits") {
    return (work?.work_credits?.length ?? 0) > 0 ? "ok" : "empty";
  }
  if (tab === "faq") return fillFaq(check);
  if (tab === "history") {
    return work?.published_version != null ? "ok" : "empty";
  }
  return fillRelated(check);
}

function problemCount(
  check: CheckWorks | null,
  work?: WorkDetail | null,
  draft?: WorkBasicDraft | null,
  keyAltReview: AltReviewState = NO_ALT_REVIEW
): number {
  if (!check) return PROBLEM_FLAGS.length;
  let n = PROBLEM_FLAGS.filter(
    (flag) =>
      flag !== "no_card_image" &&
      flag !== "missing_summary_en" &&
      flag !== "missing_key_alt" &&
      flag !== "missing_image_alt" &&
      check[flag]
  ).length;
  const hasCard = Boolean(work?.card_image?.trim() || draft?.card_image?.trim());
  if (!hasCard) n += 1;
  const summaryKo = draft?.summary.ko ?? work?.summary?.ko ?? "";
  const altKo = draft?.key_image_alt.ko ?? work?.key_image_alt?.ko ?? "";
  if (!summaryKo.trim()) n += 1;
  if (isMissingAlt(altKo)) n += 1;
  // 대표 이미지를 바꾼 뒤 국문 설명을 아직 확인하지 않음
  if (keyAltReview.ko) n += 1;
  if (work && (findMissingWorkImageAlts(work).count > 0 || check.missing_image_alt)) n += 1;
  if (work) n += findVideoBlockGaps(work).length;
  return n;
}

function failCtx(draft: WorkBasicDraft | null | undefined) {
  return {
    summaryKo: draft?.summary.ko,
    keyAltKo: draft?.key_image_alt.ko
  };
}

function mergeCheck(check: CheckWorks | null, details: unknown): CheckWorks | null {
  if (!check || !details || typeof details !== "object") return check;
  const next = { ...check };
  for (const [key, value] of Object.entries(details as Record<string, unknown>)) {
    if (value === true && key in next) {
      (next as Record<string, unknown>)[key] = true;
    }
  }
  return next;
}

function creatorWordCheckItems(work: WorkDetail): WorkCheckItem[] {
  if (!interviewSectionOf(work)) return [];
  const words = creatorWordsOf(work);
  const items: WorkCheckItem[] = [];
  if (words.length === 0) {
    items.push({
      flag: "creator_words_empty",
      kind: "problem",
      tab: "interview",
      title: "표시가 켜져 있는데 한 줄 평이 없습니다",
      where: "Creator’s Word · 한 줄 평을 추가하거나 표시를 끄세요"
    });
  }
  if (words.some((word) => !word.quote.ko.trim() || !word.name.ko.trim())) {
    items.push({
      flag: "creator_words_missing_ko",
      kind: "problem",
      tab: "interview",
      title: "이름 또는 국문 한 줄 평이 비어 있습니다",
      where: "Creator’s Word · 이름과 국문 한 줄 평은 필수입니다"
    });
  }
  if (creatorWordsWarnEn(work)) {
    items.push({
      flag: "creator_words_missing_en",
      kind: "warn",
      tab: "interview",
      title: "영문이 비어 있는 칸이 있습니다",
      where: "Creator’s Word · 영문은 비어 있어도 공개할 수 있습니다"
    });
  }
  return items;
}

export function WorkEditor({ workId, siteUrl }: { workId: string; siteUrl: string }) {
  return (
    <FullSaveProvider>
      <WorkEditorInner workId={workId} siteUrl={siteUrl} />
    </FullSaveProvider>
  );
}

function WorkEditorInner({ workId, siteUrl }: { workId: string; siteUrl: string }) {
  const router = useRouter();
  const { runFlushes, markSaved } = useFullSave();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const tab = parseEditorTab(searchParams.get("tab"));
  const { canManageWorks } = useWebsitePermissions();

  const [work, setWork] = useState<WorkDetail | null>(null);
  const [draft, setDraft] = useState<WorkBasicDraft | null>(null);
  /** 마지막으로 서버에서 받은 값. 다시 불러올 때 아직 저장 안 된 칸을 가린다 */
  const baseDraftRef = useRef<WorkBasicDraft | null>(null);
  const editSeqRef = useRef(0);
  const editedSinceRef = useRef(new Map<string, number>());
  const [keyAltReviewRecord] = useKeyAltReview("work", workId);
  const [categories, setCategories] = useState<WebsiteCategory[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [fullSaveState, setFullSaveState] = useState<PartialSaveState>("idle");
  const [publishModalOpen, setPublishModalOpen] = useState(false);
  const [publishPreviewLoading, setPublishPreviewLoading] = useState(false);
  const [publishChangedFields, setPublishChangedFields] = useState<string[]>([]);
  const [publishFirst, setPublishFirst] = useState(true);
  const [publishNote, setPublishNote] = useState("");
  const [publishNoteLoading, setPublishNoteLoading] = useState(false);
  const [hasUnpublishedChanges, setHasUnpublishedChanges] = useState(false);
  const [creditsDirty, setCreditsDirty] = useState(false);
  const [saveBeforePublishOpen, setSaveBeforePublishOpen] = useState(false);
  const creditsSaveRef = useRef<CreditsTabHandle | null>(null);
  const [previewLive, setPreviewLive] = useState(false);
  const [previewBlocked, setPreviewBlocked] = useState(false);
  const [checkOverride, setCheckOverride] = useState<CheckWorks | null>(null);
  const [checkOpen, setCheckOpen] = useState(false);
  const [focusBlockId, setFocusBlockId] = useState<string | null>(null);
  const publishNavTimer = useRef<number | null>(null);

  const load = useCallback(async () => {
    // 이 번호 뒤에 고친 칸은 불러온 값으로 덮지 않는다
    const startSeq = editSeqRef.current;
    try {
      const [workRes, metaRes] = await Promise.all([getWork(workId), getMeta()]);
      if (!workRes.ok) {
        setError(apiFailMessage(workRes, failCtx(null)));
        return;
      }
      const parsed = parseWorkDetail(workRes.data);
      if (!parsed) {
        setError("work_not_found");
        return;
      }
      setWork(parsed);
      const fresh = draftFromWork(parsed);
      const base = baseDraftRef.current;
      baseDraftRef.current = fresh;
      setDraft((prev) => mergeReloadedDraft(prev, fresh, base, editedSinceRef.current, startSeq));
      setCheckOverride(null);
      if (metaRes.ok) setCategories(metaRes.data.workCategories ?? []);
      setError(null);
    } finally {
      setLoading(false);
    }
  }, [workId]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    setPreviewLive(isPreviewOpen());
    const timer = window.setInterval(() => {
      setPreviewLive(isPreviewOpen());
    }, 2000);
    return () => {
      window.clearInterval(timer);
      if (publishNavTimer.current) window.clearTimeout(publishNavTimer.current);
    };
  }, []);

  const cancelPublishNav = useCallback(() => {
    if (publishNavTimer.current) {
      window.clearTimeout(publishNavTimer.current);
      publishNavTimer.current = null;
    }
  }, []);

  const setTab = useCallback(
    (next: EditorTab) => {
      const sp = new URLSearchParams(searchParams.toString());
      sp.set("tab", next);
      router.replace(`${pathname}?${sp.toString()}`, { scroll: false });
    },
    [pathname, router, searchParams]
  );

  function goCheckItem(item: { tab: EditorTab; blockId?: string; focusId?: string }) {
    setCheckOpen(false);
    setTab(item.tab);
    if (item.blockId) {
      setFocusBlockId(null);
      window.setTimeout(() => setFocusBlockId(item.blockId!), 0);
    }
    if (item.focusId) {
      window.setTimeout(() => {
        const el = document.getElementById(item.focusId!);
        el?.scrollIntoView({ behavior: "smooth", block: "center" });
        const focusable = el?.querySelector("textarea, input") as HTMLElement | null;
        focusable?.focus();
      }, 80);
    }
  }

  const keyAltReview = draft
    ? altReviewState(keyAltReviewRecord, draft.key_image, draft.key_image_alt)
    : NO_ALT_REVIEW;
  const rawCheck = checkOverride ?? work?.check ?? null;
  const check = work && rawCheck ? applyTextDupChecks(work, rawCheck) : rawCheck;
  const canPublish =
    problemCount(check, work, draft, keyAltReview) === 0 && !(work && creatorWordsBlockPublish(work));
  const skipCheck = skipPublishCheck();
  const allowPublish = canPublish || skipCheck;
  const visibility = work?.site_visibility ?? "draft";
  const hasCardImage = Boolean(work?.card_image?.trim() || draft?.card_image?.trim());
  const checkItems =
    work && check
      ? [
          ...buildWorkCheckItems(work, check, {
            hasCardImage,
            summaryKo: draft?.summary.ko,
            keyAltKo: draft?.key_image_alt.ko,
            keyAltEn: draft?.key_image_alt.en,
            keyAltReview,
            locationEn: draft?.location_en ?? work.location_en
          }),
          ...buildVideoBlockCheckItems(work),
          ...creatorWordCheckItems(work)
        ]
      : [];
  const problemItems = checkItems.filter((item) => item.kind === "problem");
  const warnItems = checkItems.filter((item) => item.kind === "warn");
  const checkTone: "red" | "yellow" | "green" =
    problemItems.length > 0 ? "red" : warnItems.length > 0 ? "yellow" : "green";
  const saveDirty = fullSaveState === "dirty";
  const publishAccent = checkTone === "green";
  const hasLocalUnsaved = saveDirty || creditsDirty;

  const refreshPublishPreview = useCallback(async () => {
    const preview = await publishWorkPreview(workId);
    if (!preview.ok) return;
    setPublishChangedFields(preview.data.changedFields ?? []);
    setPublishFirst(Boolean(preview.data.firstPublish));
    setHasUnpublishedChanges((preview.data.changedFields ?? []).length > 0);
  }, [workId]);

  useEffect(() => {
    if (!work || work.site_visibility === "draft") {
      setHasUnpublishedChanges(false);
      return;
    }
    void refreshPublishPreview();
  }, [work, refreshPublishPreview]);

  async function loadPublishNote(fields: string[], first: boolean) {
    if (first) {
      setPublishNote(firstPublishNote());
      return;
    }
    setPublishNoteLoading(true);
    try {
      const result = await generatePublishNote(fields);
      setPublishNote(result.note || fallbackChangeNote(fields));
    } finally {
      setPublishNoteLoading(false);
    }
  }

  async function saveLocalUnsaved(): Promise<boolean> {
    if (creditsDirty) {
      const ok = await creditsSaveRef.current?.save();
      if (!ok) {
        setTab("credits");
        setError("크레딧을 먼저 저장해 주세요");
        return false;
      }
    }
    if (fullSaveState === "dirty") {
      if (!(await saveAll({ silent: true }))) return false;
    }
    return true;
  }

  async function proceedOpenPublishModal() {
    if (!draft) return;
    setPublishModalOpen(true);
    setPublishPreviewLoading(true);
    setError(null);
    try {
      if (!(await saveAll({ silent: true }))) {
        setPublishModalOpen(false);
        return;
      }
      const preview = await publishWorkPreview(workId);
      if (!preview.ok) {
        if (preview.status === 409 && preview.error === "publish_blocked") {
          setCheckOverride(mergeCheck(work?.check ?? null, preview.details));
          setError(apiFailMessage(preview, failCtx(draft)));
          setCheckOpen(true);
        } else {
          setError(apiFailMessage(preview, failCtx(draft)));
          setCheckOpen(true);
        }
        setPublishModalOpen(false);
        return;
      }
      const fields = preview.data.changedFields ?? [];
      const first = Boolean(preview.data.firstPublish);
      setPublishChangedFields(fields);
      setPublishFirst(first);
      await loadPublishNote(fields, first);
    } finally {
      setPublishPreviewLoading(false);
    }
  }

  async function openPublishModal() {
    if (!draft) return;
    if (hasLocalUnsaved) {
      setSaveBeforePublishOpen(true);
      return;
    }
    await proceedOpenPublishModal();
  }

  async function confirmSaveBeforePublish() {
    setSaveBeforePublishOpen(false);
    if (!(await saveLocalUnsaved())) return;
    await proceedOpenPublishModal();
  }

  const onChangeDraft = useCallback((patch: Partial<WorkBasicDraft>) => {
    setDraft((prev) => (prev ? { ...prev, ...patch } : prev));
    editSeqRef.current += 1;
    for (const key of Object.keys(patch)) editedSinceRef.current.set(key, editSeqRef.current);
    setFullSaveState((cur) => (cur === "saving" ? cur : "dirty"));
  }, []);

  /**
   * work_categories_map 을 다시 씁니다. 홈페이지 쪽에서 works.category_id 도
   * 첫 번째로 맞춰 주므로, 이어지는 works 패치와 같은 값이 됩니다.
   */
  async function saveCategories(next: WorkBasicDraft) {
    if (next.category_ids.length === 0) {
      setError("사업분야는 최소 하나가 필요합니다");
      return false;
    }

    const result = await setWorkCategories(workId, next.category_ids);
    if (!result.ok) {
      setError(apiFailMessage(result, failCtx(next)));
      return false;
    }

    return true;
  }

  async function saveAll(opts?: { silent?: boolean }) {
    if (!draft) return false;
    setSaving(true);
    setFullSaveState("saving");
    setError(null);
    try {
      const next = draft;
      const flushed = await runFlushes();
      if (!flushed) {
        setFullSaveState("dirty");
        setError("저장하지 못한 칸이 있습니다. 저장 실패를 확인한 뒤 다시 시도해 주세요.");
        return false;
      }
      if (!(await saveCategories(next))) {
        setFullSaveState("dirty");
        return false;
      }
      const result = await updateWork(workId, worksPatchFromDraft(next));
      if (!result.ok) {
        setError(apiFailMessage(result, failCtx(draft)));
        setFullSaveState("dirty");
        return false;
      }
      refreshPreview();
      await load();
      await refreshPublishPreview();
      setFullSaveState("saved");
      markSaved();
      window.setTimeout(() => setFullSaveState((cur) => (cur === "saved" ? "idle" : cur)), 2000);
      if (!opts?.silent) {
        showToast({ message: "저장되었습니다", tone: "ok", durationMs: 2000 });
      }
      return true;
    } finally {
      setSaving(false);
    }
  }

  async function confirmPublish() {
    if (!draft || !publishNote.trim()) return;
    setSaving(true);
    setError(null);
    cancelPublishNav();
    try {
      if (!(await saveLocalUnsaved())) return;
      if (!(await saveAll({ silent: true }))) return;

      const published = await publishWork(workId, publishNote.trim());
      if (!published.ok) {
        if (published.status === 400 && published.error === "publish_blocked") {
          setCheckOverride(mergeCheck(work?.check ?? null, published.details));
          setPublishModalOpen(false);
          setError(apiFailMessage(published, failCtx(draft)));
          setCheckOpen(true);
          return;
        }
        setError(apiFailMessage(published, failCtx(draft)));
        setCheckOpen(true);
        return;
      }

      const statusPatch = await updateWork(workId, { status: "published" });
      if (!statusPatch.ok) {
        if (statusPatch.error === "publish_blocked" || statusPatch.status === 409) {
          setCheckOverride(mergeCheck(work?.check ?? null, statusPatch.details));
        }
        setError(apiFailMessage(statusPatch, failCtx(draft)));
        setCheckOpen(true);
        return;
      }

      setPublishModalOpen(false);
      await load();
      await refreshPublishPreview();
      if (isPreviewOpen()) refreshPreview();
      showToast({ message: "공개되었습니다", tone: "ok" });
    } finally {
      setSaving(false);
    }
  }

  async function showOnSiteAgain() {
    setSaving(true);
    setError(null);
    try {
      if (!(await saveAll({ silent: true }))) return;
      const res = await unhideWork(workId);
      if (!res.ok) {
        setError(apiFailMessage(res, failCtx(draft)));
        return;
      }
      await load();
      await refreshPublishPreview();
      showToast({ message: "다시 공개되었습니다", tone: "ok" });
    } finally {
      setSaving(false);
    }
  }

  async function toggleFaq(next: boolean) {
    setSaving(true);
    try {
      const result = await updateWork(workId, { show_faq: next });
      if (!result.ok) {
        setError(apiFailMessage(result, failCtx(draft)));
        return;
      }
      await load();
    } finally {
      setSaving(false);
    }
  }

  if (loading) {
    return <p className="text-sm text-slate-500">불러오는 중...</p>;
  }
  if (!work || !draft) {
    return <p className="text-sm text-rose-600">{error ?? "work_not_found"}</p>;
  }

  async function handlePreview() {
    setPreviewBlocked(false);
    try {
      const flushed = await runFlushes();
      if (!flushed) {
        setError("저장하지 못한 칸이 있어 미리보기를 열지 못했습니다");
        return;
      }
      const ok = await openPreview({ workId });
      if (!ok) {
        setPreviewBlocked(true);
        return;
      }
      setPreviewLive(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "preview_failed");
    }
  }

  // 머리 제목만 화면 규칙(국문 제목 칸 먼저)을 따른다. 기본 탭의 제목 입력 칸은 title.ko · title.en 그대로다
  const titleKo = workDisplayTitle(draft.title, draft.search_title_ko).ko.trim() || work.slug;

  return (
    <div className="relative pb-28">
      <p className="mb-1 text-[11px] text-slate-400">
        워크 &nbsp;›&nbsp;{" "}
        <Link href="/website/works" className="hover:text-slate-600">
          프로젝트 목록
        </Link>{" "}
        &nbsp;›&nbsp; 편집
      </p>

      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex min-w-0 items-center gap-2.5">
          <h1 className="truncate text-[19px] font-semibold text-slate-900">{titleKo}</h1>
          <span
            className={`inline-flex shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-medium ${visibilityClass(visibility)}`}
          >
            {visibilityLabel(visibility)}
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" className={barBtnClass()} onClick={() => void handlePreview()}>
            미리보기 ↗
          </button>
          <button
            type="button"
            className={barBtnClass({ accent: saveDirty, off: !saveDirty })}
            disabled={saving}
            onClick={() => void saveAll()}
          >
            전체 저장
          </button>
          {previewLive ? (
            <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700">
              <i className="inline-block h-1.5 w-1.5 rounded-full bg-emerald-500" />
              연결됨
            </span>
          ) : null}
        </div>
      </div>
      {previewBlocked ? (
        <p className="mt-1 text-xs text-rose-600">{PREVIEW_POPUP_BLOCKED}</p>
      ) : null}
      <p className="mt-1 text-[11px] text-slate-400">
        마지막 저장 {formatSavedAt(work.updated_at)}
        {visibility === "live" && hasUnpublishedChanges ? (
          <span className="text-amber-700"> · 공개 안 된 변경이 있습니다</span>
        ) : null}
      </p>

      {error ? <p className="mt-3 text-sm text-rose-600">{error}</p> : null}

      <div className="mt-4 flex gap-0.5 overflow-x-auto border-b border-slate-200">
        {TABS.map((item) => {
          const on = tab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`-mb-px inline-flex items-center gap-1.5 whitespace-nowrap rounded-t-lg border px-3.5 py-2 text-sm ${
                on
                  ? "border-slate-200 border-b-white bg-white font-bold text-slate-900"
                  : "border-transparent text-slate-500"
              }`}
            >
              <i className={`inline-block h-1.5 w-1.5 rounded-full ${dotClass(tabDot(item.id, check, work))}`} />
              {item.label}
            </button>
          );
        })}
      </div>

      <div className="pt-5">
        <div className={tab === "basic" ? undefined : "hidden"}>
          <WorkBasicTab
            draft={draft}
            onChange={onChangeDraft}
            work={work}
            categories={categories}
            siteUrl={siteUrl}
            onReload={load}
          />
        </div>
        <div className={tab === "content" ? undefined : "hidden"}>
          <WorkContentTab
            work={work}
            siteUrl={siteUrl}
            onReload={load}
            focusBlockId={focusBlockId}
            onFocusConsumed={() => setFocusBlockId(null)}
          />
        </div>
        <div className={tab === "interview" ? undefined : "hidden"}>
          <WorkInterviewTab work={work} siteUrl={siteUrl} onReload={load} />
        </div>
        <div className={tab === "credits" ? undefined : "hidden"}>
          <WorkCreditsTab
            work={work}
            onReload={load}
            onDirtyChange={setCreditsDirty}
            saveRef={creditsSaveRef}
          />
        </div>
        <div className={tab === "faq" ? undefined : "hidden"}>
          <WorkFaqTab
            work={work}
            saving={saving}
            onToggleShowFaq={(next) => void toggleFaq(next)}
            onReload={load}
          />
        </div>
        <div className={tab === "related" ? undefined : "hidden"}>
          <WorkRelatedTab work={work} siteUrl={siteUrl} onReload={load} />
        </div>
        {tab === "history" ? <WorkHistoryTab workId={work.id} /> : null}
      </div>

      <div className="relative sticky bottom-0 z-20 -mx-4 mt-8 sm:-mx-6 lg:-mx-8">
        {canManageWorks && checkOpen && checkItems.length > 0 ? (
          <div className="absolute bottom-full left-0 right-0 border-t border-slate-200 bg-white">
            <div className="max-h-[40vh] overflow-y-auto px-4 sm:px-6 lg:px-8">
              <WorkPublishCheckList items={checkItems} onGo={goCheckItem} overlay />
            </div>
            <div className="-mb-px flex justify-center">
              <button
                type="button"
                className="inline-flex items-center gap-1 rounded-t-lg border border-b-0 border-slate-200 bg-white px-3.5 pb-1 pt-0.5 text-[11px] text-slate-400 hover:text-slate-600"
                onClick={() => setCheckOpen(false)}
              >
                ▾ 접기
              </button>
            </div>
          </div>
        ) : null}
        <div className="border-t border-slate-200 bg-white px-4 py-3.5 sm:px-6 lg:px-8">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <button type="button" className={barBtnClass()} onClick={() => void handlePreview()}>
              미리보기 ↗
            </button>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                className={barBtnClass({ accent: saveDirty, off: !saveDirty })}
                disabled={saving}
                onClick={() => void saveAll()}
              >
                전체 저장
              </button>
              {canManageWorks ? (
                <button
                  type="button"
                  className={barBtnClass({ checkRed: checkTone === "red" })}
                  aria-label="점검"
                  onClick={() => {
                    if (checkItems.length === 0) return;
                    setCheckOpen((open) => !open);
                  }}
                >
                  <span
                    className={`inline-block h-2 w-2 shrink-0 rounded-full ${
                      checkTone === "red"
                        ? "bg-red-600"
                        : checkTone === "yellow"
                          ? "bg-amber-700"
                          : "bg-emerald-700"
                    }`}
                  />
                  점검
                </button>
              ) : null}
              {canManageWorks && visibility === "hidden" ? (
                <button
                  type="button"
                  className={barBtnClass({ accent: true })}
                  disabled={saving}
                  onClick={() => void showOnSiteAgain()}
                >
                  다시 공개
                </button>
              ) : null}
              {canManageWorks && visibility !== "hidden" ? (
                <button
                  type="button"
                  className={barBtnClass({
                    accent: publishAccent,
                    off: !allowPublish
                  })}
                  disabled={!allowPublish || saving}
                  onClick={() => void openPublishModal()}
                >
                  공개
                </button>
              ) : null}
            </div>
          </div>
          {skipCheck ? (
            <p className="mt-2 text-[11px] text-amber-700">
              개발 중 · 점검을 건너뛰고 공개할 수 있습니다
            </p>
          ) : null}
        </div>
      </div>

      <ConfirmDialog
        open={saveBeforePublishOpen}
        title="저장하지 않은 변경이 있습니다. 저장하고 공개할까요?"
        confirmText="저장하고 공개"
        onConfirm={() => void confirmSaveBeforePublish()}
        onCancel={() => setSaveBeforePublishOpen(false)}
        description={
          <p>
            화면에만 있는 글자는 공개에 들어가지 않습니다. 먼저 저장한 뒤 공개 화면을 엽니다.
          </p>
        }
      />

      <PublishModal
        open={publishModalOpen}
        loading={publishPreviewLoading}
        publishing={saving}
        changedFields={publishChangedFields}
        firstPublish={publishFirst}
        note={publishNote}
        noteLoading={publishNoteLoading}
        checkSkipWarning={skipCheck && !canPublish}
        onNoteChange={setPublishNote}
        onClose={() => setPublishModalOpen(false)}
        onConfirm={() => void confirmPublish()}
        onRegenerate={() => void loadPublishNote(publishChangedFields, publishFirst)}
      />
    </div>
  );
}
