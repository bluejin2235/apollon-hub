import { addDays } from "./calc";

export const MENSTRUAL_PORTIONS = { full: "종일", am: "오전", pm: "오후" } as const;
export type MenstrualPortion = keyof typeof MENSTRUAL_PORTIONS;
export const MENSTRUAL_LIMIT = "보건 휴가는 한 달에 한 번만 쓸 수 있습니다.";
export const MENSTRUAL_DATE_RANGE = "보건 휴가는 오늘 또는 내일만 신청할 수 있습니다.";

export function isMenstrualDateAllowed(date: string, today: string): boolean {
  return date === today || date === addDays(today, 1);
}

export function isMenstrualPortion(value: unknown): value is MenstrualPortion {
  return value === "full" || value === "am" || value === "pm";
}
