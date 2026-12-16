// 연차대장 계산 (기준: D:\Dev\hub-leave\연차대장_기획.md 3절). 순수 함수 — DB·시간 의존 없음. 날짜는 모두 한국 날짜 "YYYY-MM-DD".
// 단위는 0.5일. 부동소수 오차를 피하려고 안쪽 계산은 「0.25일 = 1칸」 정수(q)로 한다.


export type LotKind = "refresh" | "carryover" | "annual";

const Q = 4; // 1일 = 4칸 (0.25일)
export const toQ = (days: number): number => Math.round(days * Q);
export const fromQ = (q: number): number => q / Q;

/* ---------- 날짜 ---------- */
const MS = 86400000;
const parse = (d: string): number => Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10));
export function addDays(d: string, n: number): string {
  return new Date(parse(d) + n * MS).toISOString().slice(0, 10);
}
export const diffDays = (a: string, b: string): number => Math.round((parse(b) - parse(a)) / MS);

/* ---------- 올해 할당 ---------- */
/**
 * 근속 1년 이상 15일, 3년 이상부터 2년마다 +1일, 최대 25일. 근속은 「해당 연도 1월 1일」 기준 만 년수(가정 — 법무·인사 확인 대기).
 * 1년 미만은 입사월별 산정표(블루진이 줄 예정) → null (표 도착 전까지 값 없음).
 */
export function annualAllocation(hireDate: string, year: number): number | null {
  const jan1 = `${year}-01-01`;
  const hy = +hireDate.slice(0, 4);
  const hmd = hireDate.slice(5);
  let years = year - hy - (jan1.slice(5) < hmd ? 1 : 0);
  if (years < 1) return firstYearAllocation(hireDate, year);
  if (years < 3) return 15;
  years = Math.min(years, 25);
  return Math.min(25, 15 + Math.floor((years - 1) / 2));
}

/**
 * 1월 1일 기준 근속 1년 미만인 해의 할당 = 블루진 연차 계산기(연차계산기_ver1.0_240906.xlsx 「연차일수」 시트) 그대로.
 * - 첫해(월차): 입사일과 같은 날이 매월 오면 1개씩, 최대 11일. 입사한 해에는 12월 31일까지 채운 개월 수.
 * - 입사 1주년에 15일 발생. 입사 다음 해인데 1월 1일 기준 1년이 안 된 경우: 그 해에 남은 월차(11 − 입사한 해 개월 수) + 15일.
 * - 입사 전 해 → null (아직 입사 안 함).
 * - 계산기 주석: 전년 8할 미만 출근자 · 연도 중 휴직자 · 1년 미만 근속자는 자동 계산과 다르면 관리자가 직접 입력한다 → 대표 관리 화면의 「올해 할당 직접 입력」(leave_grants 덮어쓰기).
 * - 입사월별 산정표(블루진이 줄 예정)가 오면 FIRST_YEAR_TABLE 에 월(1~12) → 일수로 넣으면 입사한 해 값은 그것이 우선한다.
 */
export const FIRST_YEAR_TABLE: Record<number, number> | null = null;
export function firstYearMonths(hireDate: string): number {
  const hm = +hireDate.slice(5, 7);
  return Math.min(11, 12 - hm + (hireDate.slice(8, 10) === "01" ? 1 : 0));
}
export function firstYearAllocation(hireDate: string, year: number): number | null {
  const hy = +hireDate.slice(0, 4);
  if (year < hy) return null;
  const hm = +hireDate.slice(5, 7);
  const inHireYear = FIRST_YEAR_TABLE && FIRST_YEAR_TABLE[hm] !== undefined ? FIRST_YEAR_TABLE[hm] : firstYearMonths(hireDate);
  if (year === hy) return inHireYear;
  return Math.max(0, 11 - inHireYear) + 15;
}

/* ---------- 리프레시 지급 ---------- */
/** 휴식 제외 근무시간 → 지급일수. 4시간 미만 0, 4시간 이상 0.75일, 8시간 이상 1.5일, 12시간 이상 2.25일(근무일과 무관) */
// 두 번째 인자(근무일)는 예전 호출부 호환용이며 계산에 쓰지 않는다.
// eslint-disable-next-line @typescript-eslint/no-unused-vars
export function refreshDaysForHours(hours: number, _workOn?: string): number {
  if (hours >= 12) return 2.25;
  if (hours >= 8) return 1.5;
  if (hours >= 4) return 0.75;
  return 0;
}
/** 사용은 휴일 근무 다음 날부터 가능하다. 사용 시작은 근무 다음 날이고, 사용 기한은 시작일로부터 달력상 3개월 뒤 같은 날이며(10-05 근무 → 10-06 시작 → 2027-01-06), 그날이 없으면 그 달 말일이다. */
export const refreshExpiresOn = (workDate: string): string => {
  const start = addDays(workDate, 1);
  const y = +start.slice(0, 4), m = +start.slice(5, 7), d = +start.slice(8, 10);
  const idx = y * 12 + (m - 1) + 3;
  const ny = Math.floor(idx / 12), nm = (idx % 12) + 1;
  const last = new Date(Date.UTC(ny, nm, 0)).getUTCDate();
  return `${ny}-${String(nm).padStart(2, "0")}-${String(Math.min(d, last)).padStart(2, "0")}`;
};
/** 완료 건의 수동 조정값을 우선하고 비어 있는 값만 근무 기록으로 계산한다. */
export function weekendGrant(row: {
  work_on: string; hours?: number | null; recognized_hours?: number | null;
  refresh_days?: number | null; expires_on?: string | null;
}) {
  const days = Number(row.refresh_days ?? refreshDaysForHours(Number(row.recognized_hours ?? row.hours), row.work_on));
  return { days, expiresOn: row.expires_on ?? (days ? refreshExpiresOn(row.work_on) : null) };
}
/** 이월분은 다음 해 6월 30일까지 */
export const carryoverExpiresOn = (carryYear: number): string => `${carryYear}-06-30`;

/* ---------- 건별 장부 (항공사 마일리지식) ---------- */
export type LotInput = { id: string; kind: LotKind; label: string; grantedOn: string; days: number; expiresOn: string | null };
export type UseInput = { id: string; date: string; days: number; label?: string };

export type LotView = LotInput & {
  used: number;
  remaining: number; // 소멸되었으면 소멸 직전 남은 일수는 expired 로
  expired: number; // 기한이 지나 소멸된 일수
  status: "사용가능" | "소진" | "소멸";
};

export type LedgerResult = {
  lots: LotView[];
  /** 마이너스 연차 (할당을 넘어 쓴 일수, 양수로 표시) */
  debt: number;
  totalRemaining: number; // 오늘 기준 사용 가능한 합 (마이너스는 뺌)
  uses: { id: string; date: string; days: number; from: { lotId: string; days: number }[]; debt: number }[];
};

/** 전년도 말에 남은 해당 연도 연차만 이월하고 마이너스는 전액 넘긴다. */
export function yearEndCarry(ledger: LedgerResult | null) {
  return {
    carry: ledger?.lots.filter((lot) => lot.kind === "annual").reduce((sum, lot) => sum + lot.remaining, 0) ?? 0,
    debt: ledger?.debt ?? 0
  };
}

export type UngrantedYearBalance = {
  forecastRemaining?: number;
  carry: number;
  used: number;
  remaining: number;
  uses: { date: string; days: number; kind: "annual" | "sick" | "holiday" }[];
};

export type LeaveLotBalances = {
  carryUsed: number;
  carryRemain: number;
  carryExpired: number;
  grantUsed: number;
  grantRemain: number;
};

export function summarizeLedger(ledger: (LedgerResult & { asOf?: string }) | null, year: string) {
  const lots = ledger?.lots ?? [];
  const carryLots = lots.filter((lot) => lot.kind === "carryover" && lot.grantedOn.slice(0, 4) === year);
  const grantLots = lots.filter((lot) => lot.kind === "annual" && lot.grantedOn.slice(0, 4) === year);
  const refreshLots = lots.filter((lot) => lot.kind === "refresh" && (!ledger?.asOf || lot.grantedOn <= ledger.asOf));
  const uses = (ledger?.uses ?? []).filter((use) => use.date.slice(0, 4) === year);
  return {
    remaining: ledger?.totalRemaining ?? 0,
    carryGiven: carryLots.reduce((sum, lot) => sum + lot.days, 0),
    carryUsed: carryLots.reduce((sum, lot) => sum + lot.used, 0),
    carryRemain: carryLots.reduce((sum, lot) => sum + lot.remaining, 0),
    carryExpired: carryLots.reduce((sum, lot) => sum + lot.expired, 0),
    grant: grantLots.reduce((sum, lot) => sum + lot.days, 0),
    grantUsed: grantLots.reduce((sum, lot) => sum + lot.used, 0),
    grantRemain: grantLots.reduce((sum, lot) => sum + lot.remaining, 0),
    refreshRemaining: refreshLots.reduce((sum, lot) => sum + lot.remaining, 0),
    refreshGiven: refreshLots.reduce((sum, lot) => sum + lot.days, 0),
    used: uses.reduce((sum, use) => sum + use.days, 0)
  };
}

const KIND_ORDER: Record<LotKind, number> = { refresh: 0, carryover: 1, annual: 2 };

/**
 * 사용 순서: 리프레시(기한 빠른 것부터) → 이월 → 올해 연차. 기한이 지난 건은 쓸 수 없다.
 * 사용일 기준으로 아직 안 지난 건만 차감하고, 오늘(asOf) 기준으로 지난 건의 남은 일수는 「소멸」로 남긴다.
 * 쓸 수 있는 게 모자라면 마이너스(debt).
 */
/** 입사 1년 미만 월차가 생기는 날 11개: 입사일과 같은 날이 매달 온다 (그 달에 없는 날이면 말일) */
export function monthlyAccrualDates(hireDate: string): string[] {
  const [hy, hm, hd] = hireDate.split("-").map(Number);
  const out: string[] = [];
  for (let k = 1; k <= 11; k++) {
    const idx = hy * 12 + (hm - 1) + k;
    const y = Math.floor(idx / 12);
    const m = (idx % 12) + 1;
    const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
    out.push(`${y}-${String(m).padStart(2, "0")}-${String(Math.min(hd, last)).padStart(2, "0")}`);
  }
  return out;
}

/**
 * opts.debtSettledBefore: 이 날짜 이전 사용에서 생긴 마이너스는 「이월된 마이너스(carried_debt)」가 대신 차감하므로 여기서는 세지 않는다 (같은 마이너스를 두 번 빼지 않기).
 */
export function buildLedger(lotsIn: LotInput[], usesIn: UseInput[], asOf: string, opts: { debtSettledBefore?: string | null } = {}): LedgerResult {
  const lots = lotsIn.map((l) => ({ ...l, remQ: toQ(l.days), usedQ: 0 }));
  const uses = [...usesIn].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.id < b.id ? -1 : 1));
  const outUses: LedgerResult["uses"] = [];
  let debtQ = 0;

  for (const u of uses) {
    let needQ = toQ(u.days);
    const from: { lotId: string; days: number }[] = [];
    const usable = lots
      .filter((l) => l.remQ > 0 && l.grantedOn <= u.date && (l.expiresOn === null || u.date <= l.expiresOn))
      .sort((a, b) => KIND_ORDER[a.kind] - KIND_ORDER[b.kind] || (a.expiresOn ?? "9999-12-31").localeCompare(b.expiresOn ?? "9999-12-31") || a.grantedOn.localeCompare(b.grantedOn));
    for (const l of usable) {
      if (needQ <= 0) break;
      const take = Math.min(l.remQ, needQ);
      l.remQ -= take;
      l.usedQ += take;
      needQ -= take;
      from.push({ lotId: l.id, days: fromQ(take) });
    }
    if (needQ > 0 && !(opts.debtSettledBefore && u.date < opts.debtSettledBefore)) debtQ += needQ;
    outUses.push({ id: u.id, date: u.date, days: u.days, from, debt: fromQ(needQ) });
  }

  const views: LotView[] = lots.map((l) => {
    const isExpired = l.expiresOn !== null && asOf > l.expiresOn;
    const expiredQ = isExpired ? l.remQ : 0;
    const remainingQ = isExpired ? 0 : l.remQ;
    const status: LotView["status"] = isExpired && expiredQ > 0 ? "소멸" : remainingQ === 0 ? "소진" : "사용가능";
    return { id: l.id, kind: l.kind, label: l.label, grantedOn: l.grantedOn, days: l.days, expiresOn: l.expiresOn, used: fromQ(l.usedQ), remaining: fromQ(remainingQ), expired: fromQ(expiredQ), status };
  });
  // 아직 생기지 않은 건(grantedOn > asOf, 예: 앞으로 생길 월차)은 미리 잡힌 예약 계산에만 쓰고 오늘 잔여에는 넣지 않는다
  const totalRemainingQ = views.reduce((a, v) => a + (v.grantedOn <= asOf ? toQ(v.remaining) : 0), 0);
  return { lots: views, debt: fromQ(debtQ), totalRemaining: fromQ(totalRemainingQ) - fromQ(debtQ), uses: outUses };
}

/**
 * 1년 미만 입사자의 월차: 입사일 기준 매달 같은 날 1일씩 생긴다(최대 11). onDate 기준 지금까지 생긴 개수.
 * 입사 1년이 지났으면 null (연도 부여 규칙으로 넘어감). 아직 안 생긴 연차는 미리 당겨 쓸 수 없다(마이너스도 불가).
 */
export function accruedMonthly(hireDate: string, onDate: string): number | null {
  const anniversary = `${Number(hireDate.slice(0, 4)) + 1}${hireDate.slice(4)}`;
  if (onDate >= anniversary) return null;
  const [hy, hm, hd] = hireDate.split("-").map(Number);
  const [oy, om, od] = onDate.split("-").map(Number);
  let months = (oy - hy) * 12 + (om - hm);
  if (od < hd) months -= 1;
  return Math.max(0, Math.min(11, months));
}
