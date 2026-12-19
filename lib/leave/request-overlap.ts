import { loadLedgerHolidays } from "./ledger-db";
import { birthdaySearchEnd, effectiveBirthdayDates } from "./birthday";
import type { SupabaseClient } from "@supabase/supabase-js";

export async function findLeaveOverlap(admin: SupabaseClient, userId: string, startOn: string, endOn: string, exceptId?: string, holidays?: ReadonlySet<string>) {
  if (!holidays) {
    const result = await loadLedgerHolidays(admin);
    if (result.error) return result;
    holidays = new Set(result.data.map((row) => row.holiday_on));
  }
  const query = admin.from("leave_requests").select("id, leave_type, reason, start_on, end_on").eq("user_id", userId)
    .in("status", ["confirmed", "requested"]).lte("start_on", birthdaySearchEnd(endOn, holidays)).gte("end_on", startOn);
  if (exceptId) query.neq("id", exceptId);
  const result = await query;
  if (result.error) return result;
  return {
    error: null,
    data: result.data.map((row) => effectiveBirthdayDates(row, holidays))
      .filter((row) => row.start_on <= endOn && row.end_on >= startOn)
  };
}
