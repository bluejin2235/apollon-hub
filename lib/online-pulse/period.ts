import { tagName } from "./tags";
import type { PulseProjectDetail } from "./types";

export const addDays = (date: string, offset: number) =>
  new Date(Date.parse(date) + offset * 86400000).toISOString().slice(0, 10);
export const validDay = (value: unknown): value is string =>
  typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) &&
  Number.isFinite(Date.parse(value)) && addDays(value, 0) === value;
const seoulDay = (timestamp: number) => new Date(timestamp + 9 * 3600000).toISOString().slice(0, 10);
export const todayInSeoul = () => seoulDay(Date.now());
export const weekEnding = (end: string) => Array.from({ length: 7 }, (_, index) => addDays(end, index - 6));

export function metricPoints(project: PulseProjectDetail, channel: string, metric: string, term = "") {
  const today = todayInSeoul();
  const failed = Date.parse(project.lastFailedAt ?? "");
  // 실패가 기록된 채널은 실패한 날 값을 빈칸으로 둔다. 다른 채널의 뒤늦은 수집 성공(lastCollectedAt)이 이 채널의 실패를 가리지 않는다.
  const failedDay = Number.isFinite(failed) && project.recentFailures?.some((entry) => entry.channel === channel) ? seoulDay(failed) : undefined;
  return new Map((project.series ?? [])
    .filter((entry) => entry.channel === channel && entry.metric === metric && tagName(entry.term ?? "") === term)
    .flatMap(({ points }) => points)
    .filter(({ date, value }) => validDay(date) && date < today && date !== failedDay && Number.isFinite(value) && value >= 0)
    .map(({ date, value }) => [date, value]));
}

export function sum(values: (number | undefined)[]) {
  const present = values.filter((value) => value !== undefined);
  return present.length ? present.reduce((total, value) => total + value, 0) : undefined;
}

export function average(values: (number | undefined)[]) {
  const present = values.filter((value) => value !== undefined);
  return present.length ? present.reduce((total, value) => total + value, 0) / present.length : undefined;
}
