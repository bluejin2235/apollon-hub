import { addDays } from "./calc";
import { requestDays, validLeaveRange } from "./rules";

type RecordDates = { kind: string; startOn: string; endOn: string; days: number | null };

export function annualPhase(item: RecordDates, today: string) {
  if (!["annual", "half_am", "half_pm"].includes(item.kind)) return null;
  return item.startOn > today ? "before" : item.endOn < today ? "ended" : "ongoing";
}

export function annualRecord(row: { leave_type: string; start_on: string; end_on: string; days: unknown }) {
  return { kind: row.leave_type, startOn: row.start_on, endOn: row.end_on, days: Number(row.days) };
}

// 승인이 늦어져도 접수 당시 진행 중이던 연차의 사용분은 잠근다.
export function lockedEnd(item: RecordDates, today: string, requestedAt?: string) {
  const phase = annualPhase(item, today);
  if (phase === "ongoing") return today;
  if (phase !== "ended" || !requestedAt) return null;
  const submitted = new Date(Date.parse(requestedAt) + 9 * 3600_000);
  return Number.isFinite(submitted.getTime()) && annualPhase(item, submitted.toISOString().slice(0, 10)) === "ongoing" ? item.endOn : null;
}

export function editDates(item: RecordDates, today: string, end: string) {
  const dates = [...new Set([item.startOn, today, item.endOn, end].filter(Boolean))].sort();
  const nextDay = addDays(item.endOn, 1);
  if (dates.length < 4 && !dates.includes(nextDay) && nextDay <= addDays(item.startOn, 399)) dates.push(nextDay);
  return dates;
}

export const monthDay = (date: string) => date.slice(5).replace("-", "/");

export function usedNotice(start: string, today: string) {
  const range = monthDay(start) + (start === today ? "" : "~" + monthDay(today));
  return `이미 쓴 날(${range})은 줄일 수 없습니다.`;
}

// 시간 단위 원본에는 날짜별 내역이 없으므로 첫날의 소수 일수를 유지한다.
export function firstDayAmount(kind: string, days: number) {
  if (kind === "half_am" || kind === "half_pm") return 0.5;
  return kind === "annual" ? days % 1 || 1 : 1;
}

// 기존 일수에 바뀐 구간만 더하거나 뺀다. 첫날 반차와 저장된 시간 단위는 그대로 둔다.
export function ongoingEdit(item: RecordDates, today: string, next: Omit<RecordDates, "days">, holidays: Set<string>) {
  const { startOn, endOn, days } = item;
  const locked = usedNotice(startOn, today);
  if (next.startOn !== startOn || next.kind !== item.kind) return { error: "진행 중인 연차의 시작일과 종류는 바꿀 수 없습니다." };
  if (next.endOn && next.endOn < today) return { error: locked };
  if (!validLeaveRange(startOn, next.endOn) || !days || !Number.isFinite(days)) return { error: "끝나는 날을 확인해 주세요. 신청 기간은 400일 이하여야 합니다." };
  const count = (from: string, to: string) => requestDays("annual", addDays(from, 1), to, holidays) ?? 0;
  const extending = next.endOn > endOn;
  const first = firstDayAmount(item.kind, days);
  const used = Math.min(days, Math.max(days - count(today, endOn),
    (requestDays("annual", startOn, startOn, holidays) ? first : 0) + count(startOn, today)));
  const total = extending ? days + count(endOn, next.endOn) : Math.max(used, days - count(next.endOn, endOn));
  if (total <= 0) return { error: locked };
  return { days: total, delta: total - days, used };
}
