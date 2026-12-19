import type { SupabaseClient, User } from "@supabase/supabase-js";
import { isLeaveSuperAdmin, isLeaveCeo, isYangJinyoung } from "@/lib/leave/access";

/** 등록·수정은 기존 담당자에게, 삭제는 허브 슈퍼관리자에게만 허용한다. */
export async function projectPermissions(admin: SupabaseClient, user: User) {
  const canDelete = await isLeaveSuperAdmin(admin, user);
  const canManage = await isLeaveCeo(admin, user) || (!user.is_anonymous && await isYangJinyoung(admin, user));
  return { canManage, canDelete };
}
