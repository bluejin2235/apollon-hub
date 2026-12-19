import type { SupabaseClient } from "@supabase/supabase-js";

export const SICK_YEAR_LIMIT = 60;

export function exceedsSickYearLimit(kind: string, accumulated: number, days: number) {
  return kind === "sick_other" && accumulated + days > SICK_YEAR_LIMIT;
}

export async function loadSickYear(admin: SupabaseClient, userId: string, year: string) {
  const { data, error } = await admin.from("leave_requests").select("id, days, sick_days, sick_approved_at")
    .eq("user_id", userId).eq("leave_type", "sick_other").in("status", ["confirmed", "requested"])
    .gte("start_on", `${year}-01-01`).lte("start_on", `${year}-12-31`);
  if (error) throw error;
  return new Map(data.map((row) => [String(row.id), Number(row.sick_approved_at ? row.sick_days ?? row.days : row.days)]));
}

export function accumulatedSickDays(rows: ReadonlyMap<string, number>, exceptId?: string) {
  let total = 0;
  for (const [id, days] of rows) {
    if (id !== exceptId) total += days;
  }
  return total;
}
