import type { SupabaseClient, User } from "@supabase/supabase-js";
import { isLeaveCeo, isYangJinyoung } from "@/lib/leave/access";

/** 대표 확인과 양진영의 직원·이름 대조를 재사용한다. 휴일 근무 승인 권한은 그대로 둔다. */
export async function projectPermissions(admin: SupabaseClient, user: User) {
  const canDelete = await isLeaveCeo(admin, user);
  const canManage = canDelete || (!user.is_anonymous && await isYangJinyoung(admin, user));
  return { canManage, canDelete };
}
