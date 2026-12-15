import { isActiveStaff, departedIds } from "./staff-status";
import { isLeaveStaffId } from "./rules";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { NextRequest, NextResponse } from "next/server";
import { EXCLUDED_TEAM_EMAIL, escapeHtml } from "@/lib/mail/hub-email";
import { addDays } from "./calc";
import { fmtDays } from "./format";
import { kstToday, loadLedger } from "./ledger-db";
import { leaveTable, requestTable, ceoRecipient, claimMail, hasLeaveMailSender, isLeaveMailPreview, leaveMailLive, releaseMail, sendLeaveMail, sendLeaveMailBatch, prepareRefreshExpiryMail, weekendReportRequestMail, type LeaveMailMessage } from "./mail";

export async function runLeaveMailCron(request: NextRequest, run: (admin: SupabaseClient) => Promise<NextResponse>) {
  const cronSecret = process.env.CRON_SECRET;
  if (!cronSecret) return NextResponse.json({ error: "CRON_SECRET is not configured" }, { status: 500 });
  if (request.headers.get("authorization") !== `Bearer ${cronSecret}`) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SECRET_KEY;
  if (!url || !key) return NextResponse.json({ error: "Supabase environment variables missing" }, { status: 500 });
  const admin = createClient(url, key, { auth: { persistSession: false } });
  return run(admin);
}

function cronMailBatch() {
  const pending: { message: LeaveMailMessage; complete: (sent: boolean) => Promise<void> }[] = [];
  return {
    async send(message: LeaveMailMessage, complete: (sent: boolean) => Promise<void>) {
      if (isLeaveMailPreview()) pending.push({ message, complete });
      else await complete(await sendLeaveMail(...message));
    },
    async flush() {
      if (!pending.length) return;
      const results = await sendLeaveMailBatch(pending.map(({ message }) => message), true);
      await Promise.all(pending.map(({ complete }, index) => complete(results[index])));
    }
  };
}

export async function runRefreshExpiry(admin: SupabaseClient) {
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
    for (const row of data) if (isLeaveStaffId(row.user_id)) users.add(String(row.user_id));
    if (data.length < pageSize) break;
  }

  const live = leaveMailLive();
  let targets = 0;
  let sent = 0;
  const batch = cronMailBatch();
  const departed = await departedIds(admin, [...users], today);
  for (const userId of users) {
    if (departed.has(userId)) continue;
    const ledger = await loadLedger(admin, userId, today);
    for (const lot of ledger?.lots ?? []) {
      if (lot.kind !== "refresh" || !lot.expiresOn || lot.expiresOn < today || lot.expiresOn > through || lot.remaining <= 0) continue;
      targets++;
      const mail = live ? await prepareRefreshExpiryMail(admin, { id: lot.id.slice(2), userId, grantedOn: lot.grantedOn, expiresOn: lot.expiresOn, remaining: lot.remaining }) : null;
      if (mail) await batch.send(mail.message, async (ok) => {
        if (ok) sent++;
        else await releaseMail(admin, mail.key);
      });
    }
  }

  await batch.flush();
  if (!live) console.info("리프레시 만료 메일 미리보기", { today, through, targets });
  return NextResponse.json({ ok: true, live, targets, sent });
}

export async function runSickCert(admin: SupabaseClient) {
  // 전날 끝난 병가 중 증명서가 없는 확정 건만 안내한다.
  const yesterday = addDays(kstToday(), -1);
  const { data, error } = await admin
    .from("leave_requests")
    .select("id, user_id, start_on, end_on, leave_type, days, reason")
    .in("leave_type", ["sick_work", "sick_other"])
    .eq("status", "confirmed")
    .eq("end_on", yesterday)
    .is("cert_path", null);
  if (error) return NextResponse.json({ error: "병가를 읽지 못했습니다" }, { status: 500 });

  const live = leaveMailLive();
  let sent = 0;
  const batch = cronMailBatch();
  const departed = await departedIds(admin, (data ?? []).map((row) => String(row.user_id)));
  const targets = (data ?? []).filter((row) => isLeaveStaffId(row.user_id) && !departed.has(String(row.user_id)));
  const reviewer = live && targets.length ? await ceoRecipient(admin) : null;
  for (const r of targets) {
    if (!live) continue;
    const { data: p } = await admin.from("profiles").select("email, name").eq("id", r.user_id as string).maybeSingle();
    const email = p?.email?.trim().toLowerCase();
    if (!email || email === EXCLUDED_TEAM_EMAIL) continue;
    const { data: staff } = await admin.from("leave_staff").select("dept, position").eq("user_id", r.user_id).maybeSingle();
    const key = `cert:${r.id}`;
    if (!(await claimMail(admin, key))) continue;
    await batch.send([
      { email, name: p?.name },
      "[연차대장] 병가 사후 진단서를 올려 주세요",
      "병가 사후 진단서를 올려 주세요",
      `${String(p?.name ?? "")} 님, ${String(r.start_on)}${r.end_on !== r.start_on ? ` ~ ${String(r.end_on)}` : ""} 병가가 끝났습니다`,
      `<p style="font-size:14px;line-height:1.7;color:#5A5353;margin:0;">사후 진단서(PDF · JPG · PNG, 10MB 이하)를 올려 주세요. 본인과 대표만 열람합니다. 최종 승인자 ${escapeHtml(reviewer?.name || "대표이사")} 님이 면담 결과와 사후 진단서를 확인한 뒤 최종 승인합니다.</p>` +
        requestTable({ owner: { name: p?.name, ...staff }, type: r.leave_type, start: r.start_on, end: r.end_on, days: r.days,
          reason: r.reason, state: "알림", reviewer: reviewer?.name, cert: false }),
      "/leave/annual/history?" + new URLSearchParams({ id: String(r.id) }),
      "사후 진단서 올리기"
    ], async (ok) => {
      if (ok) sent++;
      else await releaseMail(admin, key);
    });
  }
  await batch.flush();
  return NextResponse.json({ ok: true, live, targets: targets.length, sent });
}

export async function runWeekendReport(admin: SupabaseClient) {
  // 전날 근무를 승인받고 아직 보고하지 않은 직원에게 안내한다.
  const yesterday = addDays(kstToday(), -1);
  const { data, error } = await admin.from("leave_weekend_work").select("id, user_id, work_on, project, sv_id, reason").eq("status", "approved").eq("work_on", yesterday).is("report_reminded_at", null);
  if (error) return NextResponse.json({ error: "휴일 근무를 읽지 못했습니다" }, { status: 500 });

  const live = leaveMailLive();
  let sent = 0;
  const batch = cronMailBatch();
  const departed = await departedIds(admin, (data ?? []).map((row) => String(row.user_id)));
  const targets = (data ?? []).filter((row) => isLeaveStaffId(row.user_id) && !departed.has(String(row.user_id)));
  for (const w of targets) {
    if (!live) continue;
    if (!(await claimMail(admin, `wkrep:${w.id}`))) continue;
    const message = await weekendReportRequestMail(admin, w as { id: string; user_id: string; work_on: string; project: string | null; sv_id: string | null });
    await batch.send(message, async (ok) => {
      if (ok) {
        sent++;
        // 미리보기 발송 기록은 운영 크론의 대상 여부에 반영하지 않는다.
        if (!isLeaveMailPreview()) await admin.from("leave_weekend_work").update({ report_reminded_at: new Date().toISOString() }).eq("id", w.id as string);
      } else {
        await releaseMail(admin, `wkrep:${w.id}`);
      }
    });
  }
  await batch.flush();
  return NextResponse.json({ ok: true, live, targets: targets.length, sent });
}

export async function runPromotion(admin: SupabaseClient, modeParam: string | null = null, manualTest = false) {
  // 취업규칙 48조 1항에 따른 촉진. 1월은 이월분, 7월은 올해 연차를 안내한다.
  const today = kstToday();
  const testMode = modeParam === "jan" || modeParam === "jul"; // 기존 크론의 ?mode= 조회
  const scheduledMode = today.endsWith("-01-01") ? "jan" : today.endsWith("-07-01") ? "jul" : null;
  const currentHalf = today.slice(5, 7) < "07" ? "jan" : "jul";
  const mode = testMode ? modeParam : manualTest && isLeaveMailPreview() ? currentHalf : scheduledMode;
  if (!mode) return NextResponse.json({ ok: true, skipped: "촉진 메일 날짜(1월 1일·7월 1일)가 아닙니다" });
  const kind = mode === "jan" ? "carryover" : "annual";

  const { data: staff, error } = await admin.from("leave_staff").select("user_id, hire_date, leave_date, dept, position");
  if (error) return NextResponse.json({ error: "직원을 읽지 못했습니다" }, { status: 500 });
  const oneYearAgo = `${Number(today.slice(0, 4)) - 1}${today.slice(4)}`;
  const targets: { userId: string; name: string; email: string; remaining: number; who: string }[] = [];
  const addresses = new Set<string>();
  for (const s of staff ?? []) {
    if (!isLeaveStaffId(s.user_id)) continue;
    if (!isActiveStaff(s, today)) continue;
    if (String(s.hire_date) > oneYearAgo) continue; // 1년 미만: 48조 2항 별도 결정 대기
    const { data: prof } = await admin.from("profiles").select("name, email, status").eq("id", s.user_id as string).maybeSingle();
    if (!isActiveStaff({ status: prof?.status }, today)) continue;
    const email = prof?.email?.trim().toLowerCase();
    if (!email || email === EXCLUDED_TEAM_EMAIL) continue;
    const ledger = await loadLedger(admin, s.user_id as string, today).catch(() => null);
    const remaining = (ledger?.lots ?? []).filter((l) => l.kind === kind && l.status === "사용가능").reduce((a, l) => a + l.remaining, 0);
    if (remaining <= 0 || addresses.has(email)) continue;
    addresses.add(email);
    targets.push({ userId: s.user_id as string, name: String(prof?.name ?? ""), email, remaining, who: [prof?.name, s.dept, s.position].filter(Boolean).join(" · ") });
  }

  if (testMode || !leaveMailLive() || !hasLeaveMailSender()) {
    return NextResponse.json({ ok: true, mode, live: false, note: "보내지 않음 (LEAVE_MAIL_LIVE=1 이 아니거나 메일 설정이 없음)", targets: targets.map((t) => ({ name: t.name, remaining: fmtDays(t.remaining) })) });
  }
  const deadline = `${today.slice(0, 4)}-${mode === "jan" ? "01" : "07"}-11`; // 화면(촉진 화면)의 회신 기한과 같은 날
  let sent = 0;
  const batch = cronMailBatch();
  for (const t of targets) {
    const key = `promo:${today.slice(0, 4)}:${mode}:${t.userId}`;
    if (!(await claimMail(admin, key))) continue;
    const what = kind === "carryover" ? "이월 연차" : "올해 연차";
    await batch.send([t, `[연차 사용 촉진] ${what} ${fmtDays(t.remaining)}일 남았습니다`,
      `${what} 사용 시기를 알려 주세요`,
      `${t.name} 님, 사용하지 않은 ${what}가 ${fmtDays(t.remaining)}일 남았습니다`,
      `<p style="font-size:14px;line-height:1.7;color:#5A5353;margin:0 0 12px;">취업규칙 제48조 제1항에 따라 ${escapeHtml(what)} 사용을 권유드립니다. 남은 ${escapeHtml(fmtDays(t.remaining))}일의 사용 시기를 정해 <b>${escapeHtml(deadline)}까지</b> 회사에 알려 주세요.${kind === "carryover" ? " 이월 연차는 올해 6월 30일에 소멸합니다." : ""}</p>` +
        leaveTable("알림", [["대상자", t.who], ["종류", what], ["기준일", today], ["남은 일수", fmtDays(t.remaining) + "일"], ["회신 기한", deadline], ["사용 기한", kind === "carryover" ? today.slice(0, 4) + "-06-30" : "-"]]),
      `/leave/annual/promotion?mode=${mode}`, "사용 시기 알리기"
    ], async (ok) => {
      if (ok) sent++;
      else if (isLeaveMailPreview()) await releaseMail(admin, key);
    });
  }
  await batch.flush();
  return NextResponse.json({ ok: true, mode, live: true, targets: targets.length, sent });
}
