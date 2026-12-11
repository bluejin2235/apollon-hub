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
  const failedDays = collectionFailureDays(project, collectionSource(channel, metric), metric, term);
  const daily = isDailyMetric(metric);
  return new Map((project.series ?? [])
    .filter((entry) => entry.channel === channel && entry.metric === metric && tagName(entry.term ?? "") === term)
    .flatMap(({ points }) => points)
    .filter(({ date, value }) => validDay(date) && (onlyToday ? date === today : date < today) &&
      !(daily ? failedDays.has(date) : failedDays.get(date)?.inferred === false) && validMetricValue(value))
    .map(({ date, value }) => [date, value]));
}

export function projectMetricPoints(project: PulseProjectDetail, channel: string, metric: string, tag: string, onlyToday = false) {
  for (const term of metricTerms(project, metric, tag)) {
    const points = metricPoints(project, channel, metric, term, onlyToday);
    if (points.size) return points;
  }
  return new Map<string, number>();
}

export function inferredMetricGaps(project: PulseProjectDetail, channel: string, metric: string, tag: string) {
  return new Set(metricTerms(project, metric, tag).flatMap((term) => {
    const failures = collectionFailureDays(project, collectionSource(channel, metric), metric, term);
    return (project.series ?? [])
      .filter((entry) => entry.channel === channel && entry.metric === metric && tagName(entry.term ?? "") === term)
      .flatMap(({ points }) => points)
      .filter(({ date, value }) => failures.get(date)?.inferred && validMetricValue(value))
      .map(({ date }) => date);
  }));
}

export function collectionDataDay(project: PulseProjectDetail, channel: string, timestamp: string, explicit?: string) {
  if (validDay(explicit)) return explicit;
  const time = Date.parse(timestamp);
  if (!Number.isFinite(time)) return undefined;
  const explicitDay = explicitFailureDay(project, channel, time);
  if (explicitDay) return explicitDay;
  return inferredFailureDay(project, channel, time);
}

function inferredFailureDay(project: PulseProjectDetail, channel: string, time: number) {
  if (!Number.isFinite(time) || !dailyCollectionChannels.has(channel)) return undefined;
  const day = addDays(seoulDay(time), -1);
  if (validDay(project.collectStart) && day < project.collectStart ||
      validDay(project.collectEnd) && day > project.collectEnd) return undefined;
  return day;
}

function explicitFailureDay(project: PulseProjectDetail, channel: string, time: number, metric?: string, term?: string) {
  return project.recentFailures?.find((failure) => failure.channel === channel &&
    (!metric || !failure.metric || failure.metric === metric) &&
    matchesFailureTerm(failure.term, term) &&
    !failure.inferred && validDay(failure.dataDate) && Date.parse(failure.date ?? project.lastFailedAt ?? "") === time)?.dataDate ??
    project.collection?.find((state) => state.channel === channel && !state.inferred && validDay(state.lastFailureDataDate) &&
      Date.parse(state.lastFailure ?? "") === time)?.lastFailureDataDate;
}

function matchesFailureTerm(failedTerm?: string, term?: string) {
  const scopedTerm = tagName(failedTerm ?? "");
  return term === undefined || !scopedTerm || scopedTerm === term;
}

export function collectionFailureDays(project: PulseProjectDetail, channel: string, metric?: string, term?: string) {
  const days = new Map<string, { inferred: boolean; status?: string }>();
  const states = project.collection?.filter((state) => state.channel === channel) ?? [];
  const failures = project.recentFailures?.filter((failure) => failure.channel === channel) ?? [];
  const recentSuccesses = project.recentSuccesses?.filter((success) => success.channel === channel) ?? [];
  const successes = new Map<number, string | undefined>();
  for (const success of [
    ...states.map(({ lastSuccess, lastSuccessDataDate }) => ({ date: lastSuccess ?? "", dataDate: lastSuccessDataDate })),
    ...recentSuccesses.filter((success) => !metric || !success.metric || success.metric === metric)
  ]) {
    const at = Date.parse(success.date);
    if (Number.isFinite(at)) successes.set(at, success.dataDate ?? successes.get(at));
  }

  function record(timestamp: string, dataDate?: string, inferred?: boolean, status?: string, failedMetric?: string, failedTerm?: string) {
    const time = Date.parse(timestamp);
    const explicit = !inferred && validDay(dataDate) ? dataDate : explicitFailureDay(project, channel, time, failedMetric ?? metric, failedTerm ?? term);
    const day = explicit ?? inferredFailureDay(project, channel, time);
    if (!day) return;

    // 명시된 자료일은 이후 같은 채널 성공 기록의 자료일이 일치할 때만 복구한다.
    // 구형 기록은 해당 일자의 값에 이후 같은 채널 성공 실행의 수집 시각이 있어야 복구한다.
    // 다음 날 정상 수집이나 기존 값의 존재만 확인되면 추정일을 빈칸으로 둔다.
    const recovered = (!failedTerm && failedMetric && recentSuccesses.some((success) => success.metric === failedMetric &&
      success.dataDate === day && Date.parse(success.date) > time)) || [...successes].some(([at, successDay]) => {
      if (!(at > time)) return false;
      if (explicit && !failedMetric) return successDay === explicit;
      if (validDay(successDay) && successDay !== day) return false;
      return project.series?.some(({ channel: id, metric: pointMetric, term: pointTerm, points }) =>
        (failedMetric ? pointMetric === failedMetric : isDailyMetric(pointMetric)) &&
        collectionSource(id, pointMetric) === channel && matchesFailureTerm(failedTerm, tagName(pointTerm ?? "")) &&
        points.some(({ date, value, collectedAt }) =>
          date === day && validMetricValue(value) && !!collectedAt?.includes("T") && Date.parse(collectedAt) === at));
    });
    if (recovered) return;
    const previous = days.get(day);
    days.set(day, { inferred: !explicit && (previous?.inferred ?? true), status: status ?? previous?.status });
  }

  for (const failure of failures) {
    if (metric && failure.metric && failure.metric !== metric) continue;
    const failedTerm = tagName(failure.term ?? "") || undefined;
    if (!matchesFailureTerm(failedTerm, term)) continue;
    record(failure.date ?? project.lastFailedAt ?? "", failure.dataDate, failure.inferred, failure.status, failure.metric, failedTerm);
  }
  for (const state of states) {
    if (failures.some((failure) => failure.metric &&
      Date.parse(failure.date ?? project.lastFailedAt ?? "") === Date.parse(state.lastFailure ?? "") &&
      (!state.lastFailureDataDate || !failure.dataDate || failure.dataDate === state.lastFailureDataDate))) continue;
    record(state.lastFailure ?? "", state.lastFailureDataDate, state.inferred);
  }
  return days;
}

export function periodOptions(project: PulseProjectDetail, tag: string, baselineDates: Iterable<string> = []) {
  const today = todayInSeoul();
  const dates = new Set(baselineDates);
  const seen = new Set<string>();
  for (const { channel, metric } of project.series ?? []) {
    if (metric === "daily_baseline_interest") continue;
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
    for (const day of collectionFailureDays(project, channel).keys()) dates.add(day);
  }
  const collecting = project.status === "수집 중" || project.status === "곧 종료";
  if (collecting) dates.add(addDays(today, -1));
  return [...dates].filter((date) => date < today).sort().reverse();
}

export function latestPeriodPoint(points: Map<string, number>, dates: string[]) {
  const date = dates.findLast((day) => points.has(day));
  return { date, value: date ? points.get(date) : undefined };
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
  start?: string; end?: string; pre?: number; post?: number; weeks?: number; postWeekDates?: string[]; postStart?: string; postEnd?: string; value?: number; reason?: string;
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
  const postPeriod = {
    postStart: after[0]?.week, postEnd: lastWeek ? addDays(lastWeek, 6) : undefined,
    postWeekDates: after.map(({ week }) => week)
  };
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
