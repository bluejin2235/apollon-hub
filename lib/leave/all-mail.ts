// 확정된 휴가·휴일 근무의 등록 · 수정 · 취소를 전 직원(all@)에게 한 줄로 알린다.
// 노션 통합 캘린더에 반영하는 시점과 같은 곳에서 부른다(휴일 근무는 사전 승인 때). 사유 · 병명 · 진단 · 연락처는 넣지 않는다.
// 미리보기·로컬에서는 sendLeaveMail 이 받는 사람을 시험 주소로 바꾸므로 all@ 로 나가지 않는다.
// 실패해도 신청 처리를 막지 않는다(예외를 밖으로 던지지 않음).
import type { SupabaseClient } from "@supabase/supabase-js";
import { claimMail, hasLeaveMailSender, leaveMailLive, releaseMail, sendLeaveMail } from "@/lib/leave/mail";
import { escapeHtml } from "@/lib/mail/hub-email";

export const ALL_STAFF_EMAIL = "all@apollonworks.com";
/** 「연차대장 보기」 버튼: 전사 연차대장(달력) */
export const ALL_STAFF_CTA_PATH = "/leave/annual";

export type AllStaffAction = "등록" | "수정" | "취소";
export type AllStaffNotice = {
  source: "req" | "wk";
  id: string;
  userId: string;
  type: string;
  startOn: string;
  endOn?: string | null;
  days?: number | string | null;
  action: AllStaffAction;
  /** 같은 건의 서로 다른 변경을 구분하는 값(이전 상태 · 수정 요청 id · 처리 시각). 같은 값이면 한 번만 보낸다. */
  stamp?: string;
};

const KIND: Record<string, string> = {
  annual: "연차", half_am: "오전 반차", half_pm: "오후 반차", birthday_half: "생일 반차",
  congrats: "경조 휴가", menstrual: "보건 휴가", sick_work: "병가", sick_other: "병가", weekend_work: "휴일 근무",
  health_am: "건강검진 반차", health_pm: "건강검진 반차"
};


export const allStaffKind = (type: string): string => KIND[type] ?? "휴가";

const WEEKDAY = "일월화수목금토";
function shortDate(date: string): string {
  const [y, m, d] = date.split("-").map(Number);
  return `${m}/${d}(${WEEKDAY[new Date(Date.UTC(y, m - 1, d)).getUTCDay()]})`;
}

export function allStaffSummary(n: AllStaffNotice, name: string): string {
  const when = n.endOn && n.endOn !== n.startOn ? `${shortDate(n.startOn)}~${shortDate(n.endOn)}` : shortDate(n.startOn);
  const days = n.days === null || n.days === undefined || n.days === "" || !Number.isFinite(Number(n.days)) ? "" : ` ${Number(n.days)}일`;
  return `[${allStaffKind(n.type)}] ${name} — ${when}${days} · ${n.action}`;
}

/** 메일 본문 한 문장(블루진 확정 문구 12-21). 하루짜리는 날짜 하나, 기간이면 「부터 ~ 까지」. */
export function allStaffSentence(n: AllStaffNotice, name: string): string {
  const start = shortDate(n.startOn);
  const multi = !!n.endOn && n.endOn !== n.startOn;
  const range = multi ? `${start}~${shortDate(n.endOn as string)}` : start;
  const kind = allStaffKind(n.type);
  const who = `${name}님이`;
  let body: string;
  if (n.action === "취소") body = `${who} ${range} ${kind}를 취소하였습니다.`;
  else if (n.action === "수정") body = `${who} ${kind}를 ${range}로 변경하였습니다.`;
  else if (n.type === "half_am" || n.type === "half_pm") body = `${who} ${start} ${n.type === "half_am" ? "오전" : "오후"}에 반차를 사용합니다.`;
  else if (n.type === "health_am" || n.type === "health_pm") body = `${who} ${start} ${n.type === "health_am" ? "오전" : "오후"}에 ${kind}를 사용합니다.`;
  else if (n.type === "weekend_work") body = `${who} ${start} 휴일 근무를 합니다.`;
  else if (n.type === "sick_work" || n.type === "sick_other") body = multi ? `${who} ${start}부터 ${shortDate(n.endOn as string)}까지 병가입니다.` : `${who} ${start} 병가입니다.`;
  else body = multi ? `${who} ${start}부터 ${shortDate(n.endOn as string)}까지 ${kind}를 사용합니다.` : `${who} ${start} ${kind}를 사용합니다.`;
  return `${body} 업무에 참고해 주세요.`;
}

// ── 메일 카드(안1 · 제목 확장형, 12-21 블루진 확정) ──
const CHIP: Record<string, { fg: string; bg: string }> = {
  annual: { fg: "#5737c6", bg: "#eee9ff" },
  half_am: { fg: "#076641", bg: "#d9f5e7" }, half_pm: { fg: "#076641", bg: "#d9f5e7" }, birthday_half: { fg: "#076641", bg: "#d9f5e7" },
  menstrual: { fg: "#a02965", bg: "#fce4f0" },
  health_am: { fg: "#0b6477", bg: "#d8f3f8" }, health_pm: { fg: "#0b6477", bg: "#d8f3f8" },
  weekend_work: { fg: "#994407", bg: "#ffebd5" },
  congrats: { fg: "#2159af", bg: "#e0edff" },
  sick_work: { fg: "#475267", bg: "#e8ebf1" }, sick_other: { fg: "#475267", bg: "#e8ebf1" }
};
const CANCEL_CHIP = { fg: "#b52535", bg: "#ffe4e6" };
export const ALL_STAFF_ACCENT = { normal: "#573cca", cancel: "#c83b47" };

/** 카드 셋째 줄(동사). 확정 문구와 뜻이 같게: 칩이 종류를, 큰 날짜가 날짜를 맡는다. */
export function allStaffVerb(n: AllStaffNotice): string {
  if (n.action === "취소") return "취소하였습니다.";
  if (n.action === "수정") return "위 날짜로 변경하였습니다.";
  if (n.type === "weekend_work") return "휴일 근무를 합니다.";
  if (n.type === "sick_work" || n.type === "sick_other") return "병가입니다.";
  return "사용합니다.";
}

const formatDays = (days: AllStaffNotice["days"]) =>
  days === null || days === undefined || days === "" || !Number.isFinite(Number(days)) ? "" : `${Number(days)}일`;

/** 메일 카드 본문(표 + 인라인 CSS). 이름 / 큰 날짜 + 종류 칩 + 일수 / 동사 + 「업무에 참고해 주세요.」 */
export function allStaffCardHtml(n: AllStaffNotice, name: string): string {
  const cancel = n.action === "취소";
  const multi = !!n.endOn && n.endOn !== n.startOn;
  const chip = cancel ? CANCEL_CHIP : CHIP[n.type] ?? CHIP.annual;
  const strike = cancel ? "text-decoration:line-through;" : "";
  const dateStyle = `display:inline-block;vertical-align:middle;font-size:${multi ? 24 : 34}px;line-height:${multi ? 37 : 47}px;font-weight:700;letter-spacing:-1px;color:#242438;white-space:nowrap;${strike}`;
  const date = multi
    ? `${escapeHtml(shortDate(n.startOn))}<span style="font-weight:400;color:#74748b;"> ~ </span>${escapeHtml(shortDate(n.endOn as string))}`
    : escapeHtml(shortDate(n.startOn));
  const days = cancel || n.type === "weekend_work" ? "" : formatDays(n.days);
  const sentence = escapeHtml(allStaffSentence(n, name));
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-spacing:0;border-collapse:separate;word-break:keep-all;" aria-label="${sentence}" title="${sentence}">
<tr><td style="padding:4px 0 0;font-size:21px;line-height:30px;font-weight:500;letter-spacing:-0.7px;color:#242438;">${escapeHtml(name)}님이</td></tr>
<tr><td style="padding:5px 0 10px;font-size:1px;line-height:47px;"><span style="${dateStyle}">${date}</span><span style="display:inline-block;vertical-align:middle;width:12px;">&nbsp;</span><span style="display:inline-block;vertical-align:middle;white-space:nowrap;"><span style="display:inline-block;vertical-align:middle;padding:0 11px;border-radius:7px;color:${chip.fg};background-color:${chip.bg};font-size:16px;line-height:32px;font-weight:700;letter-spacing:-0.4px;white-space:nowrap;">${escapeHtml(allStaffKind(n.type))}</span>${days ? `<span style="display:inline-block;vertical-align:middle;font-size:15px;font-weight:600;line-height:24px;letter-spacing:-0.35px;margin-left:9px;color:#626277;">${escapeHtml(days)}</span>` : ""}</span></td></tr>
<tr><td style="font-size:16px;line-height:26px;font-weight:600;letter-spacing:-0.5px;color:#242438;">${escapeHtml(allStaffVerb(n))} <span style="color:#626277;font-weight:400;">업무에 참고해 주세요.</span></td></tr>
</table>`;
}

/** 휴일 근무 알림. 등록은 건 · 근무일마다 한 번(같은 날로 다시 승인돼도 중복 없음). */
export const weekendNotice = (id: string, userId: string, workOn: string, action: AllStaffAction): AllStaffNotice =>
  ({ source: "wk", id, userId, type: "weekend_work", startOn: workOn, action });

/** 근무일 변경 알림이 나간 뒤 그 날짜로 다시 사전 승인될 때 등록 알림이 또 나가지 않게 미리 잡아 둔다. */
export async function holdWeekendRegistration(admin: SupabaseClient, id: string, userId: string, workOn: string): Promise<void> {
  await claimMail(admin, allStaffMailKey(weekendNotice(id, userId, workOn, "등록"))).catch(() => false);
}

/** 같은 건 · 같은 변경의 알림은 한 번만 보낸다(다시 시도해도 중복 없음). */
export const allStaffMailKey = (n: AllStaffNotice): string =>
  ["all", n.source, n.id, n.action, n.type, n.startOn, n.endOn ?? n.startOn, n.days ?? "", n.stamp ?? ""].join(":");

/** 보내기 직전에 일정이 아직 그대로인지 본다(노션 등록 중 취소·수정된 건에 지난 내용의 알림이 나가지 않게). */
async function stillActive(admin: SupabaseClient, n: AllStaffNotice): Promise<boolean> {
  if (n.action === "취소") return true;
  if (n.source === "req") {
    const { data, error } = await admin.from("leave_requests").select("status, start_on, end_on").eq("id", n.id).maybeSingle();
    if (error || !data) return false;
    return data.status === "confirmed" && data.start_on === n.startOn && data.end_on === (n.endOn ?? n.startOn);
  }
  const { data, error } = await admin.from("leave_weekend_work").select("status, work_on").eq("id", n.id).maybeSingle();
  if (error || !data || data.work_on !== n.startOn) return false;
  // 휴일 근무: 등록 = 사전 승인 이후, 수정 = 근무일을 바꿔 다시 신청 상태가 된 경우 포함
  return (n.action === "수정" ? ["requested", "approved", "reported", "done"] : ["approved", "reported", "done"]).includes(String(data.status));
}

async function deliver(admin: SupabaseClient, n: AllStaffNotice): Promise<boolean> {
  if (!leaveMailLive() || !hasLeaveMailSender()) return false;
  if (!(await stillActive(admin, n))) return false;
  const { data: profile, error: profileError } = await admin.from("profiles").select("name").eq("id", n.userId).maybeSingle();
  const name = String(profile?.name ?? "").trim();
  if (profileError || !name) return false; // 누구인지 모르는 알림은 보내지 않는다
  const key = allStaffMailKey(n);
  if (!(await claimMail(admin, key))) return false;
  let sent = false;
  try {
    // 제목줄은 요약, 메일 안에는 큰 제목·작은 글씨 없이 한 문장 + 버튼만
    sent = await sendLeaveMail(
      { email: ALL_STAFF_EMAIL, name: "전 직원" },
      allStaffSummary(n, name),
      "",
      "",
      allStaffCardHtml(n, name),
      ALL_STAFF_CTA_PATH,
      "연차대장 보기",
      undefined,
      undefined,
      { accent: n.action === "취소" ? ALL_STAFF_ACCENT.cancel : ALL_STAFF_ACCENT.normal, text: allStaffSentence(n, name) }
    );
  } catch {
    sent = false;
  }
  if (!sent) await releaseMail(admin, key).catch(() => undefined);
  return sent;
}

/** 전사 알림 대기 한도. 넘으면 신청 처리는 그대로 끝내고(보내는 중인 메일은 계속 진행), 이 호출은 false 로 돌아온다. */
export const ALL_STAFF_WAIT_MS = 8000;

export async function notifyAllStaff(admin: SupabaseClient, n: AllStaffNotice): Promise<boolean> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      deliver(admin, n).catch(() => false),
      new Promise<boolean>((resolve) => { timer = setTimeout(() => resolve(false), ALL_STAFF_WAIT_MS); })
    ]);
  } catch {
    return false;
  } finally {
    if (timer) clearTimeout(timer);
  }
}