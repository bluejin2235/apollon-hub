import { addDays } from "./calc";
import { validLeaveDate } from "./edit";
import { firstDayAmount, lockedEnd, ongoingEdit } from "./in-progress-edit";
import { isHealthCheck, isLeaveOffDay, validLeaveRange, requestDays, type LeaveType } from "./rules";

export type ChangeResult = "changed" | "cancelled" | "rejected";
export type ChangeHalf = "am" | "pm" | "full";
export type ChangeTarget = {
  requestKind: "change" | "cancel" | null;
  newStartOn: string | null;
  newEndOn: string | null;
  newHalf: ChangeHalf | null;
};

export const CHANGE_DATE_COLUMNS = ["request_kind", "new_start_on", "new_end_on", "new_half"];
export const CHANGE_HALF_LABEL = { am: "오전", pm: "오후", full: "종일" };

export function changeHalfFor(type: string, portion?: unknown): ChangeHalf | null {
  if (type === "half_am" || type === "health_am") return "am";
  if (type === "half_pm" || type === "birthday_half" || type === "health_pm") return "pm";
  if (type === "menstrual") return portion === "pm" || portion === "full" ? portion : "am";
  return null;
}

export function canChangeHalf(type: string) {
  return type === "half_am" || type === "half_pm" || type === "menstrual" || isHealthCheck(type);
}

export function extendedHalf(kind: string, start: string, end: string) {
  return (kind === "half_am" || kind === "half_pm") && start < end;
}

export function validateChangeDates(type: string, start: string, end: string, half: unknown, allowRange = false) {
  return validLeaveRange(start, end) &&
    (!(type === "weekend" || changeHalfFor(type)) || start === end || (allowRange && extendedHalf(type, start, end))) &&
    (half == null || (canChangeHalf(type) && (half === "am" || half === "pm" || (type === "menstrual" && half === "full"))) ||
      (type === "birthday_half" && half === "pm"));
}

// 날짜 칸 추가 전에도 사유 첫 줄에서 변경 내용과 취소 여부를 복원한다.
const FALLBACK = /^\[취소 요청\]\n|^\[바꿀 날짜 (\d{4}-\d{2}-\d{2}) ~ (\d{4}-\d{2}-\d{2})(?: · (오전|오후|종일))?\]\n/;

export function changeReasonWithDates(reason: string, target: ChangeTarget) {
  const half = target.newHalf ? " · " + CHANGE_HALF_LABEL[target.newHalf] : "";
  return target.requestKind === "cancel" ? "[취소 요청]\n" + reason
    : `[바꿀 날짜 ${target.newStartOn} ~ ${target.newEndOn}${half}]\n${reason}`;
}

export function readChangeTarget(row: Record<string, unknown>): ChangeTarget & { reason: string } {
  const reason = typeof row.reason === "string" ? row.reason : "";
  const legacy = row.request_kind == null ? FALLBACK.exec(reason) : null;
  const start = row.new_start_on ?? legacy?.[1];
  const end = row.new_end_on ?? legacy?.[2];
  const half = row.new_half ?? Object.entries(CHANGE_HALF_LABEL).find(([, label]) => label === legacy?.[3])?.[0];
  return {
    requestKind: row.request_kind === "cancel" || (legacy && !legacy[1]) ? "cancel"
      : row.request_kind === "change" || legacy ? "change" : null,
    newStartOn: typeof start === "string" && validLeaveDate(start) ? start : null,
    newEndOn: typeof end === "string" && validLeaveDate(end) ? end : null,
    newHalf: half === "am" || half === "pm" || half === "full" ? half : null,
    reason: legacy ? reason.slice(legacy[0].length) : reason
  };
}

export function changeDays(item: { kind: string; startOn: string; endOn: string; days: number },
  next: { kind: string; startOn: string; endOn: string }, holidays: Set<string>, today: string,
  requestedAt?: string, weekdaysOnly = false) {
  const through = lockedEnd(item, today, requestedAt);
  if (through) return ongoingEdit(item, through, next, holidays).days ?? null;
  if (item.startOn < item.endOn && ((extendedHalf(item.kind, item.startOn, item.endOn) &&
      (next.kind === "half_am" || next.kind === "half_pm")) ||
      (item.kind === "annual" && next.kind === "annual" && firstDayAmount(item.kind, item.days) < 1))) {
    if (isLeaveOffDay(next.startOn, holidays)) return null;
    const days = requestDays("annual", next.startOn, next.endOn, holidays);
    return days == null ? null : days - 1 + firstDayAmount(item.kind, item.days);
  }
  return requestDays(next.kind as LeaveType, next.startOn, next.endOn, holidays, { weekdaysOnly });
}

export function shiftChangeEnd(originalStart: string, originalEnd: string, start: string) {
  const span = (Date.parse(originalEnd) - Date.parse(originalStart)) / 86400000;
  return validLeaveDate(start) && span > 0 ? addDays(start, span) : start;
}
