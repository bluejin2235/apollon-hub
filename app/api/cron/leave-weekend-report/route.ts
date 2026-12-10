import { createClient } from "@supabase/supabase-js";
import { NextRequest, NextResponse } from "next/server";
import { addDays } from "@/lib/leave/calc";
import { kstToday } from "@/lib/leave/ledger-db";
import { claimMail, leaveMailLive, releaseMail, sendWeekendReportRequest } from "@/lib/leave/mail";

export const runtime = "nodejs";
export const maxDuration = 60;

/**
 * 휴일 근무 다음 날까지 보고가 없으면 본인에게 「보고 요청」 메일 (시안 06_휴일근무/08).
 * Vercel 크론이 매일 한국 오전 9시에 부른다. 어제가 근무일이고 승인됨(보고 전)인 건만, 한 번만 보낸다.
 * LEAVE_MAIL_LIVE=1 이 아니면 보내지 않고 대상만 돌려준다.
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
  const { data, error } = await admin.from("leave_weekend_work").select("id, user_id, work_on, project, sv_id").eq("status", "approved").eq("work_on", yesterday).is("report_reminded_at", null);
  if (error) return NextResponse.json({ error: "휴일 근무를 읽지 못했습니다" }, { status: 500 });

  const live = leaveMailLive();
  let sent = 0;
  for (const w of data ?? []) {
    if (!live) continue;
    if (!(await claimMail(admin, `wkrep:${w.id}`))) continue;
    const ok = await sendWeekendReportRequest(admin, w as { id: string; user_id: string; work_on: string; project: string | null; sv_id: string | null });
    if (ok) {
      sent++;
      await admin.from("leave_weekend_work").update({ report_reminded_at: new Date().toISOString() }).eq("id", w.id as string);
    } else {
      await releaseMail(admin, `wkrep:${w.id}`);
    }
  }
  return NextResponse.json({ ok: true, live, targets: (data ?? []).length, sent });
}
