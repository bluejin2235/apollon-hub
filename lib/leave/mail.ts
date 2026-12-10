import type { SupabaseClient } from "@supabase/supabase-js";
import { Resend } from "resend";
import { buildHubEmailShell, EMAIL_HEADER_DIGEST, escapeHtml } from "@/lib/mail/hub-email";
import { LEAVE_DEFAULT_PREVIEW_EMAILS } from "./preview";

/**
 * 연차대장 메일. 연차대장이 오픈 전이라 환경 변수 LEAVE_MAIL_LIVE=1 로 켜기 전에는 보내지 않는다 (실수로 직원에게 나가는 것 방지).
 * 보내는 수단은 허브에 이미 쓰는 Resend (RESEND_API_KEY · RESEND_FROM_EMAIL).
 */
export const leaveMailLive = (): boolean => process.env.LEAVE_MAIL_LIVE === "1" && !!process.env.RESEND_API_KEY && !!process.env.RESEND_FROM_EMAIL;

export async function sendLeaveMail(to: string, subject: string, title: string, subtitle: string, bodyHtml: string, ctaPath: string, ctaLabel: string): Promise<boolean> {
  if (!leaveMailLive() || !to) return false;
  const base = (process.env.NEXT_PUBLIC_SITE_URL ?? "").replace(/\/$/, "");
  const html = buildHubEmailShell({ headerBg: EMAIL_HEADER_DIGEST, headerLabel: "연차대장", title, subtitle, bodyHtml, cta: { href: `${base}${ctaPath}`, label: ctaLabel } });
  const { error } = await new Resend(process.env.RESEND_API_KEY as string).emails.send({ from: process.env.RESEND_FROM_EMAIL as string, to, subject, html });
  return !error;
}

/** 본인이 병가 증명서를 올리면 대표에게 알린다. */
export async function notifyCeoCertUploaded(admin: SupabaseClient, ownerEmail: string, startOn: string, endOn: string): Promise<void> {
  if (!leaveMailLive()) return;
  const { data: ceo } = await admin.from("leave_staff").select("user_id").eq("position", "대표").limit(1).maybeSingle();
  let to = LEAVE_DEFAULT_PREVIEW_EMAILS[0] ?? "";
  if (ceo?.user_id) {
    const { data: p } = await admin.from("profiles").select("email").eq("id", ceo.user_id as string).maybeSingle();
    if (p?.email) to = String(p.email);
  }
  await sendLeaveMail(
    to,
    "[연차대장] 병가 증명서가 올라왔습니다",
    "병가 증명서가 올라왔습니다",
    `${escapeHtml(ownerEmail)} 님이 ${escapeHtml(startOn)}${endOn !== startOn ? ` ~ ${escapeHtml(endOn)}` : ""} 병가의 증명서를 올렸습니다`,
    `<p style="font-size:14px;line-height:1.7;color:#5A5353;margin:0;">증명서를 확인하고 대면 상담한 뒤 최종 승인해 주세요.</p>`,
    "/leave/admin",
    "병가 승인하러 가기"
  );
}

const KIND_MAIL: Record<string, string> = { annual: "연차(종일)", half_am: "오전 반차", half_pm: "오후 반차", birthday_half: "생일 반차" };
const fmtMailDate = (d: string): string => `${+d.slice(0, 4)}년 ${+d.slice(5, 7)}월 ${+d.slice(8, 10)}일 ${["일", "월", "화", "수", "목", "금", "토"][new Date(`${d}T00:00:00Z`).getUTCDay()]}요일`;
const mailRow = (k: string, v: string): string => `<tr><td style="padding:6px 0;color:#5A5353;font-size:14px;">${escapeHtml(k)}</td><td style="padding:6px 0;text-align:right;font-weight:700;font-size:14px;">${escapeHtml(v)}</td></tr>`;

/** 연차·반차가 확정(또는 수정)되면 본인에게 보내는 확인 메일 (시안 08). LEAVE_MAIL_LIVE 전에는 보내지 않는다. */
export async function sendLeaveConfirmedMail(
  admin: SupabaseClient,
  userId: string,
  p: { type: string; startOn: string; endOn: string; days: number; remainingAfter: number; edited?: boolean; minusDays?: number }
): Promise<void> {
  if (!leaveMailLive()) return;
  const { data: prof } = await admin.from("profiles").select("name, email").eq("id", userId).maybeSingle();
  const to = String(prof?.email ?? "");
  const name = String(prof?.name ?? "");
  const word = p.edited ? "수정" : "신청";
  const period = p.startOn === p.endOn ? fmtMailDate(p.startOn) : `${fmtMailDate(p.startOn)} ~ ${fmtMailDate(p.endOn)}`;
  const body =
    `<p style="font-size:14px;line-height:1.7;margin:0 0 12px;">${escapeHtml(name)}님, 안녕하세요.<br>${p.edited ? "수정하신" : "신청하신"} 휴가가 확정되어 안내드립니다.</p>` +
    `<table style="width:100%;border-collapse:collapse;">${mailRow("사용 날짜", period)}${mailRow("휴가 종류", KIND_MAIL[p.type] ?? p.type)}${mailRow("사용 일수", `${p.days.toFixed(2)}일`)}${mailRow("현재 남은 연차", `${(p.remainingAfter + p.days).toFixed(2)}일`)}${mailRow("신청 뒤 남는 일수", `${p.remainingAfter.toFixed(2)}일`)}${p.minusDays && p.minusDays > 0 ? mailRow("마이너스 일수", `${p.minusDays.toFixed(2)}일`) : ""}</table>` +
    (p.minusDays && p.minusDays > 0 ? `<p style="font-size:14px;line-height:1.7;margin:12px 0 0;color:#9A421F;">마이너스 ${p.minusDays.toFixed(2)}일은 급여에서 공제될 수 있습니다.</p>` : "") +
    `<p style="font-size:14px;line-height:1.7;margin:12px 0 0;">휴가 일정은 노션 통합 캘린더에 등록되었습니다.</p>`;
  await sendLeaveMail(to, `[연차대장] 연차 ${word}이 확정되었습니다`, `연차 ${word}이 확정되었습니다`, period, body, "/leave/annual/history", "내 휴가 내역 보기");
  if (p.minusDays && p.minusDays > 0) await notifyCeoMinus(admin, name, period, p.minusDays);
}

async function ceoEmail(admin: SupabaseClient): Promise<string> {
  const { data: ceo } = await admin.from("leave_staff").select("user_id").eq("position", "대표").limit(1).maybeSingle();
  let to = LEAVE_DEFAULT_PREVIEW_EMAILS[0] ?? "";
  if (ceo?.user_id) {
    const { data: p } = await admin.from("profiles").select("email").eq("id", ceo.user_id as string).maybeSingle();
    if (p?.email) to = String(p.email);
  }
  return to;
}

/** 생일 반차 예외 신청이 오면 대표에게 승인·반려를 요청한다 (순서도 3-1). */
export async function notifyCeoBirthdayRequest(admin: SupabaseClient, ownerId: string, startOn: string, reason: string): Promise<void> {
  if (!leaveMailLive()) return;
  const { data: prof } = await admin.from("profiles").select("name").eq("id", ownerId).maybeSingle();
  await sendLeaveMail(
    await ceoEmail(admin),
    "[연차대장] 생일 반차 예외 신청이 있습니다",
    "생일 반차 예외 신청",
    `${escapeHtml(String(prof?.name ?? ""))}님이 ${escapeHtml(fmtMailDate(startOn))} 오후 생일 반차를 신청했습니다`,
    `<p style="font-size:14px;line-height:1.7;color:#5A5353;margin:0;">사유: ${escapeHtml(reason)}</p>`,
    "/leave/admin",
    "승인하러 가기"
  );
}

/** 대표가 생일 반차 예외를 승인·반려하면 본인에게 알린다 (순서도 3-1). */
export async function sendBirthdayDecisionMail(admin: SupabaseClient, userId: string, startOn: string, approved: boolean, note: string | null): Promise<void> {
  if (!leaveMailLive()) return;
  const { data: prof } = await admin.from("profiles").select("name, email").eq("id", userId).maybeSingle();
  const to = String(prof?.email ?? "");
  const day = fmtMailDate(startOn);
  const body =
    `<p style="font-size:14px;line-height:1.7;margin:0 0 12px;">${escapeHtml(String(prof?.name ?? ""))}님, 안녕하세요.<br>${escapeHtml(day)} 오후 생일 반차 신청이 ${approved ? "승인되어 확정되었습니다." : "반려되었습니다."}</p>` +
    (approved ? `<p style="font-size:14px;line-height:1.7;margin:0;">휴가 일정은 노션 통합 캘린더에 등록되었습니다.</p>` : note ? `<p style="font-size:14px;line-height:1.7;margin:0;">사유: ${escapeHtml(note)}</p>` : "");
  await sendLeaveMail(to, approved ? "[연차대장] 생일 반차가 승인되었습니다" : "[연차대장] 생일 반차가 반려되었습니다", approved ? "생일 반차 승인" : "생일 반차 반려", day, body, "/leave/annual/history", "내 휴가 내역 보기");
}

/** 마이너스 연차 신청이 확정되면 대표에게 알린다 (순서도 2). */
async function notifyCeoMinus(admin: SupabaseClient, ownerName: string, period: string, minusDays: number): Promise<void> {
  const { data: ceo } = await admin.from("leave_staff").select("user_id").eq("position", "대표").limit(1).maybeSingle();
  let to = LEAVE_DEFAULT_PREVIEW_EMAILS[0] ?? "";
  if (ceo?.user_id) {
    const { data: p } = await admin.from("profiles").select("email").eq("id", ceo.user_id as string).maybeSingle();
    if (p?.email) to = String(p.email);
  }
  await sendLeaveMail(
    to,
    "[연차대장] 마이너스 연차 신청이 있습니다",
    "마이너스 연차 신청",
    `${escapeHtml(ownerName)}님이 마이너스 ${minusDays.toFixed(2)}일로 신청했습니다`,
    `<p style="font-size:14px;line-height:1.7;color:#5A5353;margin:0;">${escapeHtml(period)} · 급여 공제에 동의했습니다.</p>`,
    "/leave/admin",
    "대표 관리 열기"
  );
}

/** 지난 휴가 수정 요청을 대표가 처리하면 본인에게 결과를 알린다 (시안 08_지난날짜 05). */
export async function sendChangeResultMail(admin: SupabaseClient, userId: string, startOn: string, result: "changed" | "cancelled" | "rejected", newStartOn: string | null, note: string | null): Promise<void> {
  if (!leaveMailLive()) return;
  const { data: prof } = await admin.from("profiles").select("name, email").eq("id", userId).maybeSingle();
  const to = String(prof?.email ?? "");
  const day = startOn ? fmtMailDate(startOn) : "";
  const text = result === "changed" ? `${day} 휴가의 날짜가 ${newStartOn ? fmtMailDate(newStartOn) : "새 날짜"}로 바뀌었습니다.` : result === "cancelled" ? `${day} 휴가가 취소되었고 차감된 연차 일수가 돌아왔습니다.` : `${day} 휴가 수정 요청이 거절되었습니다.`;
  const body = `<p style="font-size:14px;line-height:1.7;margin:0 0 12px;">${escapeHtml(String(prof?.name ?? ""))}님, 안녕하세요.<br>${escapeHtml(text)}</p>` + (note ? `<p style="font-size:14px;line-height:1.7;margin:0;">사유: ${escapeHtml(note)}</p>` : "");
  const title = result === "changed" ? "휴가 날짜 변경 완료" : result === "cancelled" ? "휴가 취소 완료" : "수정 요청 거절";
  await sendLeaveMail(to, `[연차대장] ${title}`, title, day, body, "/leave/annual/history", "내 휴가 내역 보기");
}

/** 지난 휴가를 고쳐 달라는 요청이 오면 대표에게 알린다 (시안 12). */
export async function notifyCeoChangeRequest(admin: SupabaseClient, ownerName: string, type: string, startOn: string, endOn: string): Promise<void> {
  if (!leaveMailLive()) return;
  const { data: ceo } = await admin.from("leave_staff").select("user_id").eq("position", "대표").limit(1).maybeSingle();
  let to = LEAVE_DEFAULT_PREVIEW_EMAILS[0] ?? "";
  if (ceo?.user_id) {
    const { data: p } = await admin.from("profiles").select("email").eq("id", ceo.user_id as string).maybeSingle();
    if (p?.email) to = String(p.email);
  }
  const period = startOn === endOn ? fmtMailDate(startOn) : `${fmtMailDate(startOn)} ~ ${fmtMailDate(endOn)}`;
  await sendLeaveMail(
    to,
    "[연차대장] 지난 휴가 수정 요청이 왔습니다",
    "지난 휴가 수정 요청",
    `${escapeHtml(ownerName)} 님이 지난 휴가의 수정을 요청했습니다`,
    `<p style="font-size:14px;line-height:1.7;color:#5A5353;margin:0;">${escapeHtml(KIND_MAIL[type] ?? type)} · ${escapeHtml(period)}</p>`,
    "/leave/admin",
    "대표 관리 열기"
  );
}
