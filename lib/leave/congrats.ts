// 경조휴가 일수표와 계산 (순수 함수). 기준: 허브 위키 「02 연차 및 휴가 가이드」 8판 (D:\Dev\hub-leave\경조휴가_병가_규정.md)
import { addDays } from "./calc";
import { isWeekend } from "./rules";

export type CongratsKind =
  | "marriage_self" | "marriage_child" | "marriage_sibling" | "marriage_spouse_sibling"
  | "seventy_parent" | "seventy_spouse_parent"
  | "birth_spouse"
  | "death_spouse" | "death_child" | "death_child_spouse" | "death_parent" | "death_spouse_parent" | "death_sibling" | "death_grand";

export type CongratsRow = { kind: CongratsKind; event: string; who: string; days: number };

/** 경조휴가 일수표 (사망-본인은 휴가 없음이라 뺌. 경조사비·화환은 허브 계산에 쓰지 않음) */
export const CONGRATS_TABLE: CongratsRow[] = [
  { kind: "marriage_self", event: "결혼", who: "본인", days: 5 },
  { kind: "marriage_child", event: "결혼", who: "자녀", days: 2 },
  { kind: "marriage_sibling", event: "결혼", who: "형제·자매", days: 1 },
  { kind: "marriage_spouse_sibling", event: "결혼", who: "배우자의 형제·자매", days: 1 },
  { kind: "seventy_parent", event: "칠순", who: "부모", days: 1 },
  { kind: "seventy_spouse_parent", event: "칠순", who: "배우자의 부모", days: 1 },
  { kind: "birth_spouse", event: "출산", who: "배우자", days: 10 },
  { kind: "death_spouse", event: "사망", who: "배우자", days: 5 },
  { kind: "death_child", event: "사망", who: "자녀", days: 5 },
  { kind: "death_child_spouse", event: "사망", who: "자녀의 배우자", days: 5 },
  { kind: "death_parent", event: "사망", who: "부모", days: 5 },
  { kind: "death_spouse_parent", event: "사망", who: "배우자의 부모", days: 5 },
  { kind: "death_sibling", event: "사망", who: "형제·자매", days: 3 },
  { kind: "death_grand", event: "사망", who: "조부모·외조부모", days: 3 }
];
export const congratsRow = (kind: string): CongratsRow | undefined => CONGRATS_TABLE.find((r) => r.kind === kind);
export const congratsLabel = (r: CongratsRow): string => `${r.event} · ${r.who} (${r.days}일)`;

export function congratsReason(kind: string | null, reason: string | null): string {
  const row = kind ? congratsRow(kind) : undefined;
  return [row ? `${row.event} · ${row.who}` : "", reason].filter(Boolean).join(" · ");
}

export const BIRTH_MAX_SPLITS = 3; // 배우자 출산휴가 분할 횟수
export const BIRTH_DEADLINE_DAYS = 120; // 출산일로부터 각 회차를 마쳐야 하는 기한

export type CongratsPlan = { ok: true; startOn: string; endOn: string; days: number } | { ok: false; error: string };

/**
 * 경조휴가 한 건의 기간·일수를 정한다.
 * - 일반: 경조사일부터 바로 이어서 일수만큼(달력 일수, 중간 휴일 포함). 1일짜리는 경조사일이 평일일 때만.
 * - 배우자 출산: 10일을 최대 3회까지 나누어 사용, 주말·휴일을 빼고, 각 회차를 출산일로부터 120일 안에 마침.
 *   birth = 이미 쓴 출산 휴가 { count: 횟수, days: 일수 }, wantDays = 이번에 쓸 일수(정수).
 */
export function congratsPlan(opts: {
  kind: string;
  eventOn: string;
  startOn?: string;
  wantDays?: number;
  holidays: Set<string>;
  birth?: { count: number; days: number };
}): CongratsPlan {
  const row = congratsRow(opts.kind);
  if (!row) return { ok: false, error: "경조 종류가 올바르지 않습니다." };
  const off = (d: string) => isWeekend(d) || opts.holidays.has(d);

  if (row.kind === "birth_spouse") {
    const used = opts.birth ?? { count: 0, days: 0 };
    const left = row.days - used.days;
    const want = opts.wantDays ?? left;
    const start = opts.startOn ?? opts.eventOn;
    if (used.count >= BIRTH_MAX_SPLITS) return { ok: false, error: `배우자 출산휴가는 ${BIRTH_MAX_SPLITS}회까지만 나누어 쓸 수 있습니다.` };
    if (left <= 0) return { ok: false, error: "배우자 출산휴가 10일을 모두 사용했습니다." };
    if (!Number.isInteger(want) || want < 1 || want > left) return { ok: false, error: `이번에 쓸 일수는 1~${left}일(정수)이어야 합니다.` };
    if (start < opts.eventOn) return { ok: false, error: "출산일 이전에는 시작할 수 없습니다." };
    const deadline = addDays(opts.eventOn, BIRTH_DEADLINE_DAYS);
    const deadlineError = { ok: false, error: `종료일은 출산일로부터 ${BIRTH_DEADLINE_DAYS}일 이내여야 합니다.` } as const;
    if (start > deadline) return deadlineError;
    if (off(start)) return { ok: false, error: "시작일은 평일이어야 합니다 (출산휴가는 평일만 셉니다)." };
    let end = start;
    for (let n = 1; n < want;) {
      end = addDays(end, 1);
      if (end > deadline) return deadlineError;
      if (!off(end)) n++;
    }
    return { ok: true, startOn: start, endOn: end, days: want };
  }

  const start = opts.eventOn; // 해당 경조사일에 바로 사용
  if (row.days === 1 && off(start)) return { ok: false, error: "1일 경조 연차는 경조사일이 평일일 때만 쓸 수 있습니다." };
  return { ok: true, startOn: start, endOn: addDays(start, row.days - 1), days: row.days };
}
