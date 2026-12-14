import { isLeaveStaffId } from "./rules";
import { CHANGE_HALF_LABEL, readChangeTarget } from "./change-request";
import { loadWeekendApprovals } from "./weekend-approver";
import { nameMap } from "./names";
import { kstToday } from "./ledger-db";
import { AsyncLocalStorage } from "node:async_hooks";
import { randomUUID } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { Resend, type CreateEmailOptions } from "resend";
import { buildHubEmailShell, EMAIL_HEADER_DIGEST, escapeHtml, hubMailUrl } from "@/lib/mail/hub-email";

export const isLeaveMailPreview = (): boolean => process.env.VERCEL_ENV !== "production";
export const hasLeaveMailSender = (): boolean => !!process.env.RESEND_API_KEY && !!process.env.RESEND_FROM_EMAIL;
export const leaveMailLive = (): boolean =>
  isLeaveMailPreview() || (process.env.LEAVE_MAIL_LIVE === "1" && hasLeaveMailSender());

export type LeaveMailDelivery = { originalName: string; originalTo: string; deliveredTo: string; subject: string };
const mailTest = new AsyncLocalStorage<{ suffix: string; messages: LeaveMailMessage[] }>();

export async function collectLeaveMailTest(run: () => Promise<void>) {
  const messages: LeaveMailMessage[] = [];
  await mailTest.run({ suffix: `:시험:${randomUUID()}`, messages }, run);
  const originalRecipients = messages.map(previewDelivery);
  const results = await sendLeaveMailBatch(messages, true);
  const sent = new Set(originalRecipients.filter((_, index) => results[index]).map(({ deliveredTo }) => deliveredTo)).size;
  const failedAddresses = [...new Set(originalRecipients.filter((_, index) => !results[index]).map(({ deliveredTo }) => deliveredTo))];
  return { sent, originalRecipients, failedAddresses };
}

const historyPath = (id: string) => "/leave/annual/history?" + new URLSearchParams({ id });
const inboxPath = (tab: string, id: string) => "/leave/annual/inbox?" + new URLSearchParams({ tab, id });

type MailRecipient = string | { email: string; name?: string; ceo?: boolean };

export const leaveMailUrl = hubMailUrl;

const plainEntities: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"' };
function plainMailBody(html: string): string {
  // 본문 서식만 제거하고, 이스케이프한 입력값은 평문으로 복원한다.
  return html.replace(/<br\s*\/?\s*>|<\/(?:p|tr)>/gi, "\n")
    .replace(/<\/td>\s*<td\b[^>]*>/gi, " · ")
    .replace(/<[^>]*>/g, "")
    .replace(/&(amp|lt|gt|quot);/g, (_, entity: string) => plainEntities[entity])
    .trim();
}

export type LeaveMailMessage = [recipient: MailRecipient, subject: string, title: string, subtitle: string, bodyHtml: string, ctaPath: string, ctaLabel: string, copies?: Pick<CreateEmailOptions, "cc" | "bcc">];

function mailRecipient(recipient: MailRecipient) {
  return typeof recipient === "string" ? { email: recipient } : recipient;
}

function previewDelivery([recipient, subject]: LeaveMailMessage): LeaveMailDelivery {
  const { email, name, ceo } = mailRecipient(recipient);
  return {
    originalName: name?.trim() || "이름 미등록",
    originalTo: email,
    deliveredTo: ceo === true ? "tjlee@apollonworks.com" : "apollon@apollonworks.com",
    subject: `[시험] ${subject}`
  };
}

function renderLeaveMail([, , title, subtitle, bodyHtml, ctaPath, ctaLabel]: LeaveMailMessage) {
  const href = leaveMailUrl(ctaPath);
  return {
    html: buildHubEmailShell({ headerBg: EMAIL_HEADER_DIGEST, headerLabel: "연차대장", title, subtitle, bodyHtml, cta: { href, label: ctaLabel, showAddress: true } }),
    text: [title, subtitle, plainMailBody(bodyHtml), ctaLabel + "\n" + href].filter(Boolean).join("\n\n")
  };
}

function originalRecipients(deliveries: LeaveMailDelivery[]) {
  return [...new Set(deliveries.map(({ originalName, originalTo }) => `${originalName} <${originalTo}>`))];
}

async function sendPreviewGroup(messages: LeaveMailMessage[], deliveries: LeaveMailDelivery[]) {
  const sections = new Map<string, { html: string; text: string; deliveries: LeaveMailDelivery[] }>();
  messages.forEach((message, index) => {
    const rendered = renderLeaveMail(message);
    const section = sections.get(rendered.html) ?? { ...rendered, deliveries: [] };
    section.deliveries.push(deliveries[index]);
    sections.set(rendered.html, section);
  });
  const originals = originalRecipients(deliveries);
  const html = [...sections.values()].map((section) =>
    (sections.size > 1 ? `<p>${originalRecipients(section.deliveries).map(escapeHtml).join("<br>")}</p>` : "") + section.html);
  const text = [...sections.values()].map((section) =>
    (sections.size > 1 ? originalRecipients(section.deliveries).join("\n") + "\n" : "") + section.text);
  const { error } = await new Resend(process.env.RESEND_API_KEY as string).emails.send({
    from: process.env.RESEND_FROM_EMAIL as string,
    to: deliveries[0].deliveredTo,
    subject: deliveries.every((delivery) => delivery.subject === deliveries[0].subject) ? deliveries[0].subject : `[시험] ${messages[0][2]}`,
    html: `<p>원래 받을 사람<br>${originals.map(escapeHtml).join("<br>")}</p>\n${html.join("\n")}`,
    text: "원래 받을 사람\n" + originals.join("\n") + "\n\n" + text.join("\n\n")
  });
  return !error;
}

export async function sendLeaveMail(...message: LeaveMailMessage): Promise<boolean> {
  const [recipient, subject, , , , , , copies] = message;
  const { email: to } = mailRecipient(recipient);
  if (!leaveMailLive() || !hasLeaveMailSender() || !to) return false;
  if (isLeaveMailPreview()) return (await sendLeaveMailBatch([message]))[0];
  const { error } = await new Resend(process.env.RESEND_API_KEY as string).emails.send({
    ...copies, from: process.env.RESEND_FROM_EMAIL as string, to, subject, ...renderLeaveMail(message)
  });
  return !error;
}

export async function sendLeaveMailBatch(messages: LeaveMailMessage[], tolerateErrors = false): Promise<boolean[]> {
  if (!leaveMailLive() || !hasLeaveMailSender()) return messages.map(() => false);
  const send = (promise: Promise<boolean>) => tolerateErrors ? promise.catch(() => false) : promise;
  const results: boolean[] = [];
  if (!isLeaveMailPreview()) {
    for (const message of messages) results.push(await send(sendLeaveMail(...message)));
    return results;
  }

  const test = mailTest.getStore();
  if (test) {
    return messages.map((message) => {
      if (!mailRecipient(message[0]).email) return false;
      test.messages.push(message);
      return true;
    });
  }

  const groups = new Map<string, { messages: LeaveMailMessage[]; deliveries: LeaveMailDelivery[]; indices: number[] }>();
  messages.forEach((message, index) => {
    const delivery = previewDelivery(message);
    results[index] = false;
    if (!delivery.originalTo) return;
    const group = groups.get(delivery.deliveredTo) ?? { messages: [], deliveries: [], indices: [] };
    group.messages.push(message);
    group.deliveries.push(delivery);
    group.indices.push(index);
    groups.set(delivery.deliveredTo, group);
  });
  for (const group of groups.values()) {
    const sent = await send(sendPreviewGroup(group.messages, group.deliveries));
    for (const index of group.indices) results[index] = sent;
  }
  return results;
}

/** 본인이 병가 증명서를 올리면 대표에게 알린다. */
export async function notifyCeoCertUploaded(admin: SupabaseClient, id: string, ownerEmail: string, startOn: string, endOn: string): Promise<void> {
  if (!leaveMailLive()) return;
  const to = await ceoRecipient(admin);
  await sendLeaveMail(
    to,
    "[연차대장] 병가 사후 진단서가 제출되었습니다",
    "병가 사후 진단서가 제출되었습니다",
    `${ownerEmail} 님이 ${startOn}${endOn !== startOn ? ` ~ ${endOn}` : ""} 병가의 사후 진단서를 제출했습니다`,
    `<p style="font-size:14px;line-height:1.7;color:#5A5353;margin:0;">${escapeHtml(to.name || "대표이사")} 님, 대표이사 면담 결과와 사후 진단서를 확인한 뒤 최종 승인해 주세요.</p>`,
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
  p: { id: string; type: string; startOn: string; endOn: string; days: number; remainingAfter: number; daysInBalanceYear: number; notion: "created" | "skipped" | "failed"; edited?: boolean; approvedNegative?: boolean; balanceYear: string; balance?: NegativeBalance | null }
): Promise<boolean> {
  if (!leaveMailLive()) return false;
  const to = await recipientOf(admin, userId);
  const name = to.name;
  const kind = KIND_MAIL[p.type] ?? p.type;
  const title = p.approvedNegative ? `마이너스 ${kind} 신청이 승인되었습니다` : `${kind} ${p.edited ? "수정이" : "신청이"} 확정되었습니다`;
  const period = p.startOn === p.endOn ? fmtMailDate(p.startOn) : `${fmtMailDate(p.startOn)} ~ ${fmtMailDate(p.endOn)}`;
  const body =
    `<p style="font-size:14px;line-height:1.7;margin:0 0 12px;">${escapeHtml(name)}님, 안녕하세요.<br>${escapeHtml(title)}.</p>` +
    `<table style="width:100%;border-collapse:collapse;">${mailRow("사용 날짜", period)}${mailRow("연차 종류", KIND_MAIL[p.type] ?? p.type)}${mailRow("사용 일수", `${p.days.toFixed(2)}일`)}${p.balance ? negativeBalanceRows(p.balance) : p.approvedNegative ? "" : mailRow("현재 남은 연차 (" + p.balanceYear + "년 기준)", (p.remainingAfter + p.daysInBalanceYear).toFixed(2) + "일") + mailRow("신청 뒤 남는 일수", p.remainingAfter.toFixed(2) + "일")}</table>` +
    `<p style="font-size:14px;line-height:1.7;margin:12px 0 0;">${calendarRegistrationMessage(p.notion)}</p>`;
  return sendLeaveMail(to, "[연차대장] " + title, title, period, body, historyPath(p.id), "내 연차 내역 보기");
}

export async function ceoRecipient(admin: SupabaseClient) {
  const { data } = await admin.from("leave_staff").select("user_id").eq("position", "대표");
  return { ...await recipientOf(admin, data?.find((row) => isLeaveStaffId(row.user_id))?.user_id), ceo: true };
}

type NegativeBalance = Omit<import("./ledger-db").AnnualRequestApproval, "status">;

function negativeBalanceRows(balance: NegativeBalance) {
  return mailRow("현재 남은 연차 (" + balance.balanceYear + "년 기준)", balance.remainingBefore.toFixed(2) + "일") +
    mailRow("이번 신청으로 늘어나는 마이너스", balance.negativeDays.toFixed(2) + "일") +
    mailRow("신청 뒤 누적 마이너스", balance.cumulativeNegativeDays.toFixed(2) + "일") +
    (balance.balanceReason ? mailRow("잔여 산정 이유", balance.balanceReason) : "");
}

export async function notifyNegativeRequest(admin: SupabaseClient, userId: string, id: string, type: string, startOn: string, endOn: string, balance: NegativeBalance & { days: number }): Promise<void> {
  if (!leaveMailLive() || !hasLeaveMailSender()) return;
  if (!isLeaveStaffId(userId)) return;
  const [to, owner] = await Promise.all([ceoRecipient(admin), recipientOf(admin, userId)]);
  const title = "마이너스 연차 승인 요청";
  const period = startOn === endOn ? fmtMailDate(startOn) : `${fmtMailDate(startOn)} ~ ${fmtMailDate(endOn)}`;
  await sendLeaveMail(to, "[연차대장] " + title, title, period,
    `<table style="width:100%;border-collapse:collapse;">${mailRow("신청자", owner.name)}${mailRow("종류", KIND_MAIL[type] ?? type)}${mailRow("사용 일수", `${balance.days.toFixed(2)}일`)}${negativeBalanceRows(balance)}${mailRow("승인자", to.name || "대표이사")}</table>`,
    inboxPath("negative", id), "마이너스 신청 보기");
}

export async function sendOwnLeaveStatusMail(admin: SupabaseClient, userId: string, id: string, type: string, startOn: string, endOn: string, status: string): Promise<boolean> {
  if (!leaveMailLive() || !hasLeaveMailSender()) return false;
  const to = await recipientOf(admin, userId);
  const kind = KIND_MAIL[type] ?? type;
  const title = `${kind} ${status}`;
  const period = startOn === endOn ? fmtMailDate(startOn) : `${fmtMailDate(startOn)} ~ ${fmtMailDate(endOn)}`;
  const sickApplication = type.startsWith("sick_") && status.endsWith("접수");
  const body = sickApplication
    ? "<p>대표이사에게 면담을 신청해 주세요. 사후 진단서는 병가가 끝난 뒤 내 연차에서 제출해 주세요. 대표이사는 면담 결과와 사후 진단서를 확인한 뒤 최종 승인합니다.</p>"
    : "";
  return sendLeaveMail(to, "[연차대장] " + title, title, period, body, historyPath(id), "내 연차 내역 보기");
}

export async function sendProjectAddedMail(admin: SupabaseClient, authorId: string, project: { code: string; name: string; type: string }): Promise<void> {
  if (!leaveMailLive() || !hasLeaveMailSender()) return;
  const [author, saved] = await Promise.all([
    recipientOf(admin, authorId),
    admin.from("hub_projects").select("sv_user_id, cd_user_id")
      .eq("code", project.code).eq("name", project.name).maybeSingle()
  ]);
  if (saved.error) throw new Error("프로젝트 담당자를 확인하지 못했습니다.");
  const sv = saved.data?.sv_user_id;
  const cd = saved.data?.cd_user_id;
  const names = await nameMap(admin, [sv, cd].filter(Boolean));
  const svLabel = sv ? names.get(sv) || "이름 미등록" : "SV 미지정 · 대표이사가 지정합니다";
  const cdLabel = cd ? names.get(cd) || "이름 미등록" : "CD 미지정 · 대표이사가 지정합니다";
  const title = `프로젝트 코드 추가: ${project.code} ${project.name}`;
  const body = `<table style="width:100%;border-collapse:collapse;">${mailRow("코드", project.code)}${mailRow("프로젝트 이름", project.name)}${mailRow("유형", project.type)}${mailRow("SV", svLabel)}${mailRow("CD", cdLabel)}${mailRow("추가한 사람", author.name || author.email || "이름 미등록")}</table>`;
  const today = kstToday();
  const pageSize = 100;
  const messages: LeaveMailMessage[] = [];
  let failures = 0;
  for (let offset = 0; ; offset += pageSize) {
    const { data: staff, error } = await admin.from("leave_staff").select("user_id, position")
      .lte("hire_date", today).or(`leave_date.is.null,leave_date.gt.${today}`)
      .order("user_id").range(offset, offset + pageSize - 1);
    if (error) throw new Error("프로젝트 추가 메일을 받을 재직자를 확인하지 못했습니다.");
    if (staff.length === 0) break;
    const recipients = staff.filter((row) => isLeaveStaffId(row.user_id));
    if (!recipients.length) {
      if (staff.length < pageSize) break;
      continue;
    }
    const { data: profiles, error: profileError } = await admin.from("profiles").select("id, name, email")
      .in("id", recipients.map((row) => row.user_id));
    if (profileError) throw new Error("프로젝트 추가 메일 수신 주소를 확인하지 못했습니다.");
    const byId = new Map(profiles.map((row) => [row.id, row]));
    for (const row of recipients) {
      const profile = byId.get(row.user_id);
      const email = profile?.email?.trim();
      if (!email) continue;
      const message: LeaveMailMessage = [{ email, name: profile?.name, ceo: row.position === "대표" },
        title, title, "", body, "/leave/projects", "프로젝트 코드 보기"];
      if (isLeaveMailPreview()) messages.push(message);
      else if (!(await sendLeaveMail(...message).catch(() => false))) failures++;
    }
    if (staff.length < pageSize) break;
  }
  failures += (await sendLeaveMailBatch(messages, true)).filter((sent) => !sent).length;
  if (failures) throw new Error(`프로젝트 추가 메일 ${failures}건을 보내지 못했습니다.`);
}

/** 대표가 생일 반차 예외를 승인·반려하면 본인에게 알린다 (순서도 3-1). */
export async function sendBirthdayDecisionMail(admin: SupabaseClient, userId: string, id: string, startOn: string, approved: boolean, note: string | null, notion: "created" | "skipped" | "failed"): Promise<boolean> {
  if (!leaveMailLive()) return false;
  const to = await recipientOf(admin, userId);
  const day = fmtMailDate(startOn);
  const body =
    `<p style="font-size:14px;line-height:1.7;margin:0 0 12px;">${escapeHtml(to.name)}님, 안녕하세요.<br>${escapeHtml(day)} 오후 생일 반차 신청이 ${approved ? "승인되어 확정되었습니다." : "반려되었습니다."}</p>` +
    (approved ? `<p style="font-size:14px;line-height:1.7;margin:0;">${calendarRegistrationMessage(notion)}</p>` : note ? `<p style="font-size:14px;line-height:1.7;margin:0;">사유: ${escapeHtml(note)}</p>` : "");
  return sendLeaveMail(to, approved ? "[연차대장] 생일 반차가 승인되었습니다" : "[연차대장] 생일 반차가 반려되었습니다", approved ? "생일 반차 승인" : "생일 반차 반려", day, body, historyPath(id), "내 연차 내역 보기");
}

function calendarRegistrationMessage(notion: "created" | "skipped" | "failed"): string {
  if (notion === "created") return "연차 일정은 노션 통합 캘린더에 등록되었습니다.";
  if (notion === "skipped") return "노션 등록은 오픈 뒤";
  return "노션 등록에 실패했습니다. 대표에게 알려 주세요.";
}

/** 신규 신청이 반려되면 사유를 본인에게 전달한다. */
export async function sendLeaveRejectionMail(admin: SupabaseClient, userId: string, id: string, type: string, startOn: string, note: string): Promise<boolean> {
  if (!leaveMailLive()) return false;
  const to = await recipientOf(admin, userId);
  const title = (KIND_MAIL[type] ?? "휴가") + " 신청이 반려되었습니다";
  return sendLeaveMail(to, "[연차대장] " + title, title, fmtMailDate(startOn),
    `<table style="width:100%;border-collapse:collapse;">${mailRow("반려 사유", note)}</table>`,
    historyPath(id), "내 연차 내역 보기");
}

/** 지난 휴가 수정 요청을 대표가 처리하면 본인에게 결과를 알린다 (시안 08_지난날짜 05). */
export async function sendChangeResultMail(admin: SupabaseClient, userId: string, id: string, startOn: string, result: "changed" | "cancelled" | "rejected", newStartOn: string | null, newEndOn: string | null, note: string | null, type: string): Promise<boolean> {
  if (!leaveMailLive()) return false;
  const to = await recipientOf(admin, userId);
  const day = startOn ? fmtMailDate(startOn) : "";
  const kind = KIND_MAIL[type] ?? "휴가";
  const newPeriod = newStartOn ? [newStartOn, ...(newEndOn && newEndOn !== newStartOn ? [newEndOn] : [])].map(fmtMailDate).join(" ~ ") : "";
  const text = result === "changed" ? kind + " 날짜를 " + newPeriod + "(으)로 바꿨습니다."
    : result === "cancelled" ? day + " " + kind + " 기록이 취소되었습니다." : kind + " 수정 요청이 반려되었습니다.";
  const body = `<p style="font-size:14px;line-height:1.7;margin:0 0 12px;">${escapeHtml(to.name)}님, 안녕하세요.<br>${escapeHtml(text)}</p>` + (note ? `<p style="font-size:14px;line-height:1.7;margin:0;">사유: ${escapeHtml(note)}</p>` : "");
  const title = kind + (result === "changed" ? " 날짜 변경 완료" : result === "cancelled" ? " 취소 완료" : " 수정 요청 반려");
  return sendLeaveMail(to, `[연차대장] ${title}`, title, day, body, historyPath(id), "내 연차 내역 보기");
}

/** 지난 휴가를 고쳐 달라는 요청이 오면 대표에게 알린다 (시안 12). 누가·무엇을·어떻게 바꾸려는지 메일에서 다 보이게 한다. */
export async function notifyCeoChangeRequest(admin: SupabaseClient, ownerName: string, changeId: string, type: string, startOn: string, endOn: string): Promise<void> {
  if (!leaveMailLive() || type === "menstrual") return;
  const to = await ceoRecipient(admin);
  const periodOf = (s: string, e: string) => (s === e ? fmtMailDate(s) : `${fmtMailDate(s)} ~ ${fmtMailDate(e)}`);
  const period = periodOf(startOn, endOn);
  const { data: change } = await admin.from("leave_change_requests").select("*").eq("id", changeId).maybeSingle();
  const row = (change ?? {}) as Record<string, unknown>;
  const target = readChangeTarget(row);
  const weekend = type === "weekend";
  const ownerId = typeof row.user_id === "string" ? row.user_id : "";
  const { data: staff } = ownerId ? await admin.from("leave_staff").select("dept, position").eq("user_id", ownerId).maybeSingle() : { data: null };
  const who = [ownerName || "이름 미등록", staff?.dept, staff?.position].filter(Boolean).join(" · ");
  const originalId = String((weekend ? row.weekend_id : row.request_id) ?? "");
  const { data: original } = originalId
    ? await admin.from(weekend ? "leave_weekend_work" : "leave_requests").select("*").eq("id", originalId).maybeSingle()
    : { data: null };
  const orig = (original ?? {}) as Record<string, unknown>;
  const oldDays = typeof orig.days === "number" ? orig.days : typeof orig.days === "string" ? Number(orig.days) : null;
  const oldFacts = weekend
    ? `${KIND_MAIL.weekend ?? "휴일 근무"} · ${fmtMailDate(startOn)}${typeof orig.hours === "number" ? ` · ${orig.hours}시간` : ""}`
    : `${KIND_MAIL[type] ?? type} · ${period}${oldDays != null && Number.isFinite(oldDays) ? ` · ${oldDays.toFixed(2)}일` : ""}`;
  const half = target.newHalf ? CHANGE_HALF_LABEL[target.newHalf] : "";
  const changeTo = target.requestKind === "cancel"
    ? "기록 취소"
    : target.newStartOn ? `${periodOf(target.newStartOn, target.newEndOn ?? target.newStartOn)}${half ? ` · ${half}` : ""}` : "-";
  const rows: [string, string][] = [
    ["요청한 사람", who],
    ["요청 종류", target.requestKind === "cancel" ? "취소" : target.requestKind === "change" ? "날짜 변경" : "수정"],
    ["기존 기록", oldFacts],
    ["바꿀 내용", changeTo],
    ["요청 사유", target.reason.trim() || "-"],
    ["승인자", to.name || "대표이사"]
  ];
  await sendLeaveMail(
    to,
    "[연차대장] 휴가·근무 수정 요청이 왔습니다",
    "휴가·근무 수정 요청",
    `${ownerName} 님이 기록의 수정을 요청했습니다`,
    `<table style="width:100%;border-collapse:collapse;">${rows.map(([k, v]) => mailRow(k, v)).join("")}</table>`,
    inboxPath("changes", changeId),
    "처리하기"
  );
}

/* ===== 휴일 근무 메일 (시안 06_휴일근무/08) ===== */
type WeekendRow = { id: string; user_id: string; work_on: string; project: string | null; sv_id: string | null; cd_id?: string | null; project_id?: string | null; reason?: string | null; hours?: number | null; refresh_days?: number | null; expires_on?: string | null };

async function recipientOf(admin: SupabaseClient, id: string | null | undefined) {
  if (!id) return { email: "", name: "", ceo: false };
  const { data: p } = await admin.from("profiles").select("email, name").eq("id", id).maybeSingle();
  const email = isLeaveStaffId(id) ? String(p?.email ?? "").trim() : "";
  const { data: staff } = isLeaveMailPreview() && email
    ? await admin.from("leave_staff").select("position").eq("user_id", id).maybeSingle()
    : { data: null };
  return { email, name: String(p?.name ?? ""), ceo: staff?.position === "대표" };
}

const weekendRows = (w: WeekendRow, name: string, extra: string[][] = []): string =>
  `<table style="width:100%;border-collapse:collapse;">${[["신청자", name], ["근무일", fmtMailDate(w.work_on)], ["프로젝트", w.project ?? "-"], ...extra].map(([k, v]) => mailRow(k, v)).join("")}</table>`;

export function weekendNotificationIds(teamLeader: string | null | undefined, partLeader: string | null | undefined, sv: string | null) {
  return [...new Set([teamLeader, partLeader, sv].filter((id): id is string => !!id))];
}

async function weekendCircle(admin: SupabaseClient, w: WeekendRow, decision: boolean) {
  const [staff, ceo, approvals] = await Promise.all([
    admin.from("leave_staff").select("*").eq("user_id", w.user_id).maybeSingle(),
    admin.from("leave_staff").select("user_id").eq("position", "대표"),
    loadWeekendApprovals(admin, [{ ...w, status: "requested" }])
  ]);
  const approval = approvals.get(w.id)!;
  const ceoIds = new Set((ceo.data ?? []).map((row) => String(row.user_id)));
  const ids = new Set([...ceoIds, ...weekendNotificationIds(staff.data?.leader_id, staff.data?.part_leader_id, approval.projectSvId)]);
  const cdId = w.cd_id ?? approval.projectCdId;
  if (decision && cdId) ids.add(cdId);
  const people = await Promise.all([...ids].filter(isLeaveStaffId).map(async (id) => ({
    ...await recipientOf(admin, id), ceo: ceoIds.has(id), inbox: ceoIds.has(id) || (!decision && id === approval.approverId)
  })));
  const recipients = new Map<string, { email: string; name: string; inbox: boolean; ceo: boolean }>();
  for (const person of people) {
    const email = person.email.toLowerCase();
    if (email && (!recipients.has(email) || person.inbox)) recipients.set(email, { ...person, email });
  }
  return { approval, recipients };
}

export async function notifyWeekendRequest(admin: SupabaseClient, w: WeekendRow, reason: string): Promise<boolean> {
  if (!isLeaveStaffId(w.user_id) || !leaveMailLive() || !hasLeaveMailSender()) return false;
  const [{ name }, { approval, recipients }] = await Promise.all([recipientOf(admin, w.user_id), weekendCircle(admin, w, false)]);
  const body = `<p style="font-size:14px;line-height:1.7;margin:0 0 12px;">${escapeHtml(name)} 님이 휴일 근무 사전 신청을 보냈습니다.</p>`;
  const approverName = approval.approverId ? approval.approverName :
    [...recipients.values()].filter((to) => to.ceo && to.name).map((to) => to.name).join(", ") || approval.approverName;
  const messages = [...recipients.values()].map((to): LeaveMailMessage => {
    const facts = weekendRows(w, name, [["사전 승인자", approverName], ...(to.inbox ? [["사유", reason]] : [])]);
    return [to, "[연차대장] 휴일 근무 사전 신청 알림", "휴일 근무 사전 신청 알림", fmtMailDate(w.work_on), body + facts, to.inbox ? inboxPath("weekendRequest", w.id) : "/leave/annual", to.inbox ? "사전 신청 보기" : "전사 연차대장 보기"];
  });
  return (await sendLeaveMailBatch(messages, true)).some(Boolean);
}

export async function sendWeekendDecisionMail(admin: SupabaseClient, w: WeekendRow, approved: boolean, note: string | null, reviewerId: string): Promise<boolean> {
  if (!isLeaveStaffId(w.user_id) || !leaveMailLive()) return false;
  const [applicant, circle, reviewer] = await Promise.all([
    recipientOf(admin, w.user_id),
    weekendCircle(admin, w, true).catch(() => null),
    recipientOf(admin, reviewerId).catch(() => null)
  ]);
  const title = "휴일 근무 사전 신청 결과";
  const makeMessage = (to: MailRecipient, applicantCopy: boolean, showNote: boolean, path: string): LeaveMailMessage => {
    const body = weekendRows(w, applicant.name, [
      ["사전 승인자", reviewer?.name || circle?.approval.approverName || "이름 미등록"],
      ["결과", approved ? "승인됨" : "반려됨"],
      ...(approved ? [["안내", "승인된 날짜에 휴일 근무를 진행해 주세요."]] : []),
      ...(!approved && note && showNote ? [["반려 사유", note]] : [])
    ]);
    return [to, "[연차대장] " + title, title, fmtMailDate(w.work_on), body, path,
      applicantCopy ? "신청 결과 보기" : "메시지함에서 보기"];
  };
  // 신청자가 담당자이기도 하면 신청자용 메일을 우선한다.
  const owner = applicant.email.toLowerCase();
  const messages = [makeMessage({ ...applicant, ceo: false }, true, true, historyPath(w.id))];
  for (const [address, recipient] of circle?.recipients ?? []) {
    if (address === owner) continue;
    messages.push(makeMessage(recipient, false, recipient.inbox,
      recipient.inbox ? inboxPath("weekendRequest", w.id) : "/leave/annual/inbox"));
  }
  const sent = await sendLeaveMailBatch(messages, true);
  return !!circle && sent.every(Boolean);
}

export async function notifyWeekendReportReview(admin: SupabaseClient, w: WeekendRow & Record<string, unknown>): Promise<boolean> {
  if (!isLeaveStaffId(w.user_id) || !leaveMailLive() || !hasLeaveMailSender()) return false;
  const approval = (await loadWeekendApprovals(admin, [{ ...w, status: "reported" }])).get(w.id)!;
  const ceo = approval.approverId ? null : await admin.from("leave_staff").select("user_id").eq("position", "대표");
  const ids = approval.approverId ? [approval.approverId] : (ceo?.data ?? []).map((row) => String(row.user_id));
  const owner = await recipientOf(admin, w.user_id);
  const title = "휴일 근무 보고 " + approval.stageLabel;
  const messages = await Promise.all(ids.filter(isLeaveStaffId).map(async (id): Promise<LeaveMailMessage> => {
    const to = await recipientOf(admin, id);
    const body = weekendRows(w, owner.name, [[approval.stage === "first" ? "1차 승인자" : "최종 승인자", to.name || approval.approverName]]);
    return [{ ...to, ceo: to.ceo || !approval.approverId }, "[연차대장] " + title, title, fmtMailDate(w.work_on), body, inboxPath("weekendReport", w.id), "보고 확인하기"];
  }));
  const sent = isLeaveMailPreview()
    ? await sendLeaveMailBatch(messages, true)
    : await Promise.all(messages.map((message) => sendLeaveMail(...message).catch(() => false)));
  return sent.length > 0 && sent.every(Boolean);
}

/** 근무일 다음 날까지 보고가 없으면 본인에게 보고를 요청한다 (크론). */
export async function weekendReportRequestMail(admin: SupabaseClient, w: WeekendRow): Promise<LeaveMailMessage> {
  const to = await recipientOf(admin, w.user_id);
  const body = `<p style="font-size:14px;line-height:1.7;margin:0 0 12px;">휴일 근무 다음 날까지 보고가 접수되지 않아 안내드립니다.</p>${weekendRows(w, "", [["보고할 내용", "실제 근무 시간과 업무 내용"]]).replace(mailRow("신청자", ""), "")}`;
  return [to, "[연차대장] 휴일 근무 보고 요청", "휴일 근무 보고 요청", fmtMailDate(w.work_on), body, historyPath(w.id), "보고하기"];
}

/** 대표가 보고를 승인하면 리프레시 부여 결과를, 반려하면 사유를 신청자에게 알린다. */
export async function sendWeekendReportResultMail(admin: SupabaseClient, w: WeekendRow & { recognized_hours?: number }, approved: boolean, note: string | null): Promise<boolean> {
  if (!leaveMailLive()) return false;
  const to = await recipientOf(admin, w.user_id);
  const days = Number(w.refresh_days ?? 0);
  const reported = w.hours ?? 0;
  const recognized = w.recognized_hours ?? reported;
  const hours = reported === recognized ? `인정 ${recognized}시간` : `보고 ${reported}시간 → 인정 ${recognized}시간`;
  const lead = approved ? (days > 0 ? "휴일 근무 보고가 승인됐습니다. 사용 기한 안에 쓰지 않은 리프레시는 소멸합니다." : "휴일 근무 보고가 승인됐습니다. 인정 근무 시간이 4시간 미만으로 리프레시 부여 일수는 0.00일입니다.") : "휴일 근무 보고가 반려되었습니다. 내용을 확인해 다시 보고해 주세요.";
  const extra = approved ? [["근무 시간", hours], ["부여 일수", `${days.toFixed(2)}일`], ["사용 기한", days > 0 && w.expires_on ? fmtMailDate(w.expires_on) : "해당 없음"]] : note ? [["반려 사유", note]] : [];
  const body = `<p style="font-size:14px;line-height:1.7;margin:0 0 12px;">${escapeHtml(lead)}</p>${weekendRows(w, "", extra).replace(mailRow("신청자", ""), "")}`;
  return sendLeaveMail(to, approved ? "[연차대장] 리프레시 부여 결과" : "[연차대장] 휴일 근무 보고가 반려되었습니다", approved ? "리프레시 부여 결과" : "휴일 근무 보고 반려", fmtMailDate(w.work_on), body, historyPath(w.id), approved ? "내 내역 보기" : "다시 보고하기");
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
export async function prepareRefreshExpiryMail(admin: SupabaseClient, notice: { id: string; userId: string; expiresOn: string; remaining: number }): Promise<{ key: string; message: LeaveMailMessage } | null> {
  if (!leaveMailLive()) return null;
  const to = await recipientOf(admin, notice.userId);
  if (!to.email) return null;
  const key = `refresh-expiry:${notice.id}:${notice.expiresOn}`;
  if (!(await claimMail(admin, key))) return null;

  const title = "리프레시 만료 안내";
  const body =
    `<table style="width:100%;border-collapse:collapse;">${mailRow("남은 일수", `${notice.remaining.toFixed(2)}일`)}${mailRow("만료일", fmtMailDate(notice.expiresOn))}</table>` +
    `<p style="font-size:14px;line-height:1.7;margin:12px 0 0;">만료일이 지나면 자동으로 소멸됩니다</p>`;
  return { key, message: [to, `[연차대장] ${title}`, title, "리프레시 사용 기한이 30일 남았습니다.", body, historyPath(notice.id), "내 휴일 근무 내역 보기"] };
}
