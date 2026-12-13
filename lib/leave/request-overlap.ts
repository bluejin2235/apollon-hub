import type { SupabaseClient } from "@supabase/supabase-js";

export function findLeaveOverlap(admin: SupabaseClient, userId: string, startOn: string, endOn: string) {
  return admin.from("leave_requests").select("id").eq("user_id", userId)
    .in("status", ["confirmed", "requested"]).lte("start_on", endOn).gte("end_on", startOn).limit(1);
}
