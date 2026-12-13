import { redirect } from "next/navigation";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { RulesView } from "@/components/leave-annual/rules-views";

export default async function AnnualRulesPage() {
  const supabase = await createServerSupabaseClient();
  const loginUrl = `/?redirect=${encodeURIComponent("/leave/annual/rules")}`;
  const { data: { user }, error: userError } = await supabase.auth.getUser();
  if (userError || !user) redirect(loginUrl);

  const { data: profile, error: profileError } = await supabase
    .from("profiles")
    .select("id")
    .eq("id", user.id)
    .maybeSingle();
  if (profileError || !profile) redirect(loginUrl);

  return <RulesView />;
}
