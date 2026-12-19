import { getServiceSupabase } from "@/lib/auth/get-api-user";
import { isLeaveCeo } from "@/lib/leave/access";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import LeaveAdminView from "./admin-view";

export default async function LeaveAdminPage() {
  const supabase = await createServerSupabaseClient();
  const { data: { user } } = await supabase.auth.getUser();
  const admin = user && getServiceSupabase();
  if (!user || !admin || !(await isLeaveCeo(admin, user))) {
    return <p className="text-sm text-slate-500">대표만 볼 수 있는 화면입니다.</p>;
  }
  return <LeaveAdminView />;
}
