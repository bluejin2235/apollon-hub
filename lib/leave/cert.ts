import type { SupabaseClient } from "@supabase/supabase-js";

export const CERT_BUCKET = "leave-sick-cert";

/** 저장소에 그 파일이 실제로 있는지 (경로만 맞는 가짜 연결 방지) */
export async function certObjectExists(admin: SupabaseClient, path: string): Promise<boolean> {
  const i = path.lastIndexOf("/");
  const { data, error } = await admin.storage.from(CERT_BUCKET).list(path.slice(0, i), { search: path.slice(i + 1), limit: 5 });
  return !error && !!data && data.some((f) => f.name === path.slice(i + 1));
}