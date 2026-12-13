export const MENSTRUAL_PORTIONS = { full: "종일", am: "오전", pm: "오후" } as const;
export type MenstrualPortion = keyof typeof MENSTRUAL_PORTIONS;
export const MENSTRUAL_LIMIT = "생리 휴가는 한 달에 한 번만 쓸 수 있습니다.";
export const MENSTRUAL_PAST_DATE = "지난 날짜는 신청할 수 없습니다.";

export function isMenstrualPortion(value: unknown): value is MenstrualPortion {
  return value === "full" || value === "am" || value === "pm";
}

export function isMenstrualDate(value: string): boolean {
  if (!/^[1-9]\d{3}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value + "T00:00:00Z");
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}
