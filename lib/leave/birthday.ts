// 생일 반차 규칙 (순서도 3): 생일 당일 오후. 생일이 휴무일(주말·공휴일·전사연휴)이면 직전 근무일 오후.
import { addDays } from "./calc";
import { isWeekend } from "./rules";

/** 그 해 생일(월·일) → 규칙 날짜. 2월 29일처럼 없는 날은 그 달 마지막 날로 본다. */
export function birthdayRuleDate(year: number, month: number, day: number, holidays: Set<string>): string {
  const last = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const dd = Math.min(day, last);
  let d = `${year}-${String(month).padStart(2, "0")}-${String(dd).padStart(2, "0")}`;
  for (let g = 0; g < 14 && (isWeekend(d) || holidays.has(d)); g++) d = addDays(d, -1);
  return d;
}

export const birthdayLabel = (mmdd: string): string => `${+mmdd.slice(0, 2)}월 ${+mmdd.slice(3, 5)}일`;
