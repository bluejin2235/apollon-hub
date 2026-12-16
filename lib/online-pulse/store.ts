import type { SupabaseClient } from "@supabase/supabase-js";
import { validDay } from "./period";
import { isIsoDate } from "./validate";
import { tagName, type TagRequest } from "./tags";
import { SAMPLE_OUTBOX, SAMPLE_PROJECTS_FILE, sampleDetail } from "./sample";
import type {
  CollectionState,
  PulseDataSource,
  PulseOutboxItem,
  PulseProjectDetail,
  PulseProjectSummary,
  PulseProjectsFile
} from "./types";

export function tableMissing(err: { code?: string; message?: string } | null): boolean {
  if (!err) return false;
  const m = `${err.code ?? ""} ${err.message ?? ""}`;
  return /42P01|PGRST205|schema cache|does not exist/i.test(m);
}

/** 예시는 명시적으로 켠 환경에서만 사용한다. */
const demoAllowed = () => process.env.ONLINE_PULSE_DEMO === "1";
const EMPTY_FILE: PulseProjectsFile = {
  generatedAt: "",
  today: "",
  card: { runningProjects: 0, endingSoon: 0, topRatio: null },
  projects: []
};

const asArr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const str = (v: unknown, n = 200): string | null => (typeof v === "string" ? v.slice(0, n) : null);
const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === "object" ? (v as Record<string, unknown>) : {});

export function maskEmail(email: string): string {
  const [local, domain] = email.split("@");
  if (!domain) return "***";
  return `${local.slice(0, 1)}***@${domain}`;
}

const STATUSES = ["준비", "수집 중", "곧 종료", "종료", "참고", "설정 오류"];

/** 열람자에게 보여 줄 필드만 골라 만든다 (모르는 필드·실제 메일 주소는 버림) */
export function cleanSummary(raw: unknown): PulseProjectSummary | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const id = str(r.id, 40);
  if (!id) return null;
  const rb = obj(r.ratioToBaseline);
  return {
    id,
    name: str(r.name, 80) ?? id,
    status: (STATUSES.includes(String(r.status)) ? r.status : "설정 오류") as PulseProjectSummary["status"],
    readOnly: r.readOnly === true,
    openDate: str(r.openDate, 10),
    collectStart: str(r.collectStart, 10),
    collectEnd: str(r.collectEnd, 10),
    daysLeft: num(r.daysLeft),
    channels: asArr(r.channels).filter(
      (c): c is "instagram" | "naver" | "youtube" => c === "instagram" || c === "naver" || c === "youtube"
    ),
    admins: asArr(r.admins)
      .map((a) => (typeof a === "string" ? (a.includes("***") ? a.slice(0, 60) : maskEmail(a)) : ""))
      .filter(Boolean)
      .slice(0, 10),
    tagCount: num(r.tagCount),
    ratioToBaseline: {
      value: num(rb.value),
      reason: str(rb.reason, 120) ?? undefined,
      postWeeksUsed: num(rb.postWeeksUsed) ?? undefined,
      postWeekDates: Array.isArray(rb.postWeekDates) ? rb.postWeekDates.filter(validDay) : undefined
    },
    lastCollectedAt: str(r.lastCollectedAt, 40),
    lastFailedAt: str(r.lastFailedAt, 40),
    collection: cleanCollection(r.collection),
    errors: asArr(r.errors).map((e) => String(e).slice(0, 120)).slice(0, 5)
  };
}

/** 인스타그램에서 저장을 허용하는 집계 지표 (게시물 단위 값은 받지 않는다) */
const INSTAGRAM_AGGREGATE_METRICS = new Set(["daily_sample_index", "ig_posts_merged", "ig_likes_merged", "ig_comments_merged"]);

const collectionChannel = (channel: string) => channel === "datalab" ? "naver" : channel;
const collectionMetric = (value: unknown) => {
  if (typeof value !== "string" || !/^[a-z0-9_]{1,40}$/.test(value)) return undefined;
  return value === "blog_total" || value === "blog_tag_total" ? "daily_blog_results" : value;
};
const timestamp = (value: unknown) => typeof value === "string" &&
  value.length <= 40 && Number.isFinite(Date.parse(value)) ? value : null;

function cleanFailures(raw: Record<string, unknown>, lastFailedAt: string | null) {
  function clean(item: unknown) {
    const failure = obj(item);
    const channel = str(failure.channel, 20);
    const date = failure.date ?? lastFailedAt;
    if (!channel || typeof date !== "string" || !Number.isFinite(Date.parse(date))) return [];
    const rawReason = str(failure.reason ?? failure.status, 120);
    const localized = rawReason && /^[가-힣0-9 (),·.\s-]+$/.test(rawReason) ? rawReason : undefined;
    return [{
      channel: collectionChannel(channel), metric: collectionMetric(failure.metric), date,
      term: str(failure.term, 40) ?? undefined,
      status: localized ?? "상세 실패 사유 없음",
      dataDate: validDay(failure.dataDate) ? failure.dataDate : undefined,
      inferred: failure.inferred === true ? true : undefined
    }];
  }
  const failures = asArr(raw.recentFailures).flatMap(clean);
  const attempts = asArr(raw.collectionAttempts).flatMap(clean).filter(({ metric }) => metric);
  const eventKey = ({ channel, date, dataDate }: (typeof failures)[number]) =>
    JSON.stringify([channel, Date.parse(date), dataDate]);
  const scopedEvents = new Set(attempts.map(eventKey));
  return [
    ...failures.filter((failure) => failure.metric || !scopedEvents.has(eventKey(failure))),
    ...attempts
  ];
}

function cleanCollection(raw: unknown): CollectionState[] {
  return asArr(raw).flatMap((item) => {
    const { channel, lastSuccess, lastSuccessDataDate, lastFailure, lastFailureDataDate, latest, inferred } = obj(item);
    if (typeof channel !== "string" || !/^[a-z_]{1,20}$/.test(channel) ||
        (latest !== "success" && latest !== "failure")) return [];
    return [{
      channel: collectionChannel(channel), lastSuccess: timestamp(lastSuccess), lastFailure: timestamp(lastFailure),
      lastSuccessDataDate: validDay(lastSuccessDataDate) ? lastSuccessDataDate : undefined,
      lastFailureDataDate: validDay(lastFailureDataDate) ? lastFailureDataDate : undefined,
      inferred: inferred === true ? true : undefined, latest
    }];
  });
}

export function mergeCollection(project: PulseProjectDetail, summary?: PulseProjectSummary) {
  const states = new Map(summary?.collection?.map((state) => [state.channel, state]));
  for (const state of project.collection ?? []) states.set(state.channel, state);
  return { ...project, collection: [...states.values()] };
}

export function legacyCollection(project: PulseProjectDetail): CollectionState[] {
  const states = new Map(project.collection?.map((state) => [state.channel, state]));
  const reported = new Set(states.keys());
  function record(channel: string, date: string, success: boolean) {
    if (reported.has(channel)) return;
    const state: CollectionState = states.get(channel) ?? { channel, lastSuccess: null, lastFailure: null, latest: "success" };
    const key = success ? "lastSuccess" : "lastFailure";
    if (!state[key] || date > state[key]) state[key] = date;
    state.latest = (state.lastFailure ?? "") >= (state.lastSuccess ?? "") ? "failure" : "success";
    states.set(channel, state);
  }
  for (const entry of project.series ?? []) {
    if (entry.metric === "weekly_search_interest") continue;
    const channel = entry.metric === "daily_blog_results" ? "blog" : entry.channel;
    const latest = entry.points.reduce((date, point) => point.date > date ? point.date : date, "");
    if (latest) record(channel, latest, true);
  }
  for (const failure of project.recentFailures ?? []) {
    const date = failure.date ?? project.lastFailedAt;
    if (date) record(failure.channel, date, false);
  }
  return [...states.values()];
}

export function cleanProjectsFile(raw: unknown): PulseProjectsFile {
  const r = obj(raw);
  const card = obj(r.card);
  return {
    generatedAt: str(r.generatedAt, 40) ?? "",
    today: str(r.today, 10) ?? "",
    card: {
      runningProjects: num(card.runningProjects) ?? 0,
      endingSoon: num(card.endingSoon) ?? 0,
      topRatio: num(card.topRatio)
    },
    baselineWords: asArr(r.baselineWords).flatMap((word) => {
      const cleaned = str(word, 40)?.trim();
      return cleaned ? [cleaned] : [];
    }).slice(0, 60),
    projects: asArr(r.projects)
      .map(cleanSummary)
      .filter((p): p is PulseProjectSummary => p !== null)
  };
}

export function cleanDetail(raw: unknown): PulseProjectDetail | null {
  const base = cleanSummary(raw);
  if (!base) return null;
  const r = obj(raw);
  const tags = (v: unknown) =>
    asArr(v)
      .filter((t): t is string => typeof t === "string")
      .map((t) => t.slice(0, 40))
      .slice(0, 60);
  const slots = r.instagramSlots ? obj(r.instagramSlots) : null;
  const yt = r.youtubeSearchToday ? obj(r.youtubeSearchToday) : null;
  const sm = obj(r.summary);
  const mr = r.monthlyReport ? obj(r.monthlyReport) : null;
  return {
    ...base,
    generatedAt: str(r.generatedAt, 40) ?? undefined,
    baselineTags: tags(r.baselineTags),
    workTags: tags(r.workTags),
    keywords: tags(r.keywords),
    instagramSlots: slots ? { used: num(slots.used), limit: num(slots.limit), left: num(slots.left) } : null,
    youtubeSearchToday: yt && num(yt.used) !== null && num(yt.limit) !== null ? { used: num(yt.used) as number, limit: num(yt.limit) as number } : null,
    summary: {
      instagramSampledPosts: num(sm.instagramSampledPosts) ?? undefined,
      instagramLikesInSample: num(sm.instagramLikesInSample) ?? undefined
    },
    series: asArr(r.series)
      .flatMap((x) => {
        const o = obj(x);
        const rawChannel = str(o.channel, 20);
        const rawMetric = str(o.metric, 40);
        if (!rawChannel || !rawMetric) return [];
        const blog = (rawChannel === "blog" || rawChannel === "naver") && (rawMetric === "blog_total" || rawMetric === "daily_blog_results");
        const ch = blog ? "naver" : collectionChannel(rawChannel);
        const me = blog ? "daily_blog_results" : rawMetric;
        // 인스타그램은 게시물별 저장 금지(집계만): 허용한 집계 지표 이름만 서버에서 받는다
        if (ch === "instagram" && !INSTAGRAM_AGGREGATE_METRICS.has(me)) return [];
        const points = asArr(o.points)
          .flatMap((q) => {
            const pq = obj(q);
            const d = str(pq.date, 10);
            const v = num(pq.value);
            const collectedAt = timestamp(pq.collectedAt) ?? undefined;
            return isIsoDate(d) && v !== null && v >= 0 ? [{ date: d, value: v, collectedAt }] : [];
          });
        return [{ channel: ch, metric: me, term: str(o.term, 40) ?? undefined, points }];
      }),
    hotPosts: asArr(r.hotPosts)
      .slice(0, 20)
      .flatMap((x) => {
        const o = obj(x);
        const vid = str(o.videoId, 40);
        if (!vid || (o.channel != null && o.channel !== "youtube")) return [];
        const url = str(o.url, 300);
        return [
          {
            channel: "youtube",
            videoId: vid,
            publishedAt: str(o.publishedAt, 10) ?? undefined,
            views: num(o.views) ?? undefined,
            url: url && /^https:\/\//.test(url) ? url : undefined
          }
        ];
      }),
    language: { value: null, note: str(obj(r.language).note, 200) ?? undefined },
    recentFailures: cleanFailures(r, base.lastFailedAt),
    recentSuccesses: asArr(r.recentSuccesses).flatMap((item) => {
      const { channel, metric, date, dataDate } = obj(item);
      const at = timestamp(date);
      return typeof channel === "string" && /^[a-z_]{1,20}$/.test(channel) && at
        ? [{ channel: collectionChannel(channel), metric: collectionMetric(metric), date: at,
          dataDate: validDay(dataDate) ? dataDate : undefined }] : [];
    }),
    notes: asArr(r.notes)
      .filter((n): n is string => typeof n === "string")
      .map((n) => n.slice(0, 200))
      .slice(0, 10),
    referenceNote: str(r.referenceNote, 200) ?? undefined,
    monthlyReport: mr
      ? { version: str(mr.version, 10) ?? undefined, baselineWord: str(mr.baselineWord, 40), baselineRelative: num(mr.baselineRelative) }
      : undefined,
    loveCurve: Array.isArray(r.loveCurve)
      ? r.loveCurve.slice(0, 80).flatMap((x) => {
          const o = obj(x);
          const w = num(o.weekFromOpen);
          const pc = num(o.percent);
          return w !== null && pc !== null ? [{ weekFromOpen: w, percent: pc }] : [];
        })
      : null
  };
}

export async function loadProjectsFile(
  admin: SupabaseClient
): Promise<{ data: PulseProjectsFile; source: PulseDataSource; uploadedAt: string | null }> {
  const { data, error } = await admin
    .from("online_pulse_snapshots")
    .select("payload, uploaded_at")
    .eq("id", "projects")
    .maybeSingle();
  if (error && !tableMissing(error)) throw new Error(error.message);
  if (!data) {
    return demoAllowed()
      ? { data: SAMPLE_PROJECTS_FILE, source: "sample", uploadedAt: null }
      : { data: EMPTY_FILE, source: "live", uploadedAt: null };
  }
  return { data: cleanProjectsFile(data.payload), source: "live", uploadedAt: data.uploaded_at as string };
}

/** 접근 가능한 프로젝트의 상세 스냅샷을 묶어서 읽는다. */
export async function loadProjectDetails(admin: SupabaseClient, projects: PulseProjectSummary[], source: PulseDataSource) {
  const details = new Map<string, PulseProjectDetail>();
  if (source === "sample") {
    for (const project of projects) {
      const detail = sampleDetail(project.id);
      if (detail) details.set(project.id, detail);
    }
    return details;
  }
  const ids = projects.map(({ id }) => "project:" + id);
  for (let offset = 0; offset < ids.length; offset += 50) {
    const { data, error } = await admin.from("online_pulse_snapshots")
      .select("id, payload")
      .in("id", ids.slice(offset, offset + 50));
    if (error) throw new Error(error.message);
    for (const row of data ?? []) {
      const detail = cleanDetail(row.payload);
      if (detail) details.set(row.id.slice("project:".length), detail);
    }
  }
  return details;
}

export async function loadProjectDetail(
  admin: SupabaseClient,
  id: string,
  sourceHint: PulseDataSource
): Promise<{ data: PulseProjectDetail | null; source: PulseDataSource; uploadedAt: string | null }> {
  if (sourceHint === "sample") return { data: sampleDetail(id), source: "sample", uploadedAt: null };
  const { data, error } = await admin
    .from("online_pulse_snapshots")
    .select("payload, uploaded_at")
    .eq("id", `project:${id}`)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return {
    data: data?.payload ? cleanDetail(data.payload) : null,
    source: "live",
    uploadedAt: (data?.uploaded_at as string) ?? null
  };
}

export async function loadOutbox(
  admin: SupabaseClient,
  source: PulseDataSource
): Promise<{ items: (PulseOutboxItem & { logStatus?: string })[] }> {
  if (source === "sample") return { items: SAMPLE_OUTBOX };
  const { data, error } = await admin
    .from("online_pulse_outbox_log")
    .select("key, project_id, kind, to_masked, subject, status, error, created_at, sent_at")
    .order("created_at", { ascending: false })
    .limit(50);
  if (error && !tableMissing(error)) throw new Error(error.message);
  const items = (data ?? []).map((r) => ({
    key: r.key as string,
    projectId: (r.project_id as string) ?? "",
    kind: (r.kind as string) ?? "",
    createdAt: String(r.created_at ?? ""),
    to: [(r.to_masked as string) ?? ""],
    subject: (r.subject as string) ?? "",
    body: "",
    sent: r.status === "sent",
    logStatus: r.status as string
  }));
  return { items };
}

export const tagRequestPrefix = (id: string) => "tag:" + Buffer.from(id).toString("hex") + ":";

export async function applyTagRequests(admin: SupabaseClient, project: PulseProjectDetail): Promise<PulseProjectDetail> {
  const { data, error } = await admin.from("online_pulse_snapshots").select("payload")
    .like("id", tagRequestPrefix(project.id) + "%")
    .in("payload->>phase", ["enabled", "deleted"]);
  if (error) throw new Error(error.message);
  const states = (data ?? []).map(({ payload }) => payload as TagRequest);
  const deleted = new Set(states.filter(({ phase }) => phase === "deleted").map(({ tag }) => tag));
  const enabled = states.filter(({ phase }) => phase === "enabled").map(({ tag }) => tag);
  return {
    ...project,
    baselineTags: project.baselineTags?.filter((tag) => !deleted.has(tagName(tag))),
    workTags: [...new Set([...(project.workTags ?? []).filter((tag) => !deleted.has(tagName(tag))), ...enabled])],
    enabledTags: enabled
  };
}
