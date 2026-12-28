// 건강검진 반차는 1년에 한 번만 (블루진 12-28 「건강검진은 1년에 한 번만 할 수 있도록 하면 돼. 나한테 승인받을 필요 없고.」)
// 「1년」 = 사용 날짜가 속한 달력 해. 확정 · 접수 건만 세고 취소 · 반려는 세지 않는다. DB 제약 없이 코드에서 센다.
import type { SupabaseClient } from "@supabase/supabase-js";
import { HEALTH_CHECK_TYPES } from "@/lib/leave/rules";

export type HealthCheckUse = { id: string; startOn: string; createdAt: string };

const md = (date: string) => `${Number(date.slice(5, 7))}월 ${Number(date.slice(8, 10))}일`;
export const healthCheckLimitMessage = (usedOn: string) =>
  `${usedOn.slice(0, 4)}년 건강검진 반차는 이미 신청했습니다 (${md(usedOn)}). 건강검진 반차는 1년에 한 번만 쓸 수 있습니다.`;

/** from 이 속한 해부터의 건강검진 반차(확정 · 접수). 실패하면 null */
export async function healthCheckUses(admin: SupabaseClient, userId: string, from: string): Promise<HealthCheckUse[] | null> {
  const { data, error } = await admin.from("leave_requests").select("id, start_on, created_at")
    .eq("user_id", userId).in("leave_type", [...HEALTH_CHECK_TYPES]).in("status", ["confirmed", "requested"])
    .gte("start_on", from.slice(0, 4) + "-01-01");
  if (error || !data) return null;
  return data.map((row) => ({ id: String(row.id), startOn: String(row.start_on), createdAt: String(row.created_at ?? "") }))
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));
}

/** 그 날짜와 같은 해에 이미 있는 건강검진 반차 (exceptId = 수정 중인 자기 자신). 없으면 undefined, 확인 실패면 null */
export async function healthCheckUsedInYear(admin: SupabaseClient, userId: string, date: string, exceptId?: string): Promise<HealthCheckUse | undefined | null> {
  const uses = await healthCheckUses(admin, userId, date);
  if (!uses) return null;
  return uses.find((use) => use.startOn.slice(0, 4) === date.slice(0, 4) && use.id !== exceptId);
}

/** 화면 안내용: 해 → 이미 쓴 날짜 */
export async function healthCheckUsedYears(admin: SupabaseClient, userId: string, today: string): Promise<Record<string, string> | null> {
  const uses = await healthCheckUses(admin, userId, today);
  if (!uses) return null;
  const used: Record<string, string> = {};
  for (const use of uses) used[use.startOn.slice(0, 4)] ??= use.startOn;
  return used;
}
