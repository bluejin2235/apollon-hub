import { approvalLink } from "@/lib/leave/mail-action";
import { projectChanges, type ProjectSnapshot } from "@/lib/leave/project-fields";
import { isActiveStaff, activeStaffFilter } from "./staff-status";
import { healthCheckType, isHealthCheck, isLeaveStaffId } from "./rules";
import { CHANGE_HALF_LABEL, changeDays, readChangeTarget } from "./change-request";
import { loadWeekendApprovals } from "./weekend-approver";
import { nameMap } from "./names";
import { firstDayAmount, kstToday, loadLedger, loadLedgerHolidays, sickAnnualDays } from "./ledger-db";
import { AsyncLocalStorage } from "node:async_hooks";
import { randomUUID } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { Resend, type CreateEmailOptions } from "resend";
import { buildHubEmailShell, toKstDateTimeString, escapeHtml, hubMailUrl } from "@/lib/mail/hub-email";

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

/** 메일 겉모양 선택: accent = 카드 윗띠 색, text = 글자만 보이는 메일 앱용 본문(없으면 bodyHtml 에서 만든다) */
export type LeaveMailLook = { accent?: string; text?: string };
export type LeaveMailMessage = [recipient: MailRecipient, subject: string, title: string, subtitle: string, bodyHtml: string, ctaPath: string, ctaLabel: string, copies?: Pick<CreateEmailOptions, "cc" | "bcc">, approvalPath?: string, look?: LeaveMailLook];

function mailRecipient(recipient: MailRecipient) {
  return typeof recipient === "string" ? { email: recipient } : recipient;
}

function previewDelivery([recipient, subject]: LeaveMailMessage): LeaveMailDelivery {
  const { email, name } = mailRecipient(recipient);
  return {
    originalName: name?.trim() || "이름 미등록",
    originalTo: email,
    deliveredTo: "tjlee@apollonworks.com",
    subject: `[시험] ${subject}`
  };
}

function renderLeaveMail([, , title, subtitle, bodyHtml, ctaPath, ctaLabel, , approvalPath, look]: LeaveMailMessage) {
  const href = leaveMailUrl(ctaPath);
  const actions = approvalPath ? [
    { href: leaveMailUrl(approvalPath), label: "승인" },
    { href, label: "반려 · 의견 쓰기 →", secondary: true }
  ] : [{ href, label: ctaLabel }];
  return {
    html: buildHubEmailShell({ variant: "leave", headerLabel: ctaPath === "/projects" ? "프로젝트 관리" : "연차대장", title, subtitle, bodyHtml, cta: actions, accent: look?.accent }),
    text: [title, subtitle, look?.text ?? plainMailBody(bodyHtml), ...actions.map(a => a.label + "\n" + a.href)].filter(Boolean).join("\n\n")
  };
}

function originalRecipients(deliveries: LeaveMailDelivery[]) {
  return [...new Set(deliveries.map(({ originalName, originalTo }) => `${originalName} <${originalTo}>`))];
}

function recipientBox(names: string[]) {
  return `<table role="presentation" width="100%" align="center" cellpadding="0" cellspacing="0" style="max-width:600px;margin:0 auto 12px;table-layout:fixed;"><tr><td style="background:#f4f4f7;border-radius:8px;padding:10px 14px;color:#616176;font:12px/1.6 sans-serif;word-break:break-all;"><b>원래 받을 사람</b><br>${names.map(escapeHtml).join("<br>")}</td></tr></table>`;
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
    (sections.size > 1 ? recipientBox(originalRecipients(section.deliveries)) : "") + section.html);
  const text = [...sections.values()].map((section) =>
    (sections.size > 1 ? originalRecipients(section.deliveries).join("\n") + "\n" : "") + section.text);
  const { error } = await new Resend(process.env.RESEND_API_KEY as string).emails.send({
    from: process.env.RESEND_FROM_EMAIL as string,
    to: deliveries[0].deliveredTo,
    subject: deliveries.every((delivery) => delivery.subject === deliveries[0].subject) ? deliveries[0].subject : `[시험] ${messages[0][2]}`,
    html: (sections.size === 1 ? recipientBox(originals) : "") + html.join("\n"),
    text: "원래 받을 사람\n" + (sections.size === 1 ? originals.join("\n") + "\n\n" : "") + text.join("\n\n")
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
  const [to, row] = await Promise.all([ceoRecipient(admin), requestDetails(admin, id)]);
  const owner = row?.user_id ? await recipientOf(admin, row.user_id) : { name: ownerEmail };
  await sendLeaveMail(
    to,
    "[연차대장] 병가 사후 진단서가 제출되었습니다",
    "병가 사후 진단서가 제출되었습니다",
    `${owner.name || ownerEmail} 님이 ${startOn}${endOn !== startOn ? ` ~ ${endOn}` : ""} 병가의 사후 진단서를 제출했습니다`,
    `<p style="font-size:14px;line-height:1.7;color:#5A5353;margin:0;">${escapeHtml(to.name || "대표이사")} 님, 대표이사 면담 결과와 사후 진단서를 확인한 뒤 최종 승인해 주세요.</p>` +
      requestTable({ owner, type: row?.leave_type ?? "sick", start: startOn, end: endOn, days: row?.days, reason: row?.reason,
        state: "승인 대기", reviewer: to.name, cert: true, uploadedAt: row?.cert_uploaded_at }),
    inboxPath("sick", id),
    "병가 승인하러 가기"
  );
}

export const KIND_MAIL: Record<string, string> = { sick: "병가", annual: "연차(종일)", half_am: "오전 반차", half_pm: "오후 반차", birthday_half: "생일 반차", congrats: "경조 휴가", menstrual: "보건 휴가", sick_work: "업무상 병가", sick_other: "그 외 병가", weekend: "휴일 근무", health_am: "건강검진 반차(오전)", health_pm: "건강검진 반차(오후)" };
const fmtMailDate = (d: string): string => `${+d.slice(0, 4)}년 ${+d.slice(5, 7)}월 ${+d.slice(8, 10)}일 ${["일", "월", "화", "수", "목", "금", "토"][new Date(`${d}T00:00:00Z`).getUTCDay()]}요일`;
type Fact = [string, string | null | undefined];
type State = "등록" | "수정" | "승인 대기" | "승인" | "완료" | "반려" | "알림";
type Person = { name?: string; dept?: string; position?: string };
const display = (value?: string | null) => value?.trim() || "-";
// 소속과 직위가 같은 글자(예: 대표 · 대표)면 한 번만 쓴다.
const person = (p: Person) => [...new Set([p.name, p.dept, p.position].map(display).filter(value => value !== "-"))].join(" · ");
const daysText = (days?: number | null) => days != null && Number.isFinite(Number(days)) ? Number(days).toFixed(2) + "일" : "-";
const periodOf = (start?: string, end?: string) => !start ? "-" : !end || start === end ? fmtMailDate(start) : fmtMailDate(start) + " ~ " + fmtMailDate(end);
const timeOf = (value?: string) => value && Number.isFinite(Date.parse(value)) ? toKstDateTimeString(Date.parse(value)) : "-";

function statusBadge(state: State) {
  const [bg, color] = {
    등록: ["#daf6e7", "#126440"], 수정: ["#efebff", "#5942cb"],
    "승인 대기": ["#fff2bf", "#795000"], 승인: ["#daf6e7", "#126440"], 완료: ["#daf6e7", "#126440"],
    반려: ["#ffe3e6", "#ac2034"], 알림: ["#ececf1", "#515166"]
  }[state];
  return `<span style="display:inline-block;padding:3px 10px;border-radius:14px;background:${bg};color:${color};font-size:13px;font-weight:700;">${state}</span>`;
}

function mailRow(label: string, value?: string | null) {
  if (display(value) === "-" || value?.trim() === "—") return "";
  return `<tr><td width="36%" valign="top" style="box-sizing:border-box;padding:10px;background:#f5f5f9;color:#616175;border-bottom:1px solid #e8e8ef;font-size:13px;line-height:1.6;word-break:keep-all;">${escapeHtml(label)}</td><td valign="top" style="padding:10px;border-bottom:1px solid #e8e8ef;color:#242438;font-size:14px;line-height:1.6;font-weight:700;overflow-wrap:anywhere;word-break:keep-all;">${escapeHtml(display(value)).replace(/\r?\n/g, "<br>")}</td></tr>`;
}

export function leaveTable(state: State, rows: Fact[], comparison = "") {
  return `<p style="margin:0 0 10px;">${statusBadge(state)}</p>${comparison}
    <table width="100%" cellpadding="0" cellspacing="0" style="table-layout:fixed;border-collapse:collapse;border:1px solid #e8e8ef;">${rows.map(([k, v]) => mailRow(k, v)).join("")}</table>`;
}

export function requestTable(p: {
  owner: Person; type: string; start?: string; end?: string; days?: number | null; reason?: string | null;
  state: State; reviewer?: string; result?: string; note?: string | null; extra?: Fact[]; remaining?: number;
  cert?: boolean; uploadedAt?: string;
}) {
  const rows: Fact[] = [
    ["신청자", person(p.owner)], ["종류", KIND_MAIL[p.type] ?? p.type], ["기간", periodOf(p.start, p.end)],
    ["일수", daysText(p.days)], ["사유", p.reason], ...(p.extra ?? [])
  ];
  if (p.type.startsWith("sick")) rows.push(["진단서 제출", p.cert == null ? "-" : p.cert ? "제출" : "미제출"],
    ["제출 시각", timeOf(p.uploadedAt)]);
  rows.push([p.state === "승인 대기" ? "승인자" : p.state === "반려" ? "반려자" : "처리자", p.reviewer],
    ["처리 결과", p.result === p.state ? null : p.result], ["처리 사유", p.note],
    ["처리 뒤 남은 연차", daysText(p.remaining)]);
  return leaveTable(p.state, rows);
}

// 발송 인수에 없는 신청 정보만 해당 건에서 읽는다. 조회 실패 시에도 안내는 보낸다.
async function requestDetails(admin: SupabaseClient, id: string, userId?: string) {
  const query = admin.from("leave_requests")
    .select("user_id, leave_type, end_on, days, reason, negative_consent_at, cert_uploaded_at, decided_by").eq("id", id);
  if (userId) query.eq("user_id", userId);
  const { data } = await query.maybeSingle();
  if (!data) return null;
  const reviewer = data.decided_by ? (await nameMap(admin, [data.decided_by])).get(data.decided_by) : undefined;
  return { ...data, reviewer };
}

/** 연차·반차가 확정(또는 수정)되면 본인에게 보내는 확인 메일 (시안 08). */
export async function sendLeaveConfirmedMail(
  admin: SupabaseClient,
  userId: string,
  p: { id: string; type: string; startOn: string; endOn: string; days: number; remainingAfter: number; daysInBalanceYear: number; notion: "created" | "skipped" | "failed"; edited?: boolean; approvedNegative?: boolean; balanceYear: string; balance?: NegativeBalance | null }
): Promise<boolean> {
  if (!leaveMailLive()) return false;
  const [to, row] = await Promise.all([recipientOf(admin, userId), requestDetails(admin, p.id, userId)]);
  const kind = KIND_MAIL[p.type] ?? p.type;
  const title = p.approvedNegative ? `마이너스 ${kind} 신청이 승인되었습니다` : `${kind} ${p.edited ? "수정이" : "신청이"} 확정되었습니다`;
  const period = periodOf(p.startOn, p.endOn);
  const body = requestTable({ owner: to, type: p.type, start: p.startOn, end: p.endOn, days: p.days,
    state: p.approvedNegative ? "승인" : "완료", result: title, reviewer: row?.reviewer, reason: row?.reason,
    remaining: p.balance || p.approvedNegative ? undefined : p.remainingAfter,
    extra: p.balance ? negativeBalanceRows(p.balance) : p.approvedNegative ? [] :
      [["신청 전 연차 (" + p.balanceYear + "년 기준)", daysText(p.remainingAfter + p.daysInBalanceYear)]]
  }) + calendarRegistrationMessage(p.notion);
  return sendLeaveMail(to, "[연차대장] " + title, title, period, body, historyPath(p.id), "내 연차 내역 보기");
}

export async function ceoRecipient(admin: SupabaseClient) {
  const { data } = await admin.from("leave_staff").select("user_id").eq("position", "대표").or(activeStaffFilter());
  return { ...await recipientOf(admin, data?.find((row) => isLeaveStaffId(row.user_id))?.user_id, false), ceo: true };
}

type NegativeBalance = Omit<import("./ledger-db").AnnualRequestApproval, "status">;

function negativeBalanceRows(balance: NegativeBalance): Fact[] {
  const rows: Fact[] = [
    ["현재 남은 연차 (" + balance.balanceYear + "년 기준)", daysText(balance.remainingBefore)],
    ["이번 신청으로 늘어나는 마이너스", daysText(balance.negativeDays)],
    ["신청 뒤 누적 마이너스", daysText(balance.cumulativeNegativeDays)]
  ];
  if (balance.balanceReason) rows.push(["잔여 산정 이유", balance.balanceReason]);
  return rows;
}

export async function notifyNegativeRequest(admin: SupabaseClient, userId: string, id: string, type: string, startOn: string, endOn: string, balance: NegativeBalance & { days: number }): Promise<void> {
  if (!leaveMailLive() || !hasLeaveMailSender()) return;
  if (!isLeaveStaffId(userId)) return;
  const [to, owner, row] = await Promise.all([ceoRecipient(admin), recipientOf(admin, userId), requestDetails(admin, id, userId)]);
  const title = "마이너스 연차 승인을 요청했습니다";
  const period = startOn === endOn ? fmtMailDate(startOn) : `${fmtMailDate(startOn)} ~ ${fmtMailDate(endOn)}`;
  await sendLeaveMail(to, "[연차대장] " + title, title, period,
    requestTable({ owner, type, start: startOn, end: endOn, days: balance.days, reason: row?.reason,
      state: "승인 대기", remaining: balance.remainingBefore - balance.days,
      extra: [["신청 전 연차 (" + balance.balanceYear + "년 기준)", daysText(balance.remainingBefore)], ["산정 기준", balance.balanceReason]] }),
    inboxPath("negative", id), "허브에서 처리", undefined,
    await approvalLink(admin, "negative", id, to.id, { user_id: userId, leave_type: type, start_on: startOn, end_on: endOn, days: balance.days }));
}

export async function sendOwnLeaveStatusMail(admin: SupabaseClient, userId: string, id: string, type: string, startOn: string, endOn: string, status: string): Promise<boolean> {
  if (!leaveMailLive() || !hasLeaveMailSender()) return false;
  const to = await recipientOf(admin, userId);
  const kind = KIND_MAIL[type] ?? type;
  const title = `${kind} ${status}`;
  const period = startOn === endOn ? fmtMailDate(startOn) : `${fmtMailDate(startOn)} ~ ${fmtMailDate(endOn)}`;
  const sickApplication = type.startsWith("sick_") && status.endsWith("접수");
  const row = await requestDetails(admin, id, userId);
  const body = requestTable({ owner: to, type, start: startOn, end: endOn, days: row?.days, reason: row?.reason,
    state: sickApplication ? "승인 대기" : status.endsWith("승인") ? "승인" : "완료", result: status,
    cert: row ? !!row.cert_uploaded_at : undefined, uploadedAt: row?.cert_uploaded_at
  }) + (sickApplication
    ? "<p>대표이사에게 면담을 신청해 주세요. 사후 진단서는 병가가 끝난 뒤 내 연차에서 제출해 주세요. 대표이사는 면담 결과와 사후 진단서를 확인한 뒤 최종 승인합니다.</p>"
    : "");
  return sendLeaveMail(to, "[연차대장] " + title, title, period, body, historyPath(id), "내 연차 내역 보기");
}

export async function sendProjectMail(
  admin: SupabaseClient, authorId: string, project: ProjectSnapshot, previous?: ProjectSnapshot, time = Date.now()
): Promise<void> {
  if (!leaveMailLive() || !hasLeaveMailSender()) return;
  const ids = [authorId, project.sv_user_id, project.cd_user_id, previous?.sv_user_id, previous?.cd_user_id];
  const names = await nameMap(admin, ids.filter((id): id is string => !!id));
  const state = previous ? "수정" : "등록";
  const title = previous ? "프로젝트 정보가 수정되었습니다" : "새 프로젝트 코드가 등록되었습니다";
  const subtitle = toKstDateTimeString(time) + " · " + state + " " + (names.get(authorId) || "이름 미등록");
  const rows: Fact[] = [["프로젝트 코드", project.code]];
  const changes = previous ? projectChanges(previous, project, names) : [];
  if (previous && !changes.length) return;
  if (!changes.some(({ key }) => key === "name")) rows.push(["프로젝트명", project.name]);
  if (previous) {
    for (const change of changes) rows.push([change.label, change.text]);
  } else {
    const assigned = (id: string | null) => id ? names.get(id) || "이름 미등록" : "미정";
    rows.push(["유형", project.type], ["상태", project.status], ["SV", assigned(project.sv_user_id)],
      ["CD", assigned(project.cd_user_id)], ["비고", project.note]);
  }
  const body = leaveTable(state, rows.filter(([, value]) => value?.trim() && value.trim() !== "-"));
  const today = kstToday();
  const pageSize = 100;
  const addresses = new Set<string>();
  const messages: LeaveMailMessage[] = [];
  for (let offset = 0; ; offset += pageSize) {
    const { data: staff, error } = await admin.from("leave_staff").select("user_id")
      .lte("hire_date", today).or(activeStaffFilter(today))
      .order("user_id").range(offset, offset + pageSize - 1);
    if (error) throw new Error("프로젝트 공지 메일을 받을 재직자를 확인하지 못했습니다.");
    if (staff.length === 0) break;
    const recipients = staff.filter((row) => isLeaveStaffId(row.user_id));
    if (!recipients.length) {
      if (staff.length < pageSize) break;
      continue;
    }
    const { data: profiles, error: profileError } = await admin.from("profiles").select("id, name, email, status")
      .in("id", recipients.map((row) => row.user_id));
    if (profileError) throw new Error("프로젝트 공지 메일 수신 주소를 확인하지 못했습니다.");
    const byId = new Map(profiles.map((row) => [row.id, row]));
    for (const row of recipients) {
      const profile = byId.get(row.user_id);
      const email = profile?.email?.trim();
      if (!email || !isActiveStaff({ status: profile?.status }) || addresses.has(email.toLowerCase())) continue;
      addresses.add(email.toLowerCase());
      messages.push([{ email, name: profile?.name }, "[프로젝트 관리] " + title + " · " + project.code,
        title, subtitle, body, "/projects", "프로젝트 리스트 보기"]);
    }
    if (staff.length < pageSize) break;
  }
  const failures = (await sendLeaveMailBatch(messages, true)).filter((sent) => !sent).length;
  if (failures) throw new Error(`프로젝트 공지 메일 ${failures}건을 보내지 못했습니다.`);
}

/** 대표가 생일 반차 예외를 승인·반려하면 본인에게 알린다 (순서도 3-1). */
export async function sendBirthdayDecisionMail(admin: SupabaseClient, userId: string, id: string, startOn: string, approved: boolean, note: string | null, notion: "created" | "skipped" | "failed"): Promise<boolean> {
  if (!leaveMailLive()) return false;
  const [to, row] = await Promise.all([recipientOf(admin, userId), requestDetails(admin, id, userId)]);
  const day = fmtMailDate(startOn);
  const body = requestTable({ owner: to, type: "birthday_half", start: startOn, days: 0.5,
    state: approved ? "승인" : "반려", reviewer: row?.reviewer, reason: row?.reason, note,
    extra: [["사용 시간", "오후"]]
  }) + (approved ? calendarRegistrationMessage(notion) : "");
  return sendLeaveMail(to, approved ? "[연차대장] 생일 반차가 승인되었습니다" : "[연차대장] 생일 반차가 반려되었습니다", approved ? "생일 반차 승인" : "생일 반차 반려", day, body, historyPath(id), "내 연차 내역 보기");
}

function calendarRegistrationMessage(notion: "created" | "skipped" | "failed"): string {
  if (notion === "created") return "<p>연차 일정은 노션 통합 캘린더에 등록되었습니다.</p>";
  if (notion === "skipped") return isLeaveMailPreview() ? "<p>노션 등록은 오픈 뒤</p>" : "";
  return "<p>노션 등록에 실패했습니다. 대표에게 알려 주세요.</p>";
}

/** 신규 신청이 반려되면 사유를 본인에게 전달한다. */
export async function sendLeaveRejectionMail(admin: SupabaseClient, userId: string, id: string, type: string, startOn: string, note: string): Promise<boolean> {
  if (!leaveMailLive()) return false;
  const [to, row] = await Promise.all([recipientOf(admin, userId), requestDetails(admin, id, userId)]);
  const title = (KIND_MAIL[type] ?? "휴가") + " 신청이 반려되었습니다";
  return sendLeaveMail(to, "[연차대장] " + title, title, fmtMailDate(startOn),
    requestTable({ owner: to, type, start: startOn, end: row?.end_on, days: row?.days, reason: row?.reason,
      state: "반려", note, reviewer: row?.reviewer, cert: row ? !!row.cert_uploaded_at : undefined, uploadedAt: row?.cert_uploaded_at }),
    historyPath(id), "내 연차 내역 보기");
}

type ChangeInfo = {
  requestedAt?: string;
  consentDays?: number;
  orig: Record<string, unknown> | null;
  target: ReturnType<typeof readChangeTarget>;
  newHalf?: unknown;
};

export function changeComparison(rows: [string, string, string][]) {
  const changes = rows.filter(([, before, after]) => before !== after && display(before) !== "-" && display(after) !== "-");
  if (!changes.length) return "";
  return `<div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:9px;margin:14px 0;padding:12px">
    <b style="color:#5942cb">기존 → 변경</b>${changes.map(([label, before, after]) =>
    `<p style="margin:6px 0 0;color:#64748b">${label}　<s>${escapeHtml(before)}</s> → <b style="color:#10172a">${escapeHtml(after)}</b></p>`).join("")}</div>`;
}

async function changeTable(admin: SupabaseClient, owner: Person, type: string, info: ChangeInfo, state: State, note?: string | null) {
  const { target, orig, newHalf = target.newHalf } = info;
  const cancel = target.requestKind === "cancel";
  const start = String(orig?.work_on ?? orig?.start_on ?? "");
  const end = String(orig?.end_on ?? start);
  const next = target.newStartOn;
  const through = target.newEndOn ?? next;
  const half = newHalf === "am" || newHalf === "pm" || newHalf === "full" ? newHalf : null;
  const newType = !cancel && type.startsWith("half_") && half ? "half_" + half
    : !cancel && isHealthCheck(type) ? healthCheckType(half) ?? type : type;
  const label = (kind: string, portion: unknown) => (KIND_MAIL[kind] ?? kind) +
    (kind === "menstrual" && (portion === "am" || portion === "pm" || portion === "full") ? " · " + CHANGE_HALF_LABEL[portion] : "");
  let days: number | null = cancel ? 0 : null;
  if (!cancel && next && through && type !== "weekend") {
    const holidays = await loadLedgerHolidays(admin);
    if (!holidays.error) {
      const dates = new Set(holidays.data.map(h => h.holiday_on));
      const item = { kind: type, startOn: start, endOn: end, days: Number(orig?.days) };
      days = type === "menstrual" ? half === "full" ? 1 : 0.5 :
        changeDays(item, { kind: newType, startOn: next, endOn: through }, dates, kstToday(), info.requestedAt, orig?.congrats_kind === "birth_spouse");
    }
  }
  const originalDays = orig?.days == null ? null : Number(orig.days);
  const comparison = changeComparison([
    ["날짜", periodOf(start, end), cancel ? "기록 취소" : periodOf(next ?? "", through ?? "")],
    ["종류", label(type, orig?.menstrual_portion), label(newType, cancel ? orig?.menstrual_portion : half)],
    ["일수", daysText(originalDays), daysText(days)]
  ]);
  const annual = ["annual", "half_am", "half_pm"].includes(type);
  const sick = type.startsWith("sick");
  const debit = sick ? sickAnnualDays(type, days, days === originalDays && orig?.annual_days != null ? Number(orig.annual_days) : null) : days;
  const approval = state === "승인 대기" && orig && annual && !cancel && next && through && days != null
    ? { excludeId: String(orig.id), date: next, endOn: through, days, firstDay: firstDayAmount(newType, days) } : undefined;
  const replaceRequest = !approval && state === "승인 대기" && orig && (annual || sick) && debit != null
    ? { id: String(orig.id), date: next ?? start, days: cancel ? 0 : debit } : undefined;
  const ledger = orig ? await loadLedger(admin, String(orig.user_id), kstToday(), { approval, replaceRequest }).catch(() => null) : null;
  const balances = ledger?.approval?.balances;
  return leaveTable(state, [
    ["요청자", person(owner)],
    ["일수", !cancel && days != null && days === originalDays ? daysText(days) : null],
    ["급여 공제 동의", info.consentDays ? "추가 마이너스 연차 " + daysText(info.consentDays) : null], ["요청 사유", target.reason], ["처리 사유", note],
    ["처리 뒤 남은 연차", balances?.map(b => b.year + "년 " + daysText(b.remaining)).join(" · ") ?? daysText(ledger?.totalRemaining)]
  ], comparison);
}

/** 지난 휴가 수정 요청을 대표가 처리하면 본인에게 결과를 알린다 (시안 08_지난날짜 05). */
export async function sendChangeResultMail(admin: SupabaseClient, userId: string, id: string, startOn: string, result: "changed" | "cancelled" | "rejected", newStartOn: string | null, newEndOn: string | null, note: string | null, type: string, info: ChangeInfo): Promise<boolean> {
  if (!leaveMailLive()) return false;
  const to = await recipientOf(admin, userId);
  const day = startOn ? fmtMailDate(startOn) : "";
  const kind = KIND_MAIL[type] ?? "휴가";
  const target = result === "rejected" ? info.target : { ...info.target,
    requestKind: result === "cancelled" ? "cancel" as const : "change" as const, newStartOn, newEndOn };
  const body = await changeTable(admin, to, type, { ...info, target, newHalf: result === "rejected" ? target.newHalf : info.newHalf }, result === "rejected" ? "반려" : "완료", note);
  const title = kind + (result === "changed" ? " 수정 완료" : result === "cancelled" ? " 취소 완료" : " 수정 요청 반려");
  return sendLeaveMail(to, `[연차대장] ${title}`, title, day, body, historyPath(id), "내 연차 내역 보기");
}

/** 지난 휴가를 고쳐 달라는 요청이 오면 대표에게 알린다 (시안 12). 누가·무엇을·어떻게 바꾸려는지 메일에서 다 보이게 한다. */
export async function notifyCeoChangeRequest(admin: SupabaseClient, ownerName: string, changeId: string, type: string, startOn: string, endOn: string): Promise<void> {
  if (!leaveMailLive()) return;
  const to = await ceoRecipient(admin);
  const { data: change } = await admin.from("leave_change_requests").select("*").eq("id", changeId).maybeSingle();
  const row = (change ?? {}) as Record<string, unknown>;
  const target = readChangeTarget(row);
  const weekend = type === "weekend";
  const ownerId = typeof row.user_id === "string" ? row.user_id : "";
  const { data: staff } = ownerId ? await admin.from("leave_staff").select("dept, position").eq("user_id", ownerId).maybeSingle() : { data: null };
  const originalId = String((weekend ? row.weekend_id : row.request_id) ?? "");
  const { data: original } = originalId
    ? await admin.from(weekend ? "leave_weekend_work" : "leave_requests").select("*").eq("id", originalId).maybeSingle()
    : { data: null };
  if (!original || original.user_id !== ownerId || (original.work_on ?? original.start_on) !== startOn || (original.end_on ?? original.work_on) !== endOn) return;
  if (!weekend && original.leave_type !== type) return;
  const orig = original as Record<string, unknown>;
  const body = await changeTable(admin, { name: ownerName, dept: staff?.dept, position: staff?.position },
    type, { orig, target, requestedAt: String(row.created_at), consentDays: Number(row.negative_consent_days) }, "승인 대기");
  const title = (type === "annual" ? "연차" : KIND_MAIL[type] ?? "휴가") + (target.requestKind === "cancel" ? " 취소를 요청했습니다" : " 수정을 요청했습니다");
  await sendLeaveMail(to, "[연차대장] " + title, title, fmtMailDate(kstToday()), body, inboxPath("changes", changeId),
    "허브에서 처리", undefined, await approvalLink(admin, "change", changeId, to.id, row, orig));
}

/* ===== 휴일 근무 메일 (시안 06_휴일근무/08) ===== */
type WeekendRow = { id: string; user_id: string; work_on: string; project: string | null; sv_id: string | null; cd_id?: string | null; project_id?: string | null; reason?: string | null; work_note?: string | null; hours?: number | null; recognized_hours?: number | null; refresh_days?: number | null; expires_on?: string | null };

async function recipientOf(admin: SupabaseClient, id: string | null | undefined, includeStaff = true) {
  if (!id) return { id: undefined, email: "", name: "", ceo: false };
  const { data: p } = await admin.from("profiles").select("email, name, status").eq("id", id).maybeSingle();
  const { data: staff } = await admin.from("leave_staff").select("dept, position, hire_date, leave_date").eq("user_id", id).maybeSingle();
  const email = staff && isActiveStaff({ ...staff, status: p?.status }) && isLeaveStaffId(id) ? String(p?.email ?? "").trim() : "";
  return { id, email, name: String(p?.name ?? ""), dept: includeStaff ? staff?.dept : undefined, position: includeStaff ? staff?.position : undefined, ceo: isLeaveMailPreview() && !!email && staff?.position === "대표" };
}

function weekendTable(w: WeekendRow, owner: Person, state: State, extra: Fact[], reviewer?: string, reason?: string | null, note?: string | null) {
  return requestTable({ owner, type: "weekend", state, reviewer, reason, note,
    extra: [["근무일", fmtMailDate(w.work_on)], ["프로젝트", w.project], ...extra] });
}

function reportFacts(w: WeekendRow): Fact[] {
  const hours = (n?: number | null) => n == null ? "-" : n + "시간";
  return [["업무 내용", w.work_note], w.hours != null && w.recognized_hours != null && Number(w.hours) !== Number(w.recognized_hours)
    ? ["보고 → 인정 시간", hours(w.hours) + " → " + hours(w.recognized_hours)] : ["보고 시간", hours(w.hours)],
    ["부여 리프레시", daysText(w.refresh_days)], ["사용 기한", w.refresh_days && w.expires_on ? fmtMailDate(w.expires_on) : "-"]];
}

export function weekendNotificationIds(teamLeader: string | null | undefined, partLeader: string | null | undefined, sv: string | null) {
  return [...new Set([teamLeader, partLeader, sv].filter((id): id is string => !!id))];
}

async function weekendCircle(admin: SupabaseClient, w: WeekendRow, decision: boolean) {
  const [staff, ceo, approvals] = await Promise.all([
    admin.from("leave_staff").select("*").eq("user_id", w.user_id).maybeSingle(),
    admin.from("leave_staff").select("user_id").eq("position", "대표").or(activeStaffFilter()),
    loadWeekendApprovals(admin, [{ ...w, status: "requested" }])
  ]);
  const approval = approvals.get(w.id)!;
  const ceoIds = new Set((ceo.data ?? []).map((row) => String(row.user_id)));
  const ids = new Set([...ceoIds, ...weekendNotificationIds(staff.data?.leader_id, staff.data?.part_leader_id, approval.projectSvId)]);
  const cdId = w.cd_id ?? approval.projectCdId;
  if (decision && cdId) ids.add(cdId);
  const people = await Promise.all([...ids].filter(isLeaveStaffId).map(async (id) => ({
    ...await recipientOf(admin, id, false), ceo: ceoIds.has(id), inbox: ceoIds.has(id) || (!decision && id === approval.approverId)
  })));
  const recipients = new Map<string, { id?: string; email: string; name: string; inbox: boolean; ceo: boolean }>();
  for (const person of people) {
    const email = person.email.toLowerCase();
    if (email && (!recipients.has(email) || person.inbox)) recipients.set(email, { ...person, email });
  }
  const svId = w.sv_id ?? approval.projectSvId;
  const names = await nameMap(admin, [svId, cdId].filter((id): id is string => !!id)).catch(() => new Map<string, string>());
  const facts: Fact[] = [["SV", names.get(svId ?? "")], ["CD", names.get(cdId ?? "")]];
  return { approval, recipients, facts };
}

export async function notifyWeekendRequest(admin: SupabaseClient, w: WeekendRow, reason: string): Promise<boolean> {
  if (!isLeaveStaffId(w.user_id) || !leaveMailLive() || !hasLeaveMailSender()) return false;
  const [owner, { approval, recipients, facts }] = await Promise.all([recipientOf(admin, w.user_id), weekendCircle(admin, w, false)]);
  const approverName = approval.approverId ? approval.approverName :
    [...recipients.values()].filter((to) => to.ceo && to.name).map((to) => to.name).join(", ") || approval.approverName;
  const messages = await Promise.all([...recipients.values()].map(async (to): Promise<LeaveMailMessage> => {
    // 참조 수신자에게 신청 사유와 반려 의견을 공개하지 않는다.
    const body = weekendTable(w, owner, "승인 대기", facts, approverName, to.inbox ? reason : null);
    return [to, "[연차대장] 휴일 근무 사전 신청 알림", "휴일 근무 사전 신청 알림", fmtMailDate(w.work_on), body, to.inbox ? inboxPath("weekendRequest", w.id) : "/leave/annual", to.inbox ? "허브에서 처리" : "전사 연차대장 보기", undefined,
      to.inbox ? await approvalLink(admin, "pre", w.id, to.id, { work_on: w.work_on, reason, user_id: w.user_id }) : undefined];
  }));
  return (await sendLeaveMailBatch(messages, true)).some(Boolean);
}

export async function sendWeekendDecisionMail(admin: SupabaseClient, w: WeekendRow, approved: boolean, note: string | null, reviewerId: string): Promise<boolean> {
  if (!isLeaveStaffId(w.user_id) || !leaveMailLive()) return false;
  const [applicant, circle, reviewer] = await Promise.all([
    recipientOf(admin, w.user_id),
    weekendCircle(admin, w, true).catch(() => null),
    recipientOf(admin, reviewerId, false).catch(() => null)
  ]);
  const title = "휴일 근무 사전 신청 결과";
  const makeMessage = (to: MailRecipient, applicantCopy: boolean, showNote: boolean, path: string): LeaveMailMessage => {
    const facts: Fact[] = circle?.facts ?? [];
    const body = weekendTable(w, applicant, approved ? "승인" : "반려", facts,
      reviewer?.name || circle?.approval.approverName, showNote ? w.reason : null, showNote ? note : null)
      + (approved ? "<p>승인된 날짜에 휴일 근무를 진행해 주세요.</p>" : "");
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
  const ceo = approval.approverId ? null : await admin.from("leave_staff").select("user_id").eq("position", "대표").or(activeStaffFilter());
  const ids = approval.approverId ? [approval.approverId] : (ceo?.data ?? []).map((row) => String(row.user_id));
  const owner = await recipientOf(admin, w.user_id);
  const title = "휴일 근무 보고 " + approval.stageLabel;
  const messages = await Promise.all([...new Set(ids.filter(isLeaveStaffId))].map(async (id): Promise<LeaveMailMessage> => {
    const to = await recipientOf(admin, id, false);
    const body = weekendTable(w, owner, "승인 대기", reportFacts(w), to.name || approval.approverName, w.reason);
    return [{ ...to, ceo: to.ceo || !approval.approverId }, "[연차대장] " + title, title, fmtMailDate(w.work_on), body, inboxPath("weekendReport", w.id), "허브에서 처리", undefined,
      await approvalLink(admin, approval.stage === "first" ? "first" : "final", w.id, id,
        { work_on: w.work_on, user_id: w.user_id, hours: w.hours, work_note: w.work_note })];
  }));
  const sent = isLeaveMailPreview()
    ? await sendLeaveMailBatch(messages, true)
    : await Promise.all(messages.map((message) => sendLeaveMail(...message).catch(() => false)));
  return sent.length > 0 && sent.every(Boolean);
}

/** 근무일 다음 날까지 보고가 없으면 본인에게 보고를 요청한다 (크론). */
export async function weekendReportRequestMail(admin: SupabaseClient, w: WeekendRow): Promise<LeaveMailMessage> {
  const to = await recipientOf(admin, w.user_id);
  const body = `<p style="font-size:14px;line-height:1.7;margin:0 0 12px;">휴일 근무 다음 날까지 보고가 접수되지 않아 안내드립니다.</p>${weekendTable(w, to, "알림", [...reportFacts(w), ["보고할 내용", "실제 근무 시간과 업무 내용"]], undefined, w.reason)}`;
  return [to, "[연차대장] 휴일 근무 보고 요청", "휴일 근무 보고 요청", fmtMailDate(w.work_on), body, historyPath(w.id), "보고하기"];
}

/** 대표가 보고를 승인하면 리프레시 부여 결과를, 반려하면 사유를 신청자에게 알린다. */
export async function sendWeekendReportResultMail(admin: SupabaseClient, w: WeekendRow, approved: boolean, note: string | null): Promise<boolean> {
  if (!leaveMailLive()) return false;
  const to = await recipientOf(admin, w.user_id);
  const lead = !approved ? "내용을 확인해 다시 보고해 주세요." : w.refresh_days === 0
    ? "인정 근무 시간이 4시간 미만으로 리프레시가 부여되지 않았습니다." : "사용 기한 안에 쓰지 않은 리프레시는 소멸합니다.";
  const body = weekendTable(w, to, approved ? "승인" : "반려", reportFacts(w), undefined, w.reason, note) + `<p>${lead}</p>`;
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
export async function prepareRefreshExpiryMail(admin: SupabaseClient, notice: { id: string; userId: string; expiresOn: string; grantedOn?: string; remaining: number }): Promise<{ key: string; message: LeaveMailMessage } | null> {
  if (!leaveMailLive()) return null;
  const to = await recipientOf(admin, notice.userId);
  if (!to.email) return null;
  const key = `refresh-expiry:${notice.id}:${notice.expiresOn}`;
  if (!(await claimMail(admin, key))) return null;

  const title = "리프레시 만료 안내";
  const body =
    leaveTable("알림", [["대상자", person(to)], ["부여일", periodOf(notice.grantedOn)], ["남은 일수", daysText(notice.remaining)], ["사용 기한", fmtMailDate(notice.expiresOn)]]) +
    `<p style="font-size:14px;line-height:1.7;margin:12px 0 0;">만료일이 지나면 자동으로 소멸됩니다</p>`;
  return { key, message: [to, `[연차대장] ${title}`, title, "리프레시 사용 기한이 30일 남았습니다.", body, historyPath(notice.id), "내 휴일 근무 내역 보기"] };
}
