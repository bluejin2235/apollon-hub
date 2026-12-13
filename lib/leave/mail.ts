import { AsyncLocalStorage } from "node:async_hooks";
import { randomUUID } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { Resend, type CreateEmailOptions } from "resend";
import { buildHubEmailShell, EMAIL_HEADER_DIGEST, escapeHtml } from "@/lib/mail/hub-email";
import { MENSTRUAL_PORTIONS, type MenstrualPortion } from "./menstrual";

export const isLeaveMailPreview = (): boolean => process.env.VERCEL_ENV !== "production";
export const hasLeaveMailSender = (): boolean => !!process.env.RESEND_API_KEY && !!process.env.RESEND_FROM_EMAIL;
export const leaveMailLive = (): boolean =>
  isLeaveMailPreview() || (process.env.LEAVE_MAIL_LIVE === "1" && hasLeaveMailSender());

export type LeaveMailDelivery = { originalName: string; originalTo: string; deliveredTo: string; subject: string };
const mailTest = new AsyncLocalStorage<{ suffix: string; deliveries: LeaveMailDelivery[] }>();

export async function collectLeaveMailTest(run: () => Promise<void>): Promise<LeaveMailDelivery[]> {
  const deliveries: LeaveMailDelivery[] = [];
  await mailTest.run({ suffix: `:시험:${randomUUID()}`, deliveries }, run);
  return deliveries;
}

const historyPath = (id: string) => "/leave/annual/history?" + new URLSearchParams({ id });
const inboxPath = (tab: string, id: string) => "/leave/annual/inbox?" + new URLSearchParams({ tab, id });

type MailRecipient = string | { email: string; name?: string; ceo?: boolean };

export async function sendLeaveMail(recipient: MailRecipient, subject: string, title: string, subtitle: string, bodyHtml: string, ctaPath: string, ctaLabel: string, copies?: Pick<CreateEmailOptions, "cc" | "bcc">): Promise<boolean> {
  const { email: to, name, ceo } = typeof recipient === "string" ? { email: recipient, name: undefined, ceo: false } : recipient;
  if (!leaveMailLive() || !hasLeaveMailSender() || !to) return false;
  const base = (process.env.NEXT_PUBLIC_SITE_URL ?? "").replace(/\/$/, "");
  const html = buildHubEmailShell({ headerBg: EMAIL_HEADER_DIGEST, headerLabel: "연차대장", title, subtitle, bodyHtml, cta: { href: `${base}${ctaPath}`, label: ctaLabel } });
  const from = process.env.RESEND_FROM_EMAIL as string;
  const originalName = name?.trim() || "이름 미등록";
  const delivery = isLeaveMailPreview() ? {
    originalName, originalTo: to,
    deliveredTo: ceo === true ? "tjlee@apollonworks.com" : "apollon@apollonworks.com",
    subject: `[시험] ${subject}`
  } : null;
  const { error } = await new Resend(process.env.RESEND_API_KEY as string).emails.send(delivery ? {
    from,
    to: delivery.deliveredTo,
    subject: delivery.subject,
    html: `<p>${escapeHtml(`원래 받을 사람: ${originalName} <${to}>`)}</p>\n${html}`
  } : { ...copies, from, to, subject, html });
  if (error) return false;
  if (delivery) mailTest.getStore()?.deliveries.push(delivery);
  return true;
}

/** 본인이 병가 증명서를 올리면 대표에게 알린다. */
export async function notifyCeoCertUploaded(admin: SupabaseClient, id: string, ownerEmail: string, startOn: string, endOn: string): Promise<void> {
  if (!leaveMailLive()) return;
  const to = await ceoRecipient(admin);
  await sendLeaveMail(
    to,
    "[연차대장] 병가 증명서가 올라왔습니다",
    "병가 증명서가 올라왔습니다",
    `${escapeHtml(ownerEmail)} 님이 ${escapeHtml(startOn)}${endOn !== startOn ? ` ~ ${escapeHtml(endOn)}` : ""} 병가의 증명서를 올렸습니다`,
    `<p style="font-size:14px;line-height:1.7;color:#5A5353;margin:0;">증명서를 확인하고 대면 상담한 뒤 최종 승인해 주세요.</p>`,
    inboxPath("sick", id),
    "병가 승인하러 가기"
  );
}

const KIND_MAIL: Record<string, string> = { annual: "연차(종일)", half_am: "오전 반차", half_pm: "오후 반차", birthday_half: "생일 반차", congrats: "경조 휴가", menstrual: "생리 휴가", sick_work: "업무상 병가", sick_other: "그 외 병가", weekend: "휴일 근무" };
const fmtMailDate = (d: string): string => `${+d.slice(0, 4)}년 ${+d.slice(5, 7)}월 ${+d.slice(8, 10)}일 ${["일", "월", "화", "수", "목", "금", "토"][new Date(`${d}T00:00:00Z`).getUTCDay()]}요일`;
const mailRow = (k: string, v: string): string => `<tr><td style="padding:6px 0;color:#5A5353;font-size:14px;">${escapeHtml(k)}</td><td style="padding:6px 0;text-align:right;font-weight:700;font-size:14px;">${escapeHtml(v)}</td></tr>`;

/** 연차·반차가 확정(또는 수정)되면 본인에게 보내는 확인 메일 (시안 08). */
export async function sendLeaveConfirmedMail(
  admin: SupabaseClient,
  userId: string,
  p: { id: string; type: string; startOn: string; endOn: string; days: number; remainingAfter: number; notion: "created" | "skipped" | "failed"; edited?: boolean; minusDays?: number }
): Promise<void> {
  if (!leaveMailLive()) return;
  const { data: prof } = await admin.from("profiles").select("name, email").eq("id", userId).maybeSingle();
  const to = String(prof?.email ?? "");
  const name = String(prof?.name ?? "");
  const word = p.edited ? "수정" : "신청";
  const period = p.startOn === p.endOn ? fmtMailDate(p.startOn) : `${fmtMailDate(p.startOn)} ~ ${fmtMailDate(p.endOn)}`;
  const body =
    `<p style="font-size:14px;line-height:1.7;margin:0 0 12px;">${escapeHtml(name)}님, 안녕하세요.<br>${p.edited ? "수정하신" : "신청하신"} 연차가 확정되어 안내드립니다.</p>` +
    `<table style="width:100%;border-collapse:collapse;">${mailRow("사용 날짜", period)}${mailRow("연차 종류", KIND_MAIL[p.type] ?? p.type)}${mailRow("사용 일수", `${p.days.toFixed(2)}일`)}${mailRow("현재 남은 연차", `${(p.remainingAfter + p.days).toFixed(2)}일`)}${mailRow("신청 뒤 남는 일수", `${p.remainingAfter.toFixed(2)}일`)}${p.minusDays && p.minusDays > 0 ? mailRow("마이너스 일수", `${p.minusDays.toFixed(2)}일`) : ""}</table>` +
    (p.minusDays && p.minusDays > 0 ? `<p style="font-size:14px;line-height:1.7;margin:12px 0 0;color:#9A421F;">마이너스 ${p.minusDays.toFixed(2)}일은 급여에서 공제될 수 있습니다.</p>` : "") +
    `<p style="font-size:14px;line-height:1.7;margin:12px 0 0;">${calendarRegistrationMessage(p.notion)}</p>`;
  await sendLeaveMail({ email: to, name: prof?.name }, `[연차대장] 연차 ${word}이 확정되었습니다`, `연차 ${word}이 확정되었습니다`, period, body, historyPath(p.id), "내 연차 내역 보기");
  if (p.minusDays && p.minusDays > 0) await notifyCeoMinus(admin, name, p.id, period, p.minusDays);
}

async function ceoRecipient(admin: SupabaseClient) {
  const { data } = await admin.from("leave_staff").select("user_id").eq("position", "대표").limit(1).maybeSingle();
  return { ...await recipientOf(admin, data?.user_id), ceo: true };
}

export async function notifyCeoMenstrualConfirmed(admin: SupabaseClient, userId: string, date: string, portion: MenstrualPortion): Promise<boolean> {
  if (!leaveMailLive()) return false;
  const [to, { data }] = await Promise.all([
    ceoRecipient(admin),
    admin.from("profiles").select("name").eq("id", userId).maybeSingle()
  ]);
  return sendLeaveMail(
    to, "[연차대장] 생리 휴가 신청이 확정되었습니다", "생리 휴가 신청 확정",
    escapeHtml(String(data?.name ?? "이름 미등록")),
    `<table style="width:100%;border-collapse:collapse;">${mailRow("사용 날짜", fmtMailDate(date))}${mailRow("시간", MENSTRUAL_PORTIONS[portion])}</table>`,
    "/leave/annual", "연차대장 보기"
  );
}

/** 생일 반차 예외 신청이 오면 대표에게 승인·반려를 요청한다 (순서도 3-1). */
export async function notifyCeoBirthdayRequest(admin: SupabaseClient, ownerId: string, id: string, startOn: string, reason: string): Promise<void> {
  if (!leaveMailLive()) return;
  const { data: prof } = await admin.from("profiles").select("name").eq("id", ownerId).maybeSingle();
  await sendLeaveMail(
    await ceoRecipient(admin),
    "[연차대장] 생일 반차 예외 신청이 있습니다",
    "생일 반차 예외 신청",
    `${escapeHtml(String(prof?.name ?? ""))}님이 ${escapeHtml(fmtMailDate(startOn))} 오후 생일 반차를 신청했습니다`,
    `<p style="font-size:14px;line-height:1.7;color:#5A5353;margin:0;">사유: ${escapeHtml(reason)}</p>`,
    inboxPath("birthday", id),
    "승인하러 가기"
  );
}

/** 대표가 생일 반차 예외를 승인·반려하면 본인에게 알린다 (순서도 3-1). */
export async function sendBirthdayDecisionMail(admin: SupabaseClient, userId: string, id: string, startOn: string, approved: boolean, note: string | null, notion: "created" | "skipped" | "failed"): Promise<void> {
  if (!leaveMailLive()) return;
  const { data: prof } = await admin.from("profiles").select("name, email").eq("id", userId).maybeSingle();
  const to = String(prof?.email ?? "");
  const day = fmtMailDate(startOn);
  const body =
    `<p style="font-size:14px;line-height:1.7;margin:0 0 12px;">${escapeHtml(String(prof?.name ?? ""))}님, 안녕하세요.<br>${escapeHtml(day)} 오후 생일 반차 신청이 ${approved ? "승인되어 확정되었습니다." : "반려되었습니다."}</p>` +
    (approved ? `<p style="font-size:14px;line-height:1.7;margin:0;">${calendarRegistrationMessage(notion)}</p>` : note ? `<p style="font-size:14px;line-height:1.7;margin:0;">사유: ${escapeHtml(note)}</p>` : "");
  await sendLeaveMail({ email: to, name: prof?.name }, approved ? "[연차대장] 생일 반차가 승인되었습니다" : "[연차대장] 생일 반차가 반려되었습니다", approved ? "생일 반차 승인" : "생일 반차 반려", day, body, historyPath(id), "내 연차 내역 보기");
}

function calendarRegistrationMessage(notion: "created" | "skipped" | "failed"): string {
  if (notion === "created") return "연차 일정은 노션 통합 캘린더에 등록되었습니다.";
  if (notion === "skipped") return "노션 등록은 오픈 뒤";
  return "노션 등록에 실패했습니다. 대표에게 알려 주세요.";
}

/** 마이너스 연차 신청이 확정되면 대표에게 알린다 (순서도 2). */
async function notifyCeoMinus(admin: SupabaseClient, ownerName: string, id: string, period: string, minusDays: number): Promise<void> {
  const to = await ceoRecipient(admin);
  await sendLeaveMail(
    to,
    "[연차대장] 마이너스 연차 신청이 있습니다",
    "마이너스 연차 신청",
    `${escapeHtml(ownerName)}님이 마이너스 ${minusDays.toFixed(2)}일로 신청했습니다`,
    `<p style="font-size:14px;line-height:1.7;color:#5A5353;margin:0;">${escapeHtml(period)} · 급여 공제에 동의했습니다.</p>`,
    inboxPath("confirmed", id),
    "대표 관리 열기"
  );
}

/** 지난 휴가 수정 요청을 대표가 처리하면 본인에게 결과를 알린다 (시안 08_지난날짜 05). */
export async function sendChangeResultMail(admin: SupabaseClient, userId: string, id: string, startOn: string, result: "changed" | "cancelled" | "rejected", newStartOn: string | null, note: string | null): Promise<void> {
  if (!leaveMailLive()) return;
  const { data: prof } = await admin.from("profiles").select("name, email").eq("id", userId).maybeSingle();
  const to = String(prof?.email ?? "");
  const day = startOn ? fmtMailDate(startOn) : "";
  const text = result === "changed" ? `${day} 기록의 날짜가 ${newStartOn ? fmtMailDate(newStartOn) : "새 날짜"}로 바뀌었습니다.` : result === "cancelled" ? `${day} 기록이 취소되었습니다.` : `${day} 기록 수정 요청이 반려되었습니다.`;
  const body = `<p style="font-size:14px;line-height:1.7;margin:0 0 12px;">${escapeHtml(String(prof?.name ?? ""))}님, 안녕하세요.<br>${escapeHtml(text)}</p>` + (note ? `<p style="font-size:14px;line-height:1.7;margin:0;">사유: ${escapeHtml(note)}</p>` : "");
  const title = result === "changed" ? "기록 날짜 변경 완료" : result === "cancelled" ? "기록 취소 완료" : "수정 요청 거절";
  await sendLeaveMail({ email: to, name: prof?.name }, `[연차대장] ${title}`, title, day, body, historyPath(id), "내 연차 내역 보기");
}

/** 지난 휴가를 고쳐 달라는 요청이 오면 대표에게 알린다 (시안 12). */
export async function notifyCeoChangeRequest(admin: SupabaseClient, ownerName: string, changeId: string, type: string, startOn: string, endOn: string): Promise<void> {
  if (!leaveMailLive()) return;
  const to = await ceoRecipient(admin);
  const period = startOn === endOn ? fmtMailDate(startOn) : `${fmtMailDate(startOn)} ~ ${fmtMailDate(endOn)}`;
  await sendLeaveMail(
    to,
    "[연차대장] 지난 휴가·근무 수정 요청이 왔습니다",
    "지난 휴가·근무 수정 요청",
    `${escapeHtml(ownerName)} 님이 지난 기록의 수정을 요청했습니다`,
    `<p style="font-size:14px;line-height:1.7;color:#5A5353;margin:0;">${escapeHtml(KIND_MAIL[type] ?? type)} · ${escapeHtml(period)}</p>`,
    inboxPath("changes", changeId),
    "대표 관리 열기"
  );
}


/* ===== 휴일 근무 메일 (시안 06_휴일근무/08) ===== */
type WeekendRow = { id: string; user_id: string; work_on: string; project: string | null; sv_id: string | null; cd_id?: string | null; reason?: string | null; hours?: number | null; refresh_days?: number | null; expires_on?: string | null };

async function recipientOf(admin: SupabaseClient, id: string | null | undefined) {
  if (!id) return { email: "", name: "" };
  const { data: p } = await admin.from("profiles").select("email, name").eq("id", id).maybeSingle();
  return { email: String(p?.email ?? "").trim(), name: String(p?.name ?? "") };
}

/** 알림 받을 사람: 대표 · 프로젝트 SV · 신청자 소속 조직장 (중복 제거) */
async function weekendCircle(admin: SupabaseClient, w: WeekendRow) {
  const { data: st } = await admin.from("leave_staff").select("leader_id").eq("user_id", w.user_id).maybeSingle();
  const { data: ceo } = await admin.from("leave_staff").select("user_id").eq("position", "대표");
  const ceos = await Promise.all((ceo ?? []).map((row) => recipientOf(admin, row.user_id)));
  const others = await Promise.all([recipientOf(admin, w.sv_id), recipientOf(admin, w.cd_id), recipientOf(admin, st?.leader_id)]);
  const recipients = new Map<string, { email: string; name: string; ceo: boolean }>();
  for (const [people, isCeo] of [[ceos, true], [others, false]] as const) {
    for (const person of people) {
      const email = person.email.toLowerCase();
      if (email && !recipients.has(email)) recipients.set(email, { email, name: person.name, ceo: isCeo });
    }
  }
  return recipients;
}

const weekendRows = (w: WeekendRow, name: string, extra: string[][] = []): string =>
  `<table style="width:100%;border-collapse:collapse;">${[["신청자", name], ["근무일", fmtMailDate(w.work_on)], ["프로젝트", w.project ?? "-"], ...extra].map(([k, v]) => mailRow(k, v)).join("")}</table>`;

/** 사전 신청이 오면 대표 · SV · 조직장에게 알린다 (대표가 검토). */
export async function notifyWeekendRequest(admin: SupabaseClient, w: WeekendRow, reason: string): Promise<boolean> {
  if (!leaveMailLive() || !hasLeaveMailSender()) return false;
  const { data: prof } = await admin.from("profiles").select("name").eq("id", w.user_id).maybeSingle();
  const name = String(prof?.name ?? "");
  const body = `<p style="font-size:14px;line-height:1.7;margin:0 0 12px;">${escapeHtml(name)} 님이 휴일 근무 사전 신청을 보냈습니다. 대표가 신청을 검토합니다.</p>`;
  const recipients = await weekendCircle(admin, w);
  let mailSent = false;
  for (const to of recipients.values()) {
    const sent = await sendLeaveMail(to, "[연차대장] 휴일 근무 사전 신청 알림", "휴일 근무 사전 신청 알림", fmtMailDate(w.work_on), body + weekendRows(w, name, to.ceo ? [["사유", reason]] : []), to.ceo ? inboxPath("weekendRequest", w.id) : "/leave/annual", to.ceo ? "사전 신청 보기" : "전사 연차대장 보기").catch(() => false);
    mailSent ||= sent;
  }
  return mailSent;
}

/** 대표가 사전 신청을 처리하면 신청자 · SV · 조직장 · 대표에게 결과를 알린다. */
export async function sendWeekendDecisionMail(admin: SupabaseClient, w: WeekendRow, approved: boolean, note: string | null): Promise<void> {
  if (!leaveMailLive()) return;
  const { data: prof } = await admin.from("profiles").select("name, email").eq("id", w.user_id).maybeSingle();
  const name = String(prof?.name ?? "");
  const body = (privateDetails: boolean) => `<p style="font-size:14px;line-height:1.7;margin:0 0 12px;">신청자와 SV·CD·조직장에게 사전 신청 결과를 알려드립니다.</p>${weekendRows(w, name, [["결과", approved ? "승인됨" : "반려됨"], ...(approved ? [["안내", "승인된 날짜에 휴일 근무를 진행해 주세요."]] : note && privateDetails ? [["반려 사유", note]] : [])])}`;
  const owner = String(prof?.email ?? "").trim().toLowerCase();
  const recipients = await weekendCircle(admin, w);
  if (owner && !recipients.has(owner)) recipients.set(owner, { email: owner, name, ceo: false });
  for (const [addr, recipient] of recipients) await sendLeaveMail(recipient, "[연차대장] 휴일 근무 사전 신청 결과", "휴일 근무 사전 신청 결과", fmtMailDate(w.work_on), body(addr === owner || recipient.ceo), addr === owner ? historyPath(w.id) : recipient.ceo ? inboxPath("weekendRequest", w.id) : "/leave/annual", addr === owner || recipient.ceo ? "신청 결과 보기" : "전사 연차대장 보기");
}

/** 근무일 다음 날까지 보고가 없으면 본인에게 보고를 요청한다 (크론). */
export async function sendWeekendReportRequest(admin: SupabaseClient, w: WeekendRow): Promise<boolean> {
  const to = await recipientOf(admin, w.user_id);
  const body = `<p style="font-size:14px;line-height:1.7;margin:0 0 12px;">휴일 근무 다음 날까지 보고가 접수되지 않아 안내드립니다.</p>${weekendRows(w, "", [["보고할 내용", "실제 근무 시간과 업무 내용"]]).replace(mailRow("신청자", ""), "")}`;
  return sendLeaveMail(to, "[연차대장] 휴일 근무 보고 요청", "휴일 근무 보고 요청", fmtMailDate(w.work_on), body, historyPath(w.id), "보고하기");
}

/** 대표가 보고를 승인하면 리프레시 부여 결과를, 반려하면 사유를 신청자에게 알린다. */
export async function sendWeekendReportResultMail(admin: SupabaseClient, w: WeekendRow & { recognized_hours?: number }, approved: boolean, note: string | null): Promise<void> {
  if (!leaveMailLive()) return;
  const to = await recipientOf(admin, w.user_id);
  const days = Number(w.refresh_days ?? 0);
  const reported = w.hours ?? 0;
  const recognized = w.recognized_hours ?? reported;
  const hours = reported === recognized ? `인정 ${recognized}시간` : `보고 ${reported}시간 → 인정 ${recognized}시간`;
  const lead = approved ? (days > 0 ? "휴일 근무 보고가 승인됐습니다. 사용 기한 안에 쓰지 않은 리프레시는 소멸합니다." : "휴일 근무 보고가 승인됐습니다. 인정 근무 시간이 4시간 미만으로 리프레시 부여 일수는 0.00일입니다.") : "휴일 근무 보고가 반려되었습니다. 내용을 확인해 다시 보고해 주세요.";
  const extra = approved ? [["근무 시간", hours], ["부여 일수", `${days.toFixed(2)}일`], ["사용 기한", days > 0 && w.expires_on ? fmtMailDate(w.expires_on) : "해당 없음"]] : note ? [["반려 사유", note]] : [];
  const body = `<p style="font-size:14px;line-height:1.7;margin:0 0 12px;">${escapeHtml(lead)}</p>${weekendRows(w, "", extra).replace(mailRow("신청자", ""), "")}`;
  await sendLeaveMail(to, approved ? "[연차대장] 리프레시 부여 결과" : "[연차대장] 휴일 근무 보고가 반려되었습니다", approved ? "리프레시 부여 결과" : "휴일 근무 보고 반려", fmtMailDate(w.work_on), body, historyPath(w.id), approved ? "내 내역 보기" : "다시 보고하기");
}

/** 같은 키의 메일은 한 번만 보낸다. 처음 잡으면 true. 표가 아직 없거나 실패하면 false(보내지 않음). */
/** 발송이 실패했으면 키를 풀어 다음 실행에서 다시 보낼 수 있게 한다. */
export async function releaseMail(admin: SupabaseClient, key: string): Promise<void> {
  await admin.from("leave_mail_log").delete().eq("key", mailClaimKey(key));
}

const mailClaimKey = (key: string): string =>
  isLeaveMailPreview() ? key + (mailTest.getStore()?.suffix ?? ":시험") : key;

export async function claimMail(admin: SupabaseClient, key: string): Promise<boolean> {
  const { error } = await admin.from("leave_mail_log").insert({ key: mailClaimKey(key) });
  return !error;
}

/** 리프레시 만료 30일 전에 해당 휴일 근무 건의 소유자에게 안내한다. */
export async function sendRefreshExpiryMail(admin: SupabaseClient, notice: { id: string; userId: string; expiresOn: string; remaining: number }): Promise<boolean> {
  if (!leaveMailLive()) return false;
  const to = await recipientOf(admin, notice.userId);
  if (!to.email) return false;
  const key = `refresh-expiry:${notice.id}:${notice.expiresOn}`;
  if (!(await claimMail(admin, key))) return false;

  const title = "리프레시 만료 안내";
  const body =
    `<table style="width:100%;border-collapse:collapse;">${mailRow("남은 일수", `${notice.remaining.toFixed(2)}일`)}${mailRow("만료일", fmtMailDate(notice.expiresOn))}</table>` +
    `<p style="font-size:14px;line-height:1.7;margin:12px 0 0;">만료일이 지나면 자동으로 소멸됩니다</p>`;
  const sent = await sendLeaveMail(to, `[연차대장] ${title}`, title, "리프레시 사용 기한이 30일 남았습니다.", body, historyPath(notice.id), "내 휴일 근무 내역 보기");
  if (!sent) await releaseMail(admin, key);
  return sent;
}
