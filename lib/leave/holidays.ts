import { businessDayOnOrBefore } from "./rules";

export const FOUNDATION_DAY_LABEL = "창립기념일";
export const FOUNDATION_DAY_KIND = "foundation";

type Holiday = { holiday_on: string; label: string | null; days: number; kind: string | null };

export function withFoundationDays(rows: readonly Holiday[], firstYear: number, lastYear: number): Holiday[] {
  const byDate = new Map(rows.filter((row) => row.label?.trim() !== FOUNDATION_DAY_LABEL)
    .map((row) => [row.holiday_on, row]));
  const holidays = new Set(byDate.keys());
  for (let year = firstYear; year <= lastYear; year++) {
    const date = businessDayOnOrBefore(`${year}-06-11`, holidays);
    byDate.set(date, { holiday_on: date, label: FOUNDATION_DAY_LABEL, kind: FOUNDATION_DAY_KIND, days: 0 });
  }
  return [...byDate.values()].sort((a, b) => a.holiday_on.localeCompare(b.holiday_on));
}
