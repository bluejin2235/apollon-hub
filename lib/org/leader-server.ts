import type { SupabaseClient } from "@supabase/supabase-js";
import { leaderLabel } from "@/lib/org/leader";

/**
 * 저장할 직책·소속으로 「리더 여부」를 계산한다 (직책이 곧 리더, 체크 칸 없음).
 * title / unitId 를 넘기지 않으면(undefined) 지금 DB 에 저장된 값을 쓴다. 조회가 실패하면 null(바꾸지 않음).
 */
export async function computeIsLeader(
  svc: SupabaseClient,
  userId: string,
  next: { title?: string | null; unitId?: string | null }
): Promise<boolean | null> {
  let title = next.title;
  let unitId = next.unitId;
  if (title === undefined || unitId === undefined) {
    const stored = await svc.from("profiles").select("job_title, org_unit_id").eq("id", userId).maybeSingle();
    if (stored.error) return null;
    if (title === undefined) title = (stored.data?.job_title as string | null | undefined) ?? null;
    if (unitId === undefined) unitId = (stored.data?.org_unit_id as string | null | undefined) ?? null;
  }
  if (!unitId) return false;
  const units = await svc.from("org_units").select("id, parent_id");
  if (units.error) return null;
  return leaderLabel({ job_title: title ?? null, org_unit_id: unitId }, (units.data ?? []) as { id: string; parent_id: string | null }[]) !== null;
}
