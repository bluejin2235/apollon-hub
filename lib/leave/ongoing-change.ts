// 진행 중 연차(오늘 걸친 연차)의 「연차 수정 요청」 규칙 (블루진 12-24 시안 승인).
// 취소 · 종류 바꾸기(연차 종일 / 오전 반차 / 오후 반차) · 날짜 · 기간 바꾸기(늘리기 · 줄이기)를 요청으로 받고,
// 대표이사가 승인해야 반영된다. 이미 쓴 날도 대표 승인으로 바꿀 수 있다.
import { addDays } from "./calc";
import { isLeaveOffDay, requestDays, validLeaveRange } from "./rules";
import type { ChangeHalf } from "./change-request";

export type AnnualKind = "annual" | "half_am" | "half_pm";
export type OngoingChoice = "cancel" | "kind" | "dates";

export const ANNUAL_KINDS: readonly AnnualKind[] = ["annual", "half_am", "half_pm"];
export const isAnnualKind = (kind: unknown): kind is AnnualKind => ANNUAL_KINDS.includes(kind as AnnualKind);
export const HALF_OF: Record<AnnualKind, ChangeHalf> = { annual: "full", half_am: "am", half_pm: "pm" };
export const ANNUAL_KIND_LABEL: Record<AnnualKind, string> = { annual: "연차(종일)", half_am: "오전 반차", half_pm: "오후 반차" };

export function kindForHalf(half: unknown, fallback: AnnualKind): AnnualKind {
  return half === "full" ? "annual" : half === "am" ? "half_am" : half === "pm" ? "half_pm" : fallback;
}

/** 시작일 · 끝나는 날 · 사용 시간이 연차 종류로 맞는지. 반차는 첫날이 반나절이고 다음 날부터는 종일로 센다. */
export function validAnnualChange(start: string, end: string, half: unknown) {
  return validLeaveRange(start, end) && (half == null || half === "full" || half === "am" || half === "pm");
}

/** 바뀐 뒤 차감 일수. 쉬는 날만 고르면 null. */
export function annualChangeDays(kind: AnnualKind, start: string, end: string, holidays: Set<string>,
  original?: { kind: string; startOn: string; endOn?: string; days: number }) {
  if (!validLeaveRange(start, end)) return null;
  if (kind === "half_am" || kind === "half_pm") {
    if (isLeaveOffDay(start, holidays)) return null;
    return start === end ? 0.5 : 0.5 + (requestDays("annual", addDays(start, 1), end, holidays) ?? 0);
  }
  const days = requestDays("annual", start, end, holidays);
  if (days == null) return null;
  // 첫날이 소수(예: 0.25)인 여러 날 옛 기록은 날짜를 옮겨도 첫날 일수를 유지한다 (기존 changeDays 규칙과 같음)
  const fraction = original?.kind === "annual" && !!original.endOn && original.startOn < original.endOn ? original.days % 1 : 0;
  if (!fraction) return days;
  return isLeaveOffDay(start, holidays) ? null : days - 1 + fraction;
}

/** 수정 요청 버튼이 안 눌리는 이유 (시안 문구 그대로). 보낼 수 있으면 "" */
export function blockedReason(p: { choice: OngoingChoice | null; changed: boolean; reason: string; negativeDays: number; consent: boolean; invalid?: string }) {
  if (!p.choice || !p.changed) return "바꿀 내용을 먼저 고르세요";
  if (p.invalid) return p.invalid;
  if (!p.reason.trim()) return "사유를 적어 주세요";
  if (p.negativeDays > 0 && !p.consent) return "급여 공제에 동의해 주세요";
  return "";
}
