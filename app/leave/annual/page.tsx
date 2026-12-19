import { getServiceSupabase } from "@/lib/auth/get-api-user";
import { canAccessLeaveOnServer, canReadSickLedger, isLeaveSuperAdmin } from "@/lib/leave/access";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { AnnualLedger } from "@/components/leave-annual/annual-ledger";

export default async function AnnualOverviewPage({ searchParams }: {
  searchParams: Promise<{ tab?: string; kind?: string }>;
}) {
  const { tab, kind } = await searchParams;
  const supabase = await createServerSupabaseClient();
  const { data: { user } } = await supabase.auth.getUser();
  const admin = getServiceSupabase();
  const canSeeSick = !!(user && admin && await canReadSickLedger(admin, user));
  if (tab === "sick" && !canSeeSick) return <p className="card">병가 대장을 볼 수 있는 권한이 없습니다.</p>;
  if (!user || (!canSeeSick && !canAccessLeaveOnServer(user) &&
    !(tab === "weekend" && admin && await isLeaveSuperAdmin(admin, user)))) {
    return <p className="card">연차대장을 볼 수 있는 권한이 없습니다.</p>;
  }
  return <AnnualLedger tab={tab === "weekend" || tab === "sick" ? tab : "calendar"} canSeeSick={canSeeSick} kind={kind === "congrats" ? kind : ""} />;
}
