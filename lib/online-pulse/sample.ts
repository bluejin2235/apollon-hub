// 가짜 데이터 (저장소에 올린 JSON 이 없을 때만 화면에 「예시」 표시와 함께 쓴다). 숫자는 모두 예시.
import type {
  PulseProjectDetail,
  PulseProjectsFile,
  PulseProjectSummary,
  PulseSeries
} from "./types";

const TODAY = "2026-12-09";

function addDays(iso: string, d: number): string {
  const t = new Date(`${iso}T00:00:00Z`).getTime() + d * 86400000;
  return new Date(t).toISOString().slice(0, 10);
}

/** 오픈일 기준 주 단위 점. 오픈 전 ~1, 오픈 뒤 peak 로 올랐다가 내려옴 */
function makeSeries(openDate: string, metric: string, channel: string, peak: number, weeksAfter: number): PulseSeries {
  const points = [] as { date: string; value: number }[];
  for (let w = -12; w <= weeksAfter; w++) {
    const date = addDays(openDate, w * 7);
    if (date > TODAY) break;
    let v: number;
    if (w < 0) v = 1 + Math.abs(Math.sin(w)) * 0.3 + (w > -3 ? 0.4 : 0);
    else v = 1 + (peak - 1) * Math.exp(-w / 6) * (w === 0 ? 0.6 : 1);
    points.push({ date, value: Math.round(v * 100) / 100 });
  }
  return { channel, metric, points };
}

const base = (p: Partial<PulseProjectSummary> & Pick<PulseProjectSummary, "id" | "name" | "status">): PulseProjectSummary => ({
  readOnly: false,
  openDate: null,
  collectStart: null,
  collectEnd: null,
  daysLeft: null,
  channels: [],
  admins: ["t***@apollonworks.com"],
  tagCount: 0,
  ratioToBaseline: { value: null, reason: "아직 수집된 네이버 데이터가 없음" },
  lastCollectedAt: null,
  lastFailedAt: null,
  ...p
});

export const SAMPLE_PROJECTS: PulseProjectSummary[] = [
  base({ id: "sample-popup", name: "△△ 팝업", status: "곧 종료", openDate: "2026-06-15", collectStart: "2026-06-01", collectEnd: "2026-12-14", daysLeft: 5, channels: ["instagram", "naver"], tagCount: 3, ratioToBaseline: { value: 6.1, postWeeksUsed: 4 }, lastCollectedAt: "2026-12-07", lastFailedAt: "2026-12-08" }),
  base({ id: "sample-exhibit", name: "○○ 전시", status: "수집 중", openDate: "2026-11-20", collectStart: "2026-09-01", collectEnd: "2027-03-31", daysLeft: 112, channels: ["naver", "youtube"], tagCount: 2, admins: ["h***@apollonworks.com"], ratioToBaseline: { value: 3.8, postWeeksUsed: 3 }, lastCollectedAt: "2026-12-09" }),
  base({ id: "sample-experience", name: "□□ 체험", status: "수집 중", openDate: "2026-11-27", collectStart: "2026-10-01", collectEnd: "2027-02-28", daysLeft: 81, channels: ["instagram", "naver"], tagCount: 2, ratioToBaseline: { value: 2.6, postWeeksUsed: 2 }, lastCollectedAt: "2026-12-09" }),
  base({ id: "gunwonro", name: "군원로 라이트쇼", status: "준비", openDate: "2027-05-29", collectStart: "2027-02-28", collectEnd: "2028-05-29", daysLeft: 446, channels: ["instagram", "naver", "youtube"], tagCount: 3 }),
  base({ id: "sample-ended", name: "◇◇ 행사", status: "종료", openDate: "2026-03-01", collectStart: "2026-01-10", collectEnd: "2026-09-30", daysLeft: null, channels: ["instagram", "naver"], tagCount: 2, ratioToBaseline: { value: 4.4, postWeeksUsed: 4 }, lastCollectedAt: "2026-09-30" }),
  base({ id: "노원달빛산책", name: "노원달빛산책", status: "참고", readOnly: true, openDate: "2023-10-13", channels: ["instagram", "naver"], admins: [], ratioToBaseline: { value: 28.2, postWeeksUsed: 4 } }),
  base({ id: "스타에비뉴", name: "스타에비뉴", status: "참고", readOnly: true, openDate: "2026-01-10", channels: ["instagram", "naver"], admins: [], ratioToBaseline: { value: 9.3, postWeeksUsed: 4 } }),
  base({ id: "블루랜드", name: "블루랜드", status: "참고", readOnly: true, openDate: null, channels: ["naver"], admins: [], ratioToBaseline: { value: null, reason: "오픈 전 데이터 부족" } })
];

export const SAMPLE_PROJECTS_FILE: PulseProjectsFile = {
  generatedAt: `${TODAY}T04:30:00+09:00`,
  today: TODAY,
  card: { runningProjects: 3, endingSoon: 1, topRatio: 6.1 },
  projects: SAMPLE_PROJECTS
};

function love(peakWeek: number): { weekFromOpen: number; percent: number }[] {
  const out: { weekFromOpen: number; percent: number }[] = [];
  for (let w = -12; w <= 20; w++) {
    const pct = w < 0 ? 8 + (w + 12) * 1.2 : w <= peakWeek ? 130 + 60 * (1 - Math.abs(w - peakWeek) / (peakWeek + 1)) : 100 * Math.exp(-(w - 4) / 18) + 25;
    out.push({ weekFromOpen: w, percent: Math.round(pct) });
  }
  return out;
}

export function sampleDetail(id: string): PulseProjectDetail | null {
  const s = SAMPLE_PROJECTS.find((p) => p.id === id);
  if (!s) return null;
  const open = s.openDate ?? "2026-01-01";
  const usesIg = s.channels.includes("instagram");
  const usesYt = s.channels.includes("youtube");
  const series: PulseSeries[] = [makeSeries(open, "weekly_index_last", "naver", s.ratioToBaseline.value ?? 2, 40)];
  if (usesIg) series.push(makeSeries(open, "ig_posts_merged", "instagram", (s.ratioToBaseline.value ?? 2) * 0.6, 40));
  if (usesYt) series.push(makeSeries(open, "yt_posts", "youtube", 3, 40));
  const detail: PulseProjectDetail = {
    ...s,
    generatedAt: `${TODAY}T04:30:00+09:00`,
    baselineTags: s.tagCount ? ["지역태그", "장소태그"].slice(0, Math.min(2, s.tagCount ?? 0)) : [],
    workTags: (s.tagCount ?? 0) > 2 ? ["작품태그"] : [],
    keywords: [s.name],
    instagramSlots: usesIg ? { used: 5, limit: 30, left: 25 } : null,
    youtubeSearchToday: usesYt ? { used: 17, limit: 100 } : null,
    summary: usesIg ? { instagramSampledPosts: 51, instagramLikesInSample: 2700 } : undefined,
    series,
    hotPosts: usesYt ? [{ channel: "youtube", videoId: "SAMPLE0001", publishedAt: "2026-12-06", views: 18400, url: "https://www.youtube.com/" }, { channel: "youtube", videoId: "SAMPLE0002", publishedAt: "2026-11-30", views: 7120, url: "https://www.youtube.com/" }] : [],
    language: { value: null, note: "인스타 공식 API가 나라·언어·위치·작성자를 주지 않아 알 수 없음" },
    recentFailures: s.lastFailedAt ? [{ channel: "instagram", status: "토큰 오류" }] : [],
    notes: ["인스타 게시물 수는 전체가 아니라 인기 표본이며 같은 태그·같은 주기끼리만 비교한다.", "게시물 본문·작성자·계정·댓글 글과 인스타 게시물 번호·링크는 저장하지 않는다."]
  };
  if (s.status === "참고") {
    detail.referenceNote = "옛 작품 — 월 리포트 계산 판 숫자를 읽기 전용으로 보여 줍니다.";
    detail.monthlyReport = { version: "v3", baselineRelative: s.ratioToBaseline.value, baselineWord: "미디어아트", over2sigma: true };
    detail.loveCurve = s.ratioToBaseline.value ? love(s.id === "노원달빛산책" ? 1 : 1) : null;
  }
  return detail;
}

export const SAMPLE_OUTBOX = [
  { key: "sample:end-warn", projectId: "sample-popup", kind: "end-warn", createdAt: "2026-11-30", to: ["t***@apollonworks.com"], subject: "[△△ 팝업] 수집이 14일 뒤 종료됩니다", body: "", sent: true },
  { key: "sample:surge", projectId: "sample-experience", kind: "surge", createdAt: "2026-12-07", to: ["h***@apollonworks.com"], subject: "[□□ 체험] 전날 대비 2배 이상", body: "", sent: true }
];
