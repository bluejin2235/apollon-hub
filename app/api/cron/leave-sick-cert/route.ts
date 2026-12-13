import { createClient } from "@supabase/supabase-js";
import { NextRequest, NextResponse } from "next/server";
import { EXCLUDED_TEAM_EMAIL, escapeHtml } from "@/lib/mail/hub-email";
import { addDays } from "@/lib/leave/calc";
import { kstToday } from "@/lib/leave/ledger-db";
import { claimMail, leaveMailLive, releaseMail, sendLeaveMail } from "@/lib/leave/mail";

export const runtime = "nodejs";
export const maxDuration = 60;

/**
 * 병가가 끝난 다음 날 본인에게 「증명서 올리기」 요청 메일 (12-10 블루진 병가 흐름).
 * Vercel 크론이 매일 한국 오전 9시에 부른다. 어제 끝난 병가 중 증명서가 아직 없는 것만. LEAVE_MAIL_LIVE=1 이 아니면 보내지 않고 대상만 돌려준다.
 */
export async function GET(request: NextRequest) {
  const cronSecret = process.env.CRON_SECRET;
  if (!cronSecret) return NextResponse.json({ error: "CRON_SECRET is not configured" }, { status: 500 });
  if (request.headers.get("authorization") !== `Bearer ${cronSecret}`) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SECRET_KEY;
  if (!url || !key) return NextResponse.json({ error: "Supabase environment variables missing" }, { status: 500 });
  const admin = createClient(url, key, { auth: { persistSession: false } });

  const yesterday = addDays(kstToday(), -1);
  const { data, error } = await admin
    .from("leave_requests")
    .select("id, user_id, start_on, end_on")
    .in("leave_type", ["sick_work", "sick_other"])
    .eq("status", "confirmed")
    .eq("end_on", yesterday)
    .is("cert_path", null);
  if (error) return NextResponse.json({ error: "병가를 읽지 못했습니다" }, { status: 500 });

  const live = leaveMailLive();
  let sent = 0;
  for (const r of data ?? []) {
    if (!live) continue;
    const { data: p } = await admin.from("profiles").select("email, name").eq("id", r.user_id as string).maybeSingle();
    const email = p?.email?.trim().toLowerCase();
    if (!email || email === EXCLUDED_TEAM_EMAIL) continue;
    if (!(await claimMail(admin, `cert:${r.id}`))) continue;
    const ok = await sendLeaveMail(
      email,
      "[연차대장] 병가 증명서를 올려 주세요",
      "병가 증명서를 올려 주세요",
      `${escapeHtml(String(p?.name ?? ""))} 님, ${escapeHtml(String(r.start_on))}${r.end_on !== r.start_on ? ` ~ ${escapeHtml(String(r.end_on))}` : ""} 병가가 끝났습니다`,
      `<p style="font-size:14px;line-height:1.7;color:#5A5353;margin:0;">증명서(PDF · JPG · PNG, 10MB 이하)를 올려 주세요. 본인과 대표만 열람합니다. 대표가 증명서를 확인하고 대면 상담한 뒤 최종 승인합니다.</p>`,
      "/leave/annual/history?" + new URLSearchParams({ id: String(r.id) }),
      "증명서 올리기"
    );
    if (ok) sent++;
    else await releaseMail(admin, `cert:${r.id}`);
  }
  return NextResponse.json({ ok: true, live, targets: (data ?? []).length, sent });
}
