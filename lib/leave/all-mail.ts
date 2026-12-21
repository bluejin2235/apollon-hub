// 확정된 휴가·휴일 근무의 등록 · 수정 · 취소를 전 직원(all@)에게 한 줄로 알린다.
// 노션 통합 캘린더에 반영하는 시점과 같은 곳에서 부른다(휴일 근무는 사전 승인 때). 사유 · 병명 · 진단 · 연락처는 넣지 않는다.
// 미리보기·로컬에서는 sendLeaveMail 이 받는 사람을 시험 주소로 바꾸므로 all@ 로 나가지 않는다.
// 실패해도 신청 처리를 막지 않는다(예외를 밖으로 던지지 않음).
import type { SupabaseClient } from "@supabase/supabase-js";
import { claimMail, hasLeaveMailSender, leaveMailLive, releaseMail, sendLeaveMail } from "@/lib/leave/mail";
import { escapeHtml } from "@/lib/mail/hub-email";

export const ALL_STAFF_EMAIL = "all@apollonworks.com";
/** 「연차대장 보기」 버튼: 받는 사람 본인의 연차 기록 */
export const ALL_STAFF_CTA_PATH = "/leave/annual/history";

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
  congrats: "경조 휴가", menstrual: "보건 휴가", sick_work: "병가", sick_other: "병가", weekend_work: "휴일 근무"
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
  else if (n.type === "weekend_work") body = `${who} ${start} 휴일 근무를 합니다.`;
  else if (n.type === "sick_work" || n.type === "sick_other") body = multi ? `${who} ${start}부터 ${shortDate(n.endOn as string)}까지 병가입니다.` : `${who} ${start} 병가입니다.`;
  else body = multi ? `${who} ${start}부터 ${shortDate(n.endOn as string)}까지 ${kind}를 사용합니다.` : `${who} ${start} ${kind}를 사용합니다.`;
  return `${body} 업무에 참고해 주세요.`;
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
      `<p style="margin:0;font-size:15px;line-height:1.7;word-break:keep-all;">${escapeHtml(allStaffSentence(n, name))}</p>`,
      ALL_STAFF_CTA_PATH,
      "연차대장 보기"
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