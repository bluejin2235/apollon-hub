import { addDays } from "./calc";
import { isWeekend, requestDays, validLeaveRange } from "./rules";

type RecordDates = { status?: string; kind: string; startOn: string; endOn: string; days: number | null };

export function annualPhase(item: RecordDates, today: string) {
  if (item.status !== undefined && item.status !== "confirmed") return null;
  if (!["annual", "half_am", "half_pm"].includes(item.kind)) return null;
  return item.startOn > today ? "before" : item.endOn < today ? "ended" : "ongoing";
}

export function annualRecord(row: { status?: string; leave_type: string; start_on: string; end_on: string; days: unknown }) {
  return { status: row.status, kind: row.leave_type, startOn: row.start_on, endOn: row.end_on, days: Number(row.days) };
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

// 저장된 총량만 있는 과거 자료는 기존 근무일에 먼저 배분한다.
// 새 휴일로 빠진 미래분은 과거나 첫날에 몰아넣지 않는다.
export function annualUses(start: string, end: string, days: number, first: number, holidays: ReadonlySet<string>, today: string) {
  const uses: { date: string; days: number }[] = [];
  const pastHolidays: typeof uses = [];
  let remaining = days;
  let futureHolidays = 0;
  for (let date = start; date <= end; date = addDays(date, 1)) {
    if (isWeekend(date)) continue;
    const amount = date === start ? first : 1;
    if (holidays.has(date)) {
      if (date <= today) pastHolidays.push({ date, days: amount });
      else futureHolidays += amount;
      continue;
    }
    const used = date <= today ? Math.min(amount, remaining) : amount;
    if (used > 0) uses.push({ date, days: used });
    remaining -= used;
  }
  // 과거와 미래에 모두 휴일이 있다면 미래 차감분을 과거 휴일로 옮기지 않는다.
  remaining -= futureHolidays;
  for (const day of pastHolidays) {
    if (remaining <= 0) break;
    const used = Math.min(remaining, day.days);
    uses.push({ date: day.date, days: used });
    remaining -= used;
  }
  return uses.sort((a, b) => a.date.localeCompare(b.date));
}

export function ongoingEdit(item: RecordDates, today: string, next: Omit<RecordDates, "days">, holidays: Set<string>) {
  const { startOn, endOn, days } = item;
  const locked = usedNotice(startOn, today);
  if (next.startOn !== startOn || next.kind !== item.kind) return { error: "진행 중인 연차의 시작일과 종류는 바꿀 수 없습니다." };
  if (next.endOn && next.endOn < today) return { error: locked };
  if (!validLeaveRange(startOn, next.endOn) || !days || !Number.isFinite(days)) return { error: "끝나는 날을 확인해 주세요. 신청 기간은 400일 이하여야 합니다." };
  const used = annualUses(startOn, endOn, days, firstDayAmount(item.kind, days), holidays, today)
    .reduce((sum, day) => day.date <= today ? sum + day.days : sum, 0);
  const total = used + (requestDays("annual", addDays(today, 1), next.endOn, holidays) ?? 0);
  if (total <= 0) return { error: locked };
  return { days: total, delta: total - days, used };
}
