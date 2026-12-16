// 허브가 읽는 JSON 형식 (3. AI 워크프로세스 docs/hub-json-format.md, 2026-12-09 판)

export type PulseStatus = "준비" | "수집 중" | "곧 종료" | "종료" | "참고" | "설정 오류";
export type PulseChannel = "instagram" | "naver" | "youtube";

export type RatioToBaseline = { value: number | null; reason?: string; postWeeksUsed?: number; postWeekDates?: string[] };

export type CollectionState = {
  channel: string;
  lastSuccess: string | null;
  lastSuccessDataDate?: string;
  lastFailure: string | null;
  lastFailureDataDate?: string;
  inferred?: boolean;
  latest: "success" | "failure";
};

export type PulseProjectSummary = {
  id: string;
  name: string;
  status: PulseStatus;
  readOnly?: boolean;
  openDate: string | null;
  collectStart: string | null;
  collectEnd: string | null;
  daysLeft: number | null;
  channels: PulseChannel[];
  admins: string[]; // 가려진 메일
  tagCount: number | null;
  ratioToBaseline: RatioToBaseline;
  interestCalculation?: ReturnType<typeof import("./period").tagInterest>;
  lastCollectedAt: string | null;
  lastFailedAt: string | null;
  collection?: CollectionState[];
  errors?: string[];
};

export type PulseProjectsFile = {
  generatedAt: string;
  today: string;
  card: { runningProjects: number; endingSoon: number; topRatio: number | null };
  projects: PulseProjectSummary[];
  baselineWords?: string[];
  reportAccessReady?: boolean;
  /** 이 사용자가 종료일을 바꿀 수 있는 프로젝트 id (관리자는 전체) */
  editableProjectIds?: string[];
  baselineCards?: Record<string, { projectId?: string; dates: string[]; value?: number; days?: number }>;
};

export type SeriesPoint = { date: string; value: number; collectedAt?: string };
export type PulseSeries = { channel: string; metric: string; term?: string; points: SeriesPoint[] };

export type PulseHotPost = {
  channel: string;
  videoId: string;
  publishedAt?: string;
  views?: number;
  url?: string;
};

export type PulseProjectDetail = PulseProjectSummary & {
  generatedAt?: string;
  baselineTags?: string[];
  workTags?: string[];
  enabledTags?: string[];
  keywords?: string[];
  instagramSlots?: { used: number | null; limit: number | null; left: number | null; newForTags?: number; leftAfterTags?: number } | null;
  youtubeSearchToday?: { used: number; limit: number } | null;
  summary?: { instagramSampledPosts?: number; instagramLikesInSample?: number };
  series?: PulseSeries[];
  hotPosts?: PulseHotPost[];
  language?: { value: null; note?: string };
  recentFailures?: { channel: string; metric?: string; term?: string; status: string; date?: string; dataDate?: string; inferred?: boolean }[];
  recentSuccesses?: { channel: string; metric?: string; date: string; dataDate?: string }[];
  notes?: string[];
  referenceNote?: string;
  monthlyReport?: {
    version?: string;
    calculatedAt?: string;
    baselineRelative?: number | null;
    baselineWord?: string | null;
    lowSearchWeeks?: unknown;
    love12w?: number | string | null;
    love52w?: number | string | null;
    over2sigma?: boolean | null;
  };
  loveCurve?: { weekFromOpen: number; percent: number }[] | null;
};

export type PulseOutboxItem = {
  key: string;
  projectId: string;
  kind: string; // end-warn | closed | surge
  createdAt: string;
  to: string[];
  subject: string;
  body: string;
  sent?: boolean;
};

/** 허브 로그인 계정 → 측2 역할 */
export type PulseRole = "admin" | "viewer";

export type PulseDataSource = "live" | "sample";

export const STATUS_ORDER: PulseStatus[] = ["곧 종료", "수집 중", "준비", "종료", "참고", "설정 오류"];

export const CHANNEL_LABEL: Record<PulseChannel, string> = {
  instagram: "인스타",
  naver: "네이버",
  youtube: "유튜브"
};
