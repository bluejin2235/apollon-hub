import { createClient } from "@supabase/supabase-js";
import { NextRequest, NextResponse } from "next/server";
import { Resend } from "resend";
import { buildHubEmailShell, EMAIL_HEADER_DIGEST, EXCLUDED_TEAM_EMAIL, escapeHtml } from "@/lib/mail/hub-email";
import { kstToday, loadLedger } from "@/lib/leave/ledger-db";
import { fmtDays } from "@/lib/leave/format";
import { claimMail } from "@/lib/leave/mail";

export const runtime = "nodejs";
export const maxDuration = 60;

/**
 * 연차 사용 촉진 메일 (취업규칙 48조 1항 ①). Vercel 크론이 매년 1월 1일·7월 1일 한국 오전 9시에 부른다.
 *  - 7월 1일: 올해 연차 남은 일수 (소멸 6개월 전) · 1월 1일: 이월 연차 남은 일수 (이월분은 다음 해 6월 30일 소멸)
 *  - 1년 이상 근속자만 (1년 미만은 48조 2항, 별도 결정 대기). 사용 시기는 10일 안에 회사에 알려 달라고 요청한다.
 *  - 연차대장은 아직 오픈 전이라, LEAVE_MAIL_LIVE=1 로 켜기 전에는 보내지 않고 대상만 돌려준다(?mode=jan|jul 로 시험).
 */
export async function GET(request: NextRequest) {
  const cronSecret = process.env.CRON_SECRET;
  if (!cronSecret) return NextResponse.json({ error: "CRON_SECRET is not configured" }, { status: 500 });
  if (request.headers.get("authorization") !== `Bearer ${cronSecret}`) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SECRET_KEY;
  if (!url || !key) return NextResponse.json({ error: "Supabase environment variables missing" }, { status: 500 });
  const admin = createClient(url, key, { auth: { persistSession: false } });

  const today = kstToday();
  const modeParam = request.nextUrl.searchParams.get("mode");
  const testMode = modeParam === "jan" || modeParam === "jul"; // 시험(?mode=)은 대상만 보여 주고 절대 보내지 않는다
  const mode: "jan" | "jul" | null = modeParam === "jan" || modeParam === "jul" ? modeParam : today.endsWith("-01-01") ? "jan" : today.endsWith("-07-01") ? "jul" : null;
  if (!mode) return NextResponse.json({ ok: true, skipped: "촉진 메일 날짜(1월 1일·7월 1일)가 아닙니다" });
  const kind = mode === "jan" ? "carryover" : "annual";

  const { data: staff, error } = await admin.from("leave_staff").select("user_id, hire_date, leave_date");
  if (error) return NextResponse.json({ error: "직원을 읽지 못했습니다" }, { status: 500 });
  const oneYearAgo = `${Number(today.slice(0, 4)) - 1}${today.slice(4)}`;
  const targets: { userId: string; name: string; email: string; remaining: number }[] = [];
  for (const s of staff ?? []) {
    if (s.leave_date && String(s.leave_date) <= today) continue;
    if (String(s.hire_date) > oneYearAgo) continue; // 1년 미만: 48조 2항 별도 결정 대기
    const { data: prof } = await admin.from("profiles").select("name, email").eq("id", s.user_id as string).maybeSingle();
    const email = prof?.email?.trim().toLowerCase();
    if (!email || email === EXCLUDED_TEAM_EMAIL) continue;
    const ledger = await loadLedger(admin, s.user_id as string, today).catch(() => null);
    const remaining = (ledger?.lots ?? []).filter((l) => l.kind === kind && l.status === "사용가능").reduce((a, l) => a + l.remaining, 0);
    if (remaining > 0) targets.push({ userId: s.user_id as string, name: String(prof?.name ?? ""), email, remaining });
  }

  const live = process.env.LEAVE_MAIL_LIVE === "1";
  const resendApiKey = process.env.RESEND_API_KEY;
  const fromEmail = process.env.RESEND_FROM_EMAIL;
  if (testMode || !live || !resendApiKey || !fromEmail) {
    return NextResponse.json({ ok: true, mode, live: false, note: "보내지 않음 (LEAVE_MAIL_LIVE=1 이 아니거나 메일 설정이 없음)", targets: targets.map((t) => ({ name: t.name, remaining: fmtDays(t.remaining) })) });
  }
  const resend = new Resend(resendApiKey);
  const base = (process.env.NEXT_PUBLIC_SITE_URL ?? "").replace(/\/$/, "");
  const deadline = `${today.slice(0, 4)}-${mode === "jan" ? "01" : "07"}-11`; // 화면(촉진 화면)의 회신 기한과 같은 날
  let sent = 0;
  for (const t of targets) {
    if (!(await claimMail(admin, `promo:${today.slice(0, 4)}:${mode}:${t.userId}`))) continue; // 같은 회차는 한 번만
    const what = kind === "carryover" ? "이월 연차" : "올해 연차";
    const html = buildHubEmailShell({
      headerBg: EMAIL_HEADER_DIGEST,
      headerLabel: "연차대장",
      title: `${what} 사용 시기를 알려 주세요`,
      subtitle: `${t.name} 님, 사용하지 않은 ${what}가 ${fmtDays(t.remaining)}일 남았습니다`,
      bodyHtml: `<p style="font-size:14px;line-height:1.7;color:#5A5353;margin:0 0 12px;">취업규칙 제48조 제1항에 따라 ${escapeHtml(what)} 사용을 권유드립니다. 남은 ${escapeHtml(fmtDays(t.remaining))}일의 사용 시기를 정해 <b>${escapeHtml(deadline)}까지</b> 회사에 알려 주세요.${kind === "carryover" ? " 이월 연차는 올해 6월 30일에 소멸합니다." : ""}</p>`,
      cta: { href: `${base}/leave/annual/promotion?mode=${mode}`, label: "사용 시기 알리기" }
    });
    const { error: mailErr } = await resend.emails.send({ from: fromEmail, to: t.email, subject: `[연차 사용 촉진] ${what} ${fmtDays(t.remaining)}일 남았습니다`, html });
    if (!mailErr) sent++;
  }
  return NextResponse.json({ ok: true, mode, live: true, targets: targets.length, sent });
}
