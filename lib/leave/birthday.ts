import { addDays } from "./calc";
import { businessDayOnOrBefore, isLeaveOffDay } from "./rules";

export const AUTO_BIRTHDAY_REASON = "자동 등록";

/** 그 해 생일(월·일) → 규칙 날짜. 2월 29일처럼 없는 날은 그 달 마지막 날로 본다. */
export function birthdayOn(year: number, month: number, day: number): string {
  const last = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const dd = Math.min(day, last);
  return `${year}-${String(month).padStart(2, "0")}-${String(dd).padStart(2, "0")}`;
}

export function birthdayRuleDate(year: number, month: number, day: number, holidays: ReadonlySet<string>): string {
  return businessDayOnOrBefore(birthdayOn(year, month, day), holidays);
}

export function effectiveBirthdayDates<T extends { leave_type: string; reason: string | null; start_on: string; end_on: string }>(
  row: T, holidays: ReadonlySet<string>
): T {
  if (row.leave_type !== "birthday_half" || row.reason !== AUTO_BIRTHDAY_REASON) return row;
  const date = businessDayOnOrBefore(row.start_on, holidays);
  return { ...row, start_on: date, end_on: date };
}

export function birthdaySearchEnd(end: string, holidays: ReadonlySet<string>): string {
  let next = addDays(end, 1);
  while (isLeaveOffDay(next, holidays)) next = addDays(next, 1);
  return addDays(next, -1);
}

export function upcomingBirthday(asOf: string, month: number, day: number, holidays: ReadonlySet<string>) {
  const currentYear = Number(asOf.slice(0, 4));
  const year = birthdayOn(currentYear, month, day) < asOf ? currentYear + 1 : currentYear;
  return { startOn: birthdayRuleDate(year, month, day, holidays), eventOn: birthdayOn(year, month, day) };
}

export function staffBirthday(staff: { birthday_month?: number | null; birthday_day?: number | null; birth_date?: string | null } | null) {
  if (!staff) return null;
  const month = staff.birthday_month ?? Number(staff.birth_date?.slice(5, 7));
  const day = staff.birthday_day ?? Number(staff.birth_date?.slice(8, 10));
  return month >= 1 && month <= 12 && day >= 1 && day <= 31 ? { month, day } : null;
}

export const birthdayLabel = (mmdd: string): string => `${+mmdd.slice(0, 2)}월 ${+mmdd.slice(3, 5)}일`;
