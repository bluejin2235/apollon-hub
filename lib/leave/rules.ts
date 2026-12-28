// 신청·주말근무 규칙 (순수 함수). 기준: 연차대장_기획.md 2·3·4절
import { addDays, refreshDaysForHours, refreshExpiresOn } from "./calc";
import { activeWeekendStatus, validLeaveDate } from "./edit";

export const LEAVE_REFRESH_12H_FROM = "2026-10-20";
export const LEAVE_TEST_USER_IDS: ReadonlySet<string> = new Set(["7eed06d3-a7c3-45b8-bf77-9b0666b179bd"]);
export const isLeaveStaffId = (id: unknown) => !LEAVE_TEST_USER_IDS.has(String(id));

export const SICK_LEDGER_READER = { name: "양진영", dept: "임원", position: "이사", hireDate: "2020-06-11" } as const;

export function weekendCancellation(status: string, workOn: string, today: string, owner: boolean, ceo: boolean) {
  if ((!owner && !ceo) || workOn < today) return "forbidden";
  return activeWeekendStatus(status) ? "allowed" : "invalid_status";
}

/**
 * 건강검진 반차 (블루진 12-28): 반일만 · 연차 차감 없음 · 신청 즉시 확정. 사유 · 검진 결과는 받지도 저장하지도 않는다.
 * 오전 · 오후를 종류 값으로 나눠 둔다 (반차의 half_am · half_pm 과 같은 방식).
 */
export type HealthCheckType = "health_am" | "health_pm";
export const HEALTH_CHECK_TYPES: readonly HealthCheckType[] = ["health_am", "health_pm"];
export const HEALTH_CHECK_LABEL = "건강검진 반차";
export const HEALTH_CHECK_DB_PENDING = "건강검진 반차 저장에 필요한 데이터베이스 변경이 아직 적용되지 않았습니다.";
export const isHealthCheck = (type: unknown): type is HealthCheckType => type === "health_am" || type === "health_pm";
export const healthCheckHalf = (type: HealthCheckType): "am" | "pm" => type === "health_am" ? "am" : "pm";
export const healthCheckType = (half: unknown): HealthCheckType | null => half === "am" ? "health_am" : half === "pm" ? "health_pm" : null;
/** 「건강검진 반차 · 오전」처럼 시간까지 붙인 이름. 건강검진 반차가 아니면 null */
export const healthCheckText = (type: unknown): string | null =>
  isHealthCheck(type) ? `${HEALTH_CHECK_LABEL} · ${type === "health_am" ? "오전" : "오후"}` : null;

export type LeaveType = "annual" | "half_am" | "half_pm" | "birthday_half" | "congrats" | "sick_work" | "sick_other" | HealthCheckType;
export const LEAVE_TYPES: LeaveType[] = ["annual", "half_am", "half_pm", "birthday_half", "congrats", "sick_work", "sick_other", "health_am", "health_pm"];
/** 연차 잔여에서 빼지 않는 종류 (장부 · 마이너스 · 이월 계산에 들어가지 않는다) */
export const NO_DEDUCT_TYPES: readonly string[] = ["congrats", "birthday_half", "menstrual", "health_am", "health_pm"];
export const LEAVE_TYPE_LABEL: Record<LeaveType, string> = {
  annual: "연차",
  half_am: "오전 반차",
  half_pm: "오후 반차",
  birthday_half: "생일 반차",
  congrats: "경조 휴가",
  sick_work: "병가(업무 관련)",
  sick_other: "병가(그 외)",
  health_am: "건강검진 반차(오전)",
  health_pm: "건강검진 반차(오후)"
};
/** 노션 통합 캘린더 「유형」 칸 값 (건강검진 반차는 이미 있는 반차 값으로 넣고, 일정 이름에 「건강검진 반차」를 적는다) */
export const NOTION_TYPE: Record<LeaveType, string> = {
  annual: "연차",
  half_am: "오전 반차",
  half_pm: "오후 반차",
  birthday_half: "생일 반차",
  congrats: "경조휴가",
  sick_work: "연차",
  sick_other: "연차",
  health_am: "오전 반차",
  health_pm: "오후 반차"
};

const dow = (d: string): number => new Date(`${d}T00:00:00Z`).getUTCDay(); // 0 일 · 6 토
export const isWeekend = (d: string): boolean => dow(d) === 0 || dow(d) === 6;
export const isLeaveOffDay = (date: string, holidays: ReadonlySet<string>) => isWeekend(date) || holidays.has(date);

export function businessDayOnOrBefore(date: string, holidays: ReadonlySet<string>): string {
  while (isLeaveOffDay(date, holidays)) date = addDays(date, -1);
  return date;
}

export function validLeaveRange(startOn: string, endOn: string) {
  return validLeaveDate(startOn) && validLeaveDate(endOn) && startOn <= endOn &&
    Date.parse(endOn) - Date.parse(startOn) < 400 * 86400000;
}

export function workdayRange(startOn: string, endOn: string, holidays: ReadonlySet<string>) {
  if (!validLeaveRange(startOn, endOn)) return null;
  let first = "";
  let last = "";
  let days = 0;
  for (let date = startOn, guard = 0; date <= endOn && guard < 400; date = addDays(date, 1), guard++) {
    if (isWeekend(date) || holidays.has(date)) continue;
    if (!first) first = date;
    last = date;
    days++;
  }
  return days > 0 ? { first, last, days } : null;
}

/** 시작~끝 사이 평일 수 (전사연휴 제외). 반차류는 하루만, 0.5 */
/**
 * 연차: 평일만(전사연휴 제외). 반차류: 하루 0.5.
 * 경조휴가(위키 규정): 기간 안에 휴일·휴무일이 끼어도 그날까지 휴가 일수로 센다(달력 일수). 예외: 배우자 출산휴가 10일은 평일만 센다(opts.weekdaysOnly).
 * 1일짜리 경조휴가는 그날이 평일일 때만 준다.
 */
export function requestDays(type: LeaveType, startOn: string, endOn: string, holidays: Set<string>, opts: { weekdaysOnly?: boolean } = {}): number | null {
  if (!validLeaveRange(startOn, endOn)) return null;
  if (type === "congrats") {
    if (startOn === endOn) return isWeekend(startOn) || holidays.has(startOn) ? null : 1;
    if (opts.weekdaysOnly) return requestDays("annual", startOn, endOn, holidays);
    return Math.round((Date.parse(endOn + "T00:00:00Z") - Date.parse(startOn + "T00:00:00Z")) / 86400000) + 1;
  }
  if (type === "half_am" || type === "half_pm" || type === "birthday_half" || isHealthCheck(type)) {
    if (startOn !== endOn || isLeaveOffDay(startOn, holidays)) return null;
    return 0.5;
  }
  return workdayRange(startOn, endOn, holidays)?.days ?? null;
}

/* ---------- 주말근무 승인: SV + 조직장 둘 다 ---------- */
export type Seat = "sv" | "leader";
export type StaffLine = { svId: string | null; leaderId: string | null }; // svId: 이 신청 건에서 신청자가 고른 SV · leaderId: 직원별 고정 조직장
export const SV_POSITIONS = ["대표", "이사", "팀장"];

/**
 * 그 자리를 승인할 수 있는 사람: 신청자의 SV/조직장 본인.
 * 신청자가 그 자리 본인이거나(자기 승인 금지) 그 자리가 비어 있으면 대표가 대신 승인한다.
 * 신청자 본인은 어느 자리도 승인할 수 없다.
 */
export function canApproveSeat(seat: Seat, applicantId: string, approverId: string, approverIsCeo: boolean, line: StaffLine): boolean {
  if (approverId === applicantId) return false;
  const seatId = seat === "sv" ? line.svId : line.leaderId;
  if (seatId && seatId !== applicantId) return approverId === seatId; // 정해진 SV·조직장 본인만
  return approverIsCeo; // 자리 본인이 신청자이거나 비어 있음 → 대표가 대신
}

export type WeekendStatus = "requested" | "approved" | "reported" | "done" | "rejected" | "cancelled";
export const bothApproved = (w: { sv_approved_at: string | null; leader_approved_at: string | null }): boolean => !!w.sv_approved_at && !!w.leader_approved_at;

/** 근무 뒤 기록 → 지급일수·소멸일 */
export function completeWeekend(workOn: string, hours: number): { refreshDays: number; expiresOn: string } | null {
  if (!Number.isFinite(hours) || hours < 0 || hours > 24) return null;
  return { refreshDays: refreshDaysForHours(hours, workOn), expiresOn: refreshExpiresOn(workOn) };
}
