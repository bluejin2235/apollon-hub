import type { SupabaseClient } from "@supabase/supabase-js";

/** 허브 계정 이름표 (id → 이름) */
export async function nameMap(admin: SupabaseClient, ids: string[]): Promise<Map<string, string>> {
  const uniq = Array.from(new Set(ids.filter(Boolean)));
  if (uniq.length === 0) return new Map();
  const { data } = await admin.from("profiles").select("id, name").in("id", uniq);
  return new Map((data ?? []).map((p) => [String(p.id), String(p.name ?? "")]));
}
