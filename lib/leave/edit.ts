import type { SupabaseClient } from "@supabase/supabase-js";

export const activeLeaveStatus = (status: string) => status === "confirmed" || status === "requested";
export const activeWeekendStatus = (status: string) => ["requested", "approved", "reported", "done"].includes(status);
export const canRequestChange = (status: string | undefined, weekend: boolean) =>
  weekend ? status === "approved" || status === "reported" || status === "done" : status === "confirmed";

export function validLeaveDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith("0000-")) return false;
  const date = new Date(value + "T00:00:00Z");
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export function changeRequestUnavailable(error: { code?: string } | null | undefined) {
  return error?.code === "42P01" || error?.code === "PGRST205";
}

/** 내 기록에 가장 최근 수정 요청의 처리 상태와 반려 사유를 표시한다. */
export async function loadOwnChangeResults(admin: SupabaseClient, userId: string, key: "request_id" | "weekend_id", ids: string[]) {
  const results = new Map<string, { change_requested: boolean; change_reject_note: string | null }>();
  if (!ids.length) return { results, error: null };
  const { data, error } = await admin.from("leave_change_requests").select(key + ", status, result, result_note")
    .eq("user_id", userId).in(key, ids).order("created_at", { ascending: false }).order("id", { ascending: false })
    .returns<(Partial<Record<typeof key, string>> & { status: string; result: string | null; result_note: string | null })[]>();
  for (const row of data ?? []) {
    const id = row[key];
    if (id && (!results.has(id) || row.status === "open")) {
      results.set(id, { change_requested: row.status === "open", change_reject_note: row.result === "rejected" ? row.result_note : null });
    }
  }
  return { results, error };
}
