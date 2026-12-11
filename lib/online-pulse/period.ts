import { tagName } from "./tags";
import type { PulseProjectDetail } from "./types";

export const addDays = (date: string, offset: number) =>
  new Date(Date.parse(date) + offset * 86400000).toISOString().slice(0, 10);
export const validDay = (value: unknown): value is string =>
  typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) &&
  Number.isFinite(Date.parse(value)) && addDays(value, 0) === value;
export const seoulDay = (timestamp: number) => new Date(timestamp + 9 * 3600000).toISOString().slice(0, 10);
export const todayInSeoul = () => seoulDay(Date.now());
export const weekEnding = (end: string) => Array.from({ length: 7 }, (_, index) => addDays(end, index - 6));

export function metricPoints(project: PulseProjectDetail, channel: string, metric: string, term = "") {
  const today = todayInSeoul();
  const source = metric === "daily_blog_results" ? "blog" : channel;
  const failedDays = new Set((project.recentFailures ?? [])
    .filter((entry) => entry.channel === source)
    .map((entry) => Date.parse(entry.date ?? project.lastFailedAt ?? ""))
    .filter(Number.isFinite).map(seoulDay));
  return new Map((project.series ?? [])
    .filter((entry) => entry.channel === channel && entry.metric === metric && tagName(entry.term ?? "") === term)
    .flatMap(({ points }) => points)
    .filter(({ date, value }) => validDay(date) && date < today && (metric === "weekly_search_interest" || !failedDays.has(date)) && Number.isFinite(value) && value >= 0)
    .map(({ date, value }) => [date, value]));
}

export function projectMetricPoints(project: PulseProjectDetail, channel: string, metric: string, tag: string) {
  const exact = metricPoints(project, channel, metric, tag);
  if (tag || exact.size) return exact;
  const terms = [...new Set((project.keywords ?? []).map(tagName).filter(Boolean))];
  const term = metric === "weekly_index_last" || metric === "weekly_search_interest" ? project.id :
    terms.length === 1 ? terms[0] : "";
  return term ? metricPoints(project, channel, metric, term) : exact;
}

export function sum(values: (number | undefined)[]) {
  const present = values.filter((value) => value !== undefined);
  return present.length ? present.reduce((total, value) => total + value, 0) : undefined;
}

export function average(values: (number | undefined)[]) {
  const present = values.filter((value) => value !== undefined);
  return present.length ? present.reduce((total, value) => total + value, 0) / present.length : undefined;
}

export function tagInterest(project: PulseProjectDetail, term: string): {
  start?: string; end?: string; pre?: number; post?: number; weeks?: number; postStart?: string; postEnd?: string; value?: number; reason?: string;
} {
  const points = projectMetricPoints(project, "naver", "weekly_search_interest", term);
  if (!validDay(project.openDate)) return { reason: "첫 공개일이 없습니다." };
  const open = project.openDate;
  const monday = addDays(open, -((new Date(open).getUTCDay() + 6) % 7));
  const start = addDays(monday, -84);
  const end = addDays(monday, -1);
  const period = { start, end, postStart: monday, postEnd: addDays(monday, 27) };
  const baseline = Array.from({ length: 12 }, (_, index) => points.get(addDays(start, index * 7)));
  const today = todayInSeoul();
  const after = Array.from({ length: 4 }, (_, index) => addDays(monday, index * 7))
    .filter((week) => addDays(week, 6) < today)
    .map((week) => points.get(week));
  const post = average(after);
  const weeks = after.filter((value) => value !== undefined).length;
  const pre = baseline.every((value) => value !== undefined) ? average(baseline) : undefined;
  if (pre === undefined) return { ...period, post, weeks, reason: "첫 공개 전 12주의 검색 관심 자료가 충분하지 않습니다." };
  if (!pre) return { ...period, pre, post, weeks, reason: "첫 공개 전 평균이 0이라 나눌 수 없습니다." };
  if (post === undefined) return { ...period, pre, reason: "첫 공개 이후 완료된 주간 자료가 없습니다." };
  return { ...period, pre, post, weeks, value: post / pre };
}

export function dailyTotals(project: PulseProjectDetail, tag: string, dates: string[]) {
  const reviews = projectMetricPoints(project, "naver", "daily_blog_results", tag);
  const likes = projectMetricPoints(project, "youtube", "daily_likes", tag);
  const total = (points: Map<string, number>) => {
    const values = dates.map((date) => points.get(date));
    return { value: sum(values), count: values.filter((value) => value !== undefined).length };
  };
  return { reviews: total(reviews), likes: total(likes) };
}

export function baselineWeek(project: PulseProjectDetail, word: string) {
  const points = metricPoints(project, "naver", "daily_baseline_interest", tagName(word));
  const end = addDays(todayInSeoul(), -1);
  const dates = weekEnding(end);
  return { dates, value: average(dates.map((date) => points.get(date))) };
}

const numeric = (value: number | undefined) => value?.toLocaleString("ko-KR", { maximumFractionDigits: 2 }) ?? "빈칸";
const span = (start?: string, end?: string) => start && end ? start + " ~ " + end : "기간 없음";

export function interestExplanation(result: ReturnType<typeof tagInterest>) {
  return "공개 주부터 최대 4주 평균 " + numeric(result.post) + "점 (" +
    span(result.postStart, result.postEnd) + ", 집계 " + (result.weeks ?? 0) + "주) ÷ 공개 전 12주 평균 " +
    numeric(result.pre) + "점 (" + span(result.start, result.end) + ")" +
    (result.reason ? " · " + result.reason : "");
}

export function methodVersion(version?: string) {
  const number = version?.match(/\d+/)?.[0];
  return number ? "제" + number + "판" : undefined;
}
