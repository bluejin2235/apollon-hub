import { createClient } from "@supabase/supabase-js";
import { NextRequest, NextResponse } from "next/server";
import { addDays } from "@/lib/leave/calc";
import { kstToday, loadLedger } from "@/lib/leave/ledger-db";
import { leaveMailLive, sendRefreshExpiryMail } from "@/lib/leave/mail";

export const runtime = "nodejs";
export const maxDuration = 60;

export async function GET(request: NextRequest) {
  const cronSecret = process.env.CRON_SECRET;
  if (!cronSecret) return NextResponse.json({ error: "CRON_SECRET is not configured" }, { status: 500 });
  if (request.headers.get("authorization") !== `Bearer ${cronSecret}`) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SECRET_KEY;
  if (!url || !key) return NextResponse.json({ error: "Supabase environment variables missing" }, { status: 500 });
  const admin = createClient(url, key, { auth: { persistSession: false } });

  const today = kstToday();
  const through = addDays(today, 30);
  const users = new Set<string>();
  const pageSize = 500;
  for (let offset = 0; ; offset += pageSize) {
    const { data, error } = await admin.from("leave_weekend_work")
      .select("user_id")
      .eq("status", "done")
      .gte("expires_on", today)
      .lte("expires_on", through)
      .gt("refresh_days", 0)
      .order("id").range(offset, offset + pageSize - 1);
    if (error) return NextResponse.json({ error: "만료 예정 리프레시를 읽지 못했습니다." }, { status: 500 });
    for (const row of data) users.add(String(row.user_id));
    if (data.length < pageSize) break;
  }

  const live = leaveMailLive();
  let targets = 0;
  let sent = 0;
  for (const userId of users) {
    const ledger = await loadLedger(admin, userId, today);
    for (const lot of ledger?.lots ?? []) {
      if (lot.kind !== "refresh" || !lot.expiresOn || lot.expiresOn < today || lot.expiresOn > through || lot.remaining <= 0) continue;
      targets++;
      if (live && await sendRefreshExpiryMail(admin, { id: lot.id.slice(2), userId, expiresOn: lot.expiresOn, remaining: lot.remaining })) sent++;
    }
  }

  if (!live) console.info("리프레시 만료 메일 미리보기", { today, through, targets });
  return NextResponse.json({ ok: true, live, targets, sent });
}
