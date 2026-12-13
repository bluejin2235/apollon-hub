import { redirect } from "next/navigation";
import { getServiceSupabase } from "@/lib/auth/get-api-user";
import { isLeaveCeo } from "@/lib/leave/access";
import { createServerSupabaseClient } from "@/lib/supabase/server";

export async function requireLegacyRepresentative() {
  const supabase = await createServerSupabaseClient();
  const { data: { user } } = await supabase.auth.getUser();
  const admin = user && getServiceSupabase();
  if (!user || !admin || !(await isLeaveCeo(admin, user))) redirect("/leave/annual");
}
