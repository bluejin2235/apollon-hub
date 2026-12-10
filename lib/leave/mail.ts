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


/* ===== 휴일 근무 메일 (시안 06_휴일근무/08) ===== */
type WeekendRow = { id: string; user_id: string; work_on: string; project: string | null; sv_id: string | null; reason?: string | null; hours?: number | null; refresh_days?: number | null; expires_on?: string | null };

async function emailOf(admin: SupabaseClient, id: string | null | undefined): Promise<string> {
  if (!id) return "";
  const { data: p } = await admin.from("profiles").select("email").eq("id", id).maybeSingle();
  return String(p?.email ?? "").trim();
}

/** 알림 받을 사람: 대표 · 프로젝트 SV · 신청자 소속 조직장 (중복 제거) */
async function weekendCircle(admin: SupabaseClient, w: WeekendRow): Promise<string[]> {
  const { data: st } = await admin.from("leave_staff").select("leader_id").eq("user_id", w.user_id).maybeSingle();
  const list = [await ceoEmail(admin), await emailOf(admin, w.sv_id), await emailOf(admin, (st?.leader_id as string | null) ?? null)];
  return [...new Set(list.filter(Boolean))];
}

const weekendRows = (w: WeekendRow, name: string, extra: string[][] = []): string =>
  `<table style="width:100%;border-collapse:collapse;">${[["신청자", name], ["근무일", fmtMailDate(w.work_on)], ["프로젝트", w.project ?? "-"], ...extra].map(([k, v]) => mailRow(k, v)).join("")}</table>`;

/** 사전 신청이 오면 대표 · SV · 조직장에게 알린다 (대표가 검토). */
export async function notifyWeekendRequest(admin: SupabaseClient, w: WeekendRow, reason: string): Promise<void> {
  if (!leaveMailLive()) return;
  const { data: prof } = await admin.from("profiles").select("name").eq("id", w.user_id).maybeSingle();
  const name = String(prof?.name ?? "");
  const body = `<p style="font-size:14px;line-height:1.7;margin:0 0 12px;">${escapeHtml(name)} 님이 휴일 근무 사전 신청을 보냈습니다. 대표가 신청을 검토합니다.</p>${weekendRows(w, name, [["사유", reason]])}`;
  for (const to of await weekendCircle(admin, w)) await sendLeaveMail(to, "[연차대장] 휴일 근무 사전 신청 알림", "휴일 근무 사전 신청 알림", fmtMailDate(w.work_on), body, "/leave/annual/inbox", "사전 신청 보기");
}

/** 대표가 사전 신청을 처리하면 신청자 · SV · 조직장 · 대표에게 결과를 알린다. */
export async function sendWeekendDecisionMail(admin: SupabaseClient, w: WeekendRow, approved: boolean, note: string | null): Promise<void> {
  if (!leaveMailLive()) return;
  const { data: prof } = await admin.from("profiles").select("name, email").eq("id", w.user_id).maybeSingle();
  const name = String(prof?.name ?? "");
  const body = `<p style="font-size:14px;line-height:1.7;margin:0 0 12px;">신청자와 SV·CD·조직장에게 사전 신청 결과를 알려드립니다.</p>${weekendRows(w, name, [["결과", approved ? "승인됨" : "반려됨"], ...(approved ? [["안내", "승인된 날짜에 휴일 근무를 진행해 주세요."]] : note ? [["반려 사유", note]] : [])])}`;
  const to = [...new Set([String(prof?.email ?? "").trim(), ...(await weekendCircle(admin, w))].filter(Boolean))];
  for (const addr of to) await sendLeaveMail(addr, "[연차대장] 휴일 근무 사전 신청 결과", "휴일 근무 사전 신청 결과", fmtMailDate(w.work_on), body, "/leave/annual/weekend-status", "신청 결과 보기");
}

/** 근무일 다음 날까지 보고가 없으면 본인에게 보고를 요청한다 (크론). */
export async function sendWeekendReportRequest(admin: SupabaseClient, w: WeekendRow): Promise<boolean> {
  const to = await emailOf(admin, w.user_id);
  const body = `<p style="font-size:14px;line-height:1.7;margin:0 0 12px;">휴일 근무 다음 날까지 보고가 접수되지 않아 안내드립니다.</p>${weekendRows(w, "", [["보고할 내용", "실제 근무 시간과 업무 내용"]]).replace(mailRow("신청자", ""), "")}`;
  return sendLeaveMail(to, "[연차대장] 휴일 근무 보고 요청", "휴일 근무 보고 요청", fmtMailDate(w.work_on), body, `/leave/annual/weekend?id=${w.id}`, "보고하기");
}

/** 대표가 보고를 승인하면 리프레시 부여 결과를, 반려하면 사유를 신청자에게 알린다. */
export async function sendWeekendReportResultMail(admin: SupabaseClient, w: WeekendRow, approved: boolean, note: string | null): Promise<void> {
  if (!leaveMailLive()) return;
  const to = await emailOf(admin, w.user_id);
  const days = Number(w.refresh_days ?? 0);
  const lead = approved ? (days > 0 ? "휴일 근무 보고가 승인됐습니다. 사용 기한 안에 쓰지 않은 리프레시는 소멸합니다." : "휴일 근무 보고가 승인됐습니다. 실제 근무 시간이 4시간 미만으로 리프레시 부여 일수는 0.00일입니다.") : "휴일 근무 보고가 반려되었습니다. 내용을 확인해 다시 보고해 주세요.";
  const extra = approved ? [["실제 근무 시간", `${w.hours ?? 0}시간`], ["부여 일수", `${days.toFixed(2)}일`], ["사용 기한", days > 0 && w.expires_on ? fmtMailDate(w.expires_on) : "해당 없음"]] : note ? [["반려 사유", note]] : [];
  const body = `<p style="font-size:14px;line-height:1.7;margin:0 0 12px;">${escapeHtml(lead)}</p>${weekendRows(w, "", extra).replace(mailRow("신청자", ""), "")}`;
  await sendLeaveMail(to, approved ? "[연차대장] 리프레시 부여 결과" : "[연차대장] 휴일 근무 보고가 반려되었습니다", approved ? "리프레시 부여 결과" : "휴일 근무 보고 반려", fmtMailDate(w.work_on), body, "/leave/annual/history", approved ? "내 내역 보기" : "다시 보고하기");
}

/** 같은 키의 메일은 한 번만 보낸다. 처음 잡으면 true. 표가 아직 없거나 실패하면 false(보내지 않음). */
/** 발송이 실패했으면 키를 풀어 다음 실행에서 다시 보낼 수 있게 한다. */
export async function releaseMail(admin: SupabaseClient, key: string): Promise<void> {
  await admin.from("leave_mail_log").delete().eq("key", key);
}

export async function claimMail(admin: SupabaseClient, key: string): Promise<boolean> {
  const { error } = await admin.from("leave_mail_log").insert({ key });
  return !error;
}