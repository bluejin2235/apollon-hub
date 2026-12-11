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

const dailyCollectionMetrics = new Set(["ig_posts_merged", "ig_likes_merged", "ig_comments_merged", "news_total"]);
const dailyCollectionChannels = new Set(["naver", "blog", "news", "youtube", "instagram"]);

const isDailyMetric = (metric: string) => metric.startsWith("daily_") || dailyCollectionMetrics.has(metric);
const collectionSource = (channel: string, metric: string) => metric === "daily_blog_results" ? "blog" : channel;
const validMetricValue = (value: number) => Number.isFinite(value) && value >= 0;

function metricTerms(project: PulseProjectDetail, metric: string, tag: string) {
  if (tag) return [tag];
  const keywords = [...new Set((project.keywords ?? []).map(tagName).filter(Boolean))];
  const weekly = metric === "weekly_index_last" || metric === "weekly_search_interest";
  return [...new Set(["", ...(weekly ? [tagName(project.id)] : []), ...(keywords.length === 1 ? keywords : [])])];
}

export function metricPoints(project: PulseProjectDetail, channel: string, metric: string, term = "", onlyToday = false) {
  const today = todayInSeoul();
  const failedDays = isDailyMetric(metric) ? collectionFailureDays(project, collectionSource(channel, metric)) : undefined;
  return new Map((project.series ?? [])
    .filter((entry) => entry.channel === channel && entry.metric === metric && tagName(entry.term ?? "") === term)
    .flatMap(({ points }) => points)
    .filter(({ date, value }) => validDay(date) && (onlyToday ? date === today : date < today) &&
      !failedDays?.has(date) && validMetricValue(value))
    .map(({ date, value }) => [date, value]));
}

export function projectMetricPoints(project: PulseProjectDetail, channel: string, metric: string, tag: string, onlyToday = false) {
  for (const term of metricTerms(project, metric, tag)) {
    const points = metricPoints(project, channel, metric, term, onlyToday);
    if (points.size) return points;
  }
  return new Map<string, number>();
}

export function collectionDataDay(project: PulseProjectDetail, channel: string, timestamp: string, explicit?: string) {
  if (validDay(explicit)) return explicit;
  if (!dailyCollectionChannels.has(channel)) return undefined;
  const time = Date.parse(timestamp);
  if (!Number.isFinite(time)) return undefined;
  const explicitDay = project.recentFailures?.find((failure) => failure.channel === channel &&
    !failure.inferred && validDay(failure.dataDate) && Date.parse(failure.date ?? project.lastFailedAt ?? "") === time)?.dataDate ??
    project.collection?.find((state) => state.channel === channel && !state.inferred && validDay(state.lastFailureDataDate) &&
      Date.parse(state.lastFailure ?? "") === time)?.lastFailureDataDate;
  if (explicitDay) return explicitDay;
  const day = addDays(seoulDay(time), -1);
  if (validDay(project.collectStart) && day < project.collectStart ||
      validDay(project.collectEnd) && day > project.collectEnd) return undefined;
  return day;
}

export function collectionFailureDays(project: PulseProjectDetail, channel: string) {
  const days = new Set<string>();
  const states = project.collection?.filter((state) => state.channel === channel) ?? [];

  function record(timestamp: string, dataDate?: string, inferred?: boolean) {
    const day = collectionDataDay(project, channel, timestamp, dataDate);
    if (!day) return;

    // 구형 기록의 추정일은 이후 채널 성공과 해당 날짜의 값이 모두 있을 때 복구로 본다.
    const recovered = (inferred || !validDay(dataDate)) &&
      states.some(({ lastSuccess }) => Date.parse(lastSuccess ?? "") > Date.parse(timestamp)) &&
      project.series?.some(({ channel: id, metric, points }) => isDailyMetric(metric) &&
        collectionSource(id, metric) === channel &&
        points.some(({ date, value }) => date === day && validMetricValue(value)));
    if (!recovered) days.add(day);
  }

  for (const failure of project.recentFailures ?? []) {
    if (failure.channel === channel) record(failure.date ?? project.lastFailedAt ?? "", failure.dataDate, failure.inferred);
  }
  for (const state of states) {
    record(state.lastFailure ?? "", state.lastFailureDataDate, state.inferred);
  }
  return days;
}

export function periodOptions(project: PulseProjectDetail, tag: string) {
  const today = todayInSeoul();
  const dates = new Set<string>();
  const seen = new Set<string>();
  for (const { channel, metric } of project.series ?? []) {
    const key = channel + "/" + metric;
    if (seen.has(key)) continue;
    seen.add(key);
    for (const date of projectMetricPoints(project, channel, metric, tag).keys()) {
      dates.add(metric === "weekly_search_interest" ? addDays(date, 6) : date);
    }
  }
  const failedChannels = new Set([
    ...(project.recentFailures ?? []).map(({ channel }) => channel),
    ...(project.collection ?? []).map(({ channel }) => channel)
  ]);
  for (const channel of failedChannels) {
    for (const day of collectionFailureDays(project, channel)) dates.add(day);
  }
  const collecting = project.status === "수집 중" || project.status === "곧 종료";
  if (collecting) dates.add(addDays(today, -1));
  return [...dates].filter((date) => date < today).sort().reverse();
}

export function selectedInterest(project: PulseProjectDetail, tag: string, end?: string) {
  const reference = tagInterest(project, tag);
  const { start, end: baselineEnd } = reference;
  const dates = end ? weekEnding(end) : [];
  const points = projectMetricPoints(project, "naver", "daily_search_interest", tag);
  const baseline = start ? Array.from({ length: 84 }, (_, index) => points.get(addDays(start, index))) : [];
  const daily = dates.map((date) => points.get(date));
  const dailyPre = baseline.length && baseline.every((value) => value !== undefined) ? average(baseline) : undefined;
  const dailyPost = average(daily);
  const weekly = !!end && new Date(end).getUTCDay() === 0 && !!dates[0];
  const weeklyPost = weekly ? projectMetricPoints(project, "naver", "weekly_search_interest", tag).get(dates[0]) : undefined;
  const useWeekly = (dailyPre === undefined || dailyPost === undefined) && weeklyPost !== undefined;
  const pre = useWeekly ? reference.pre : dailyPre;
  const post = useWeekly ? weeklyPost : dailyPost;
  return {
    start, end: baselineEnd, postStart: dates[0], postEnd: end, pre, post, useWeekly,
    days: daily.filter((value) => value !== undefined).length,
    value: pre && post !== undefined ? post / pre : undefined,
    reason: pre === 0 ? "공개 전 평균이 0점입니다." : pre === undefined ? "같은 척도의 공개 전 12주 자료가 부족합니다." :
      post === undefined ? "선택 기간의 검색 관심 자료가 없습니다." : undefined
  };
}

export function selectedInterestExplanation(result: ReturnType<typeof selectedInterest>) {
  return "선택 7일 " + (result.useWeekly ? "주간 지수 " : "일평균 ") + numeric(result.post) + "점 (" +
    span(result.postStart, result.postEnd) + (result.useWeekly ? "" : ", " + result.days + "일 집계") +
    ") ÷ 공개 전 12주 평균 " + numeric(result.pre) + "점 (" + span(result.start, result.end) + ")" +
    (result.reason ? " · " + result.reason : "");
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
  const period = { start, end };
  const baseline = Array.from({ length: 12 }, (_, index) => points.get(addDays(start, index * 7)));
  const today = todayInSeoul();
  const after = Array.from({ length: 4 }, (_, index) => addDays(monday, index * 7))
    .filter((week) => addDays(week, 6) < today)
    .flatMap((week) => {
      const value = points.get(week);
      return value === undefined ? [] : [{ week, value }];
    });
  const post = average(after.map(({ value }) => value));
  const weeks = after.length;
  const lastWeek = after.at(-1)?.week;
  const postPeriod = { postStart: after[0]?.week, postEnd: lastWeek ? addDays(lastWeek, 6) : undefined };
  const pre = baseline.every((value) => value !== undefined) ? average(baseline) : undefined;
  if (pre === undefined) return { ...period, ...postPeriod, post, weeks, reason: "첫 공개 전 12주의 검색 관심 자료가 충분하지 않습니다." };
  if (!pre) return { ...period, ...postPeriod, pre, post, weeks, reason: "첫 공개 전 평균이 0이라 나눌 수 없습니다." };
  if (post === undefined) return { ...period, ...postPeriod, pre, reason: "첫 공개 이후 완료된 주간 자료가 없습니다." };
  return { ...period, ...postPeriod, pre, post, weeks, value: post / pre };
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
