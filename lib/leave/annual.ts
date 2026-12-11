// 연차·반차 새 화면(UI설계 01_연차반차)이 쓰는 공통 타입·계산. 순수 함수 — 서버·화면 둘 다 쓴다.
import { addDays } from "./calc";
import { isWeekend, requestDays, type LeaveType } from "./rules";

/** 새 화면에서 다루는 종류 (생일 반차·마이너스는 다음 차례) */
export type AnnualKind = "annual" | "half_am" | "half_pm";
export const ANNUAL_KINDS: AnnualKind[] = ["annual", "half_am", "half_pm"];
export const KIND_TEXT: Record<string, string> = { annual: "연차(종일)", half_am: "오전 반차", half_pm: "오후 반차", birthday_half: "생일 반차" };
export const KIND_COST: Record<AnnualKind, number> = { annual: 1, half_am: 0.5, half_pm: 0.5 };
/** 신청 목록에 나오는 종류 (경조·병가는 기존 신청 화면) */
export const LIST_TYPES: LeaveType[] = ["annual", "half_am", "half_pm", "birthday_half"];

export type MyLeave = {
  id: string;
  type: LeaveType;
  startOn: string;
  endOn: string;
  days: number;
  requestReason?: string | null;
  /** 지난 휴가에 「대표에게 요청」을 보낸 뒤 아직 처리되지 않았으면 true */
  changeRequested: boolean;
};
/** 대표 승인 대기·반려된 생일 반차 예외 신청 (순서도 3-1) */
export type PendingLeave = { id: string; type: LeaveType; startOn: string; endOn: string; days: number; status: "requested" | "rejected"; note: string | null; requestReason?: string | null };
export type TeamEvent = { date: string; userId: string; name: string; kind: "whole" | "morning" | "afternoon" | "sick" | "congrats" | "birthday_half" | "refresh" | "other" };
export type TeamBirthday = { userId: string; name: string; month: number; day: number };
export type HolidayRow = { date: string; label: string | null; kind: string };

export type StaffBalance = {
  userId: string;
  name: string;
  dept: string | null;
  remaining: number;
  grant: number;
  carryGiven: number;
  refreshRemaining: number;
  refreshGiven: number; // 장부에 있는 리프레시 전체 일수(쓴 것 포함)
  used: number;
};

export type AnnualOverview = {
  asOf: string;
  me: { name: string; dept: string | null; position: string | null; hireDate: string | null; birthday: string | null };
  pending: PendingLeave[];
  balance: {
    remaining: number;
    grant: number;
    carry: number;
    carryGiven?: number; // 올해 받은 이월 일수(쓴 것 포함). carry 는 아직 남은 이월분
    carryNote: string | null;
    grantNote: string;
    used: number;
    usedPast: number;
    usedPlanned: number;
    refreshRemaining: number;
    sample: boolean;
  };
  mine: MyLeave[];
  holidays: HolidayRow[];
};

export type AnnualTeam = {
  asOf: string;
  everyone: StaffBalance[];
  team: TeamEvent[];
  birthdays?: TeamBirthday[]; // 재직자 생일(월·일). 달력에 해마다 표시
};

/* ---------- 표시 ---------- */
export const fmt = (n: number): string => `${(Number.isFinite(n) ? n : 0).toFixed(2)}일`;
const WEEK = ["일", "월", "화", "수", "목", "금", "토"];
export const dowOf = (d: string): number => new Date(`${d}T00:00:00Z`).getUTCDay();
export const dateFull = (d: string): string => `${+d.slice(0, 4)}년 ${+d.slice(5, 7)}월 ${+d.slice(8, 10)}일 ${WEEK[dowOf(d)]}요일`;
export const dateShort = (d: string): string => `${+d.slice(5, 7)}월 ${+d.slice(8, 10)}일`;
export const rangeFull = (a: string, b: string): string => (a === b ? dateFull(a) : `${dateFull(a)} ~ ${dateFull(b)}`);
/** 한국 이름에서 성을 뺀 이름표 (캘린더 칸이 좁아서). 두 글자 이름은 그대로 */
export const givenName = (full: string): string => (full.length >= 3 ? full.slice(1) : full);

/* ---------- 달력 ---------- */
export type CalCell = { date: string; day: number; out: boolean; weekend: boolean };
/** 월요일 시작 달력 칸. month 는 1~12 */
export function monthGrid(year: number, month: number): CalCell[] {
  const first = `${year}-${String(month).padStart(2, "0")}-01`;
  const lead = (dowOf(first) + 6) % 7;
  const daysIn = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const total = Math.ceil((lead + daysIn) / 7) * 7;
  const cells: CalCell[] = [];
  for (let i = 0; i < total; i++) {
    const date = addDays(first, i - lead);
    cells.push({ date, day: +date.slice(8, 10), out: +date.slice(5, 7) !== month, weekend: isWeekend(date) });
  }
  return cells;
}

/** 쉴 수 없는 날(주말·공휴일·전사연휴)인가 */
export const isOffDay = (d: string, holidays: Set<string>): boolean => isWeekend(d) || holidays.has(d);

/** 선택한 기간의 달력 일수와 계산 결과. 쉴 평일이 없으면 days 는 null */
export function calcRequest(kind: AnnualKind, startOn: string, endOn: string, holidays: Set<string>): { span: number; days: number | null } {
  const e = kind === "annual" ? endOn : startOn;
  const span = Math.round((Date.parse(`${e}T00:00:00Z`) - Date.parse(`${startOn}T00:00:00Z`)) / 86400000) + 1;
  return { span, days: requestDays(kind, startOn, e, holidays) };
}

/** 이 날짜에 이미 있는(확정된) 내 휴가. 수정 중인 건은 빼고 본다 */
export function findOverlap(mine: MyLeave[], startOn: string, endOn: string, exceptId?: string): MyLeave | null {
  return mine.find((m) => m.id !== exceptId && m.startOn <= endOn && m.endOn >= startOn) ?? null;
}

/** 입사 1년 미만 월별 발생일: 입사일과 같은 날이 매월 온다 (최대 11) */
export function accrualDates(hireDate: string, onDate: string): { done: string[]; next: string | null } {
  const [hy, hm, hd] = hireDate.split("-").map(Number);
  const out: string[] = [];
  for (let k = 1; k <= 11; k++) {
    const y = hy + Math.floor((hm - 1 + k) / 12);
    const m = ((hm - 1 + k) % 12) + 1;
    out.push(`${y}-${String(m).padStart(2, "0")}-${String(hd).padStart(2, "0")}`);
  }
  return { done: out.filter((d) => d <= onDate), next: out.find((d) => d > onDate) ?? null };
}
