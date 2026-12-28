import { isActiveStaff, kstToday } from "./staff-status";
import { FOUNDATION_DAY_KIND, withFoundationDays } from "./holidays";
import type { SupabaseClient } from "@supabase/supabase-js";
import { projectLabel } from "@/components/leave-annual/project-codes";
import { annualUses, firstDayAmount } from "./in-progress-edit";
import { isLeaveOffDay, NO_DEDUCT_TYPES } from "./rules";
import { accruedMonthly, addDays, annualAllocation, buildLedger, carryoverExpiresOn, firstYearMonths, monthlyAccrualDates, summarizeLedger, weekendGrant, yearEndCarry, type LedgerResult, type LotInput, type UngrantedYearBalance, type UseInput } from "./calc";

/** debtBase: extraUses 를 줬을 때, 같은 자료로 계산한 「추가 사용을 빼고」의 마이너스 (신청 전후 비교를 한 번 읽은 자료로 하기 위함) */
export type LeaveLedger = LedgerResult & {
  asOf: string;
  sample: boolean;
  approval?: AnnualRequestApproval;
  debtBase?: number;
  remainingBase?: number;
  requestsById?: ReadonlyMap<string, { kind: string; startOn: string; endOn: string }>;
  nextYearBalance?: UngrantedYearBalance;
  currentBalance?: ReturnType<typeof summarizeLedger>;
};

export type AnnualRequestApproval = {
  status: "requested" | "confirmed";
  balanceYear: string;
  remainingBefore: number;
  negativeDays: number;
  cumulativeNegativeDays: number;
  balanceReason?: string;
  balances?: { year: string; remaining: number }[];
};

function crossesYear(start: string, end: string): boolean {
  return start.slice(0, 4) !== end.slice(0, 4);
}

function datedAnnualUses(id: string, start: string, end: string, days: number, holidays: ReadonlySet<string>, singleUse = false, firstDay = 1): UseInput[] {
  if (singleUse || start === end) return [{ id, date: start, days }];
  const uses: UseInput[] = [];
  let remaining = days;
  for (let date = start; date <= end && remaining > 0; date = addDays(date, 1)) {
    if (isLeaveOffDay(date, holidays)) continue;
    const used = Math.min(date === start ? firstDay : 1, remaining);
    uses.push({ id, date, days: used });
    remaining -= used;
  }
  // 병가 배분 등 총량이 정해진 경우에만 남은 일수를 보존한다.
  if (remaining > 0) {
    if (uses[0]?.date === start) uses[0].days += remaining;
    else uses.unshift({ id, date: start, days: remaining });
  }
  return uses;
}

export { kstToday, firstDayAmount };

export const employedAtYearStart = (leaveDate: string | null, year: string | number): boolean =>
  isActiveStaff({ leave_date: leaveDate }, `${year}-01-01`);

export function isMissingLeaveColumn(error: { code: string; message: string } | null, ...columns: string[]): boolean {
  return !!error && (error.code === "42703" || error.code === "PGRST204") &&
    columns.some((column) => error.message.includes(column));
}

type ProjectReference = { project_id?: string | null; project?: string | null };

export async function loadLeaveProjectLabels(admin: SupabaseClient, rows: ProjectReference[]) {
  const ids = [...new Set(rows.flatMap((row) => row.project_id ? [row.project_id] : []))];
  const labels = new Map<string, string>();
  if (ids.length) {
    const { data, error } = await admin.from("hub_projects").select("id, code, name").in("id", ids);
    if (error) throw error;
    for (const project of data ?? []) labels.set(project.id, projectLabel(project));
  }
  return (row: ProjectReference) => labels.get(row.project_id ?? "") ?? row.project ?? null;
}

/** 로컬에서 표가 없을 때만 보이는 예시 (숫자는 모두 가짜) */
export function sampleLedger(asOf: string): LeaveLedger {
  const lots: LotInput[] = [
    { id: "c", kind: "carryover", label: "2026 이월", grantedOn: "2027-01-01", days: 3, expiresOn: carryoverExpiresOn(2027) },
    { id: "a", kind: "annual", label: "2027 올해 할당", grantedOn: "2027-01-01", days: 17, expiresOn: null },
    { id: "r1", kind: "refresh", label: "주말근무 01-09 (8시간)", grantedOn: "2027-01-10", days: 1.5, expiresOn: "2027-04-09" },
    { id: "r2", kind: "refresh", label: "주말근무 01-23 (5시간)", grantedOn: "2027-01-24", days: 0.75, expiresOn: "2027-04-23" },
    { id: "r3", kind: "refresh", label: "주말근무 11-06 (4시간)", grantedOn: "2027-11-07", days: 0.75, expiresOn: "2028-02-04" }
  ];
  const uses: UseInput[] = [
    { id: "u1", date: "2027-02-04", days: 1, label: "연차" },
    { id: "u2", date: "2027-03-12", days: 0.5, label: "오전 반차" },
    { id: "u3", date: "2027-05-03", days: 2, label: "연차" }
  ];
  return { ...buildLedger(lots, uses, asOf), asOf, sample: true };
}

type Num = number | string | null;
const n = (v: Num): number => Number(v ?? 0);

/** 병가 한 건에서 연차 장부에서 뺄 일수. 대표가 나눴으면 그 값, 아직이면 그 외 병가는 전부 연차 */
export const sickAnnualDays = (leaveType: string, days: Num, annualDays: Num): number =>
  annualDays !== null && annualDays !== undefined ? n(annualDays) : leaveType === "sick_other" ? n(days) : 0;

export async function loadLedgerStaff(admin: SupabaseClient, userId: string) {
  const columns = "user_id, hire_date, leave_date, gender, dept, position, birthday_month, birthday_day";
  const table = () => admin.from("leave_staff");
  const result = await table().select(`${columns}, birth_date`).eq("user_id", userId).maybeSingle();
  if (!isMissingLeaveColumn(result.error, "birth_date")) return result;
  const legacy = await table().select(columns).eq("user_id", userId).maybeSingle();
  return { ...legacy, data: legacy.data ? { ...legacy.data, birth_date: null } : null };
}

export async function loadLedgerHolidays(admin: SupabaseClient, firstYear = 2021, lastYear = 2099) {
  const rows = [];
  for (let offset = 0; ; offset += 500) {
    const { data, error } = await admin.from("leave_holidays").select("holiday_on, label, days, kind")
      .order("holiday_on").range(offset, offset + 499);
    if (error) return { data: null, error };
    rows.push(...data);
    if (data.length < 500) return { data: withFoundationDays(rows, firstYear, lastYear), error: null };
  }
}

export type LedgerReads = {
  staff?: PromiseLike<Awaited<ReturnType<typeof loadLedgerStaff>>>;
  holidays?: PromiseLike<Awaited<ReturnType<typeof loadLedgerHolidays>>>;
};

export async function loadDoneWeekendWork(admin: SupabaseClient, userId: string, history = false) {
  // 선택 칸이 없는 환경에서도 직원마다 실패 후 재조회하지 않도록 서버에서 필요한 값만 꺼낸다.
  const query = admin.from("leave_weekend_work").select("*").eq("user_id", userId).eq("status", "done");
  return history ? query.gte("work_on", "2021-01-01").order("work_on") : query;
}

// annual: 그 해 1월 1일 부여 예정분. 신청 판정(마이너스 · 신청 전 남은 연차)에만 넣는다 — 신청한 날짜가 속한 해의 연차로 계산한다 (블루진 12-28).
// 「내 연차」의 다음 해 카드(balanceOn · forecastRemaining)는 지금처럼 이월 예정과 부여 예정을 따로 보여 준다.
function buildUngrantedYear(lots: LotInput[], uses: UseInput[], start: string, annual: LotInput[] = []) {
  const year = start.slice(0, 4);
  const priorEnd = `${Number(year) - 1}-12-31`;
  const priorUses = uses.filter((use) => use.date <= priorEnd);
  const priorLots = lots.filter((lot) => lot.grantedOn <= priorEnd);
  const { carry, debt } = yearEndCarry(buildLedger(priorLots, priorUses, priorEnd, {
    debtSettledBefore: priorUses.filter((use) => use.id.startsWith("d:")).map((use) => use.date).sort().at(-1)
  }));
  const available = lots.filter((lot) => lot.kind === "refresh");
  if (carry > 0) {
    available.push({ id: `g:projected-carry:${year}`, kind: "carryover", label: "전년 이월 예정",
      grantedOn: start, expiresOn: carryoverExpiresOn(Number(year)), days: carry });
  }
  const confirmed = uses.filter((use) => use.date.startsWith(year) && !use.id.startsWith("d:"));
  const byRequest = new Map<string, UngrantedYearBalance["uses"][number]>();
  for (const use of confirmed) {
    const item = byRequest.get(use.id);
    if (item) {
      item.days += use.days;
      if (use.date < item.date) item.date = use.date;
    } else {
      byRequest.set(use.id, { date: use.date, days: use.days,
        kind: use.id.startsWith("s:") ? "sick" : use.id.startsWith("h:") ? "holiday" : "annual" });
    }
  }
  const entries = [...byRequest.values()].sort((a, b) => a.date.localeCompare(b.date));
  const used = entries.reduce((sum, entry) => sum + entry.days, 0);
  const appliedUses = [...priorUses, ...(debt > 0 ? [{ id: `d:projected:${year}`, date: start, days: debt }] : []), ...confirmed];
  const ledgerOn = (date: string, extra: UseInput[] = []) =>
    buildLedger(available, [...appliedUses, ...extra], date, { debtSettledBefore: start });
  const judged = [...available, ...annual];
  const judgedOn = (date: string, extra: UseInput[] = []) =>
    buildLedger(judged, [...appliedUses, ...extra], date, { debtSettledBefore: start });
  return {
    carriedDebt: debt,
    forecastRemaining(days: number) {
      const annual: LotInput = { id: "forecast", kind: "annual", label: "올해 부여 예정",
        grantedOn: start, expiresOn: year + "-12-31", days };
      return buildLedger([...available, annual], appliedUses, start, { debtSettledBefore: start }).totalRemaining;
    },
    balanceOn(date: string): UngrantedYearBalance {
      return { carry: carry - debt, used, remaining: ledgerOn(date).totalRemaining, uses: entries };
    },
    remainingOn(date: string) {
      const throughDate = appliedUses.filter((use) => use.date <= date);
      return buildLedger(judged, throughDate, date, { debtSettledBefore: start }).totalRemaining;
    },
    /** 부여 예정분까지 넣고, 그 해에 이미 확정된 사용을 모두 뺀 남은 연차 */
    judgedRemaining(date: string, extra: UseInput[] = []) {
      return judgedOn(date, extra).totalRemaining;
    },
    addedDebt(date: string, extra: UseInput[]) {
      return Math.max(0, judgedOn(date, extra).debt - judgedOn(date).debt);
    }
  };
}

/** DB 의 한 직원 기록으로 장부를 만든다. 기록이 하나도 없으면 null. */
type ApprovalUse = { date: string; endOn: string; days: number; firstYear?: boolean; singleUse?: boolean; firstDay?: number };

export async function loadLedger(admin: SupabaseClient, userId: string, asOf: string, opts: { approval?: ApprovalUse & { excludeId?: string; original?: ApprovalUse }; cutoff?: boolean; extraUses?: UseInput[]; replaceRequest?: UseInput; includeRequestDetails?: boolean; includeCurrentBalance?: boolean; includeNextYearBalance?: boolean; omitRequestId?: string; reads?: LedgerReads } = {}): Promise<LeaveLedger | null> {
  // opts.omitRequestId: 이미 저장된 그 신청을 빼고 「신청 전」 상태로 본다 (확정 메일의 신청 전 · 처리 뒤 숫자용)
  // opts.cutoff: 기준일 이후의 지급·사용은 장부에서 뺀다 (퇴사 정산·해 말 이월 계산용)
  // opts.extraUses: 아직 저장 전인 사용을 더해 계산한다 (신청 전에 「이 신청으로 마이너스가 늘어나는가」를 사용일 기준으로 볼 때)
  const [g, w, r, h, st] = await Promise.all([
    admin.from("leave_grants").select("id, kind, year, days, granted_on, expires_on").eq("user_id", userId),
    loadDoneWeekendWork(admin, userId),
    admin.from("leave_requests").select("id, leave_type, start_on, end_on, days, annual_days").eq("user_id", userId).eq("status", "confirmed"),
    opts.reads?.holidays ?? loadLedgerHolidays(admin),
    opts.reads?.staff ?? admin.from("leave_staff").select("hire_date, leave_date").eq("user_id", userId).maybeSingle()
  ]);
  for (const x of [g, w, r, h, st]) if (x.error) throw new Error(x.error.message);
  const grants = [...(g.data ?? [])];
  const hire = st.data?.hire_date ? String(st.data.hire_date) : null;
  const leave = st.data?.leave_date ? String(st.data.leave_date) : null;
  const holidays = new Set((h.data ?? []).map((row) => String(row.holiday_on)));
  const nextYear = String(Number(asOf.slice(0, 4)) + 1);
  const nextStart = nextYear + "-01-01";
  const nextEnd = nextYear + "-12-31";
  const approval = opts.approval;
  const firstYear = approval?.firstYear ?? (!!approval && !!hire && accruedMonthly(hire, approval.date) !== null);
  const projectNextYear = !opts.cutoff && employedAtYearStart(leave, nextYear) &&
    !grants.some((grant) => String(grant.year) === nextYear) &&
    (opts.includeNextYearBalance || (opts.approval && !firstYear && opts.approval.endOn >= nextStart && opts.approval.date <= nextEnd));
  const confirmedUses: UseInput[] = [
    ...(r.data ?? []).flatMap((x): UseInput[] => {
      if (x.id === opts.approval?.excludeId) return [];
      if (opts.omitRequestId != null && String(x.id) === opts.omitRequestId) return [];
      if (NO_DEDUCT_TYPES.includes(x.leave_type)) return [];
      const sick = String(x.leave_type).startsWith("sick");
      const days = sick ? sickAnnualDays(x.leave_type, x.days, x.annual_days) : n(x.days);
      if (sick && days <= 0) return [];
      const id = `${sick ? "s" : "r"}:${x.id}`;
      const end = x.end_on ?? x.start_on;
      const firstDay = firstDayAmount(x.leave_type, days);
      const single = sick ? !crossesYear(x.start_on, end) : x.leave_type !== "annual" && firstDay === 1;
      if (!sick && !single) return annualUses(x.start_on, end, days, firstDay, holidays, asOf).map(day => ({ id, ...day }));
      return datedAnnualUses(id, x.start_on, end, days, holidays, single, firstDay);
    }),
    // 전사연휴는 재직 기간에만 자동 차감한다.
    ...(h.data ?? []).filter((x) => x.kind !== "public" && x.kind !== FOUNDATION_DAY_KIND && hire && x.holiday_on >= hire && isActiveStaff({ leave_date: leave }, x.holiday_on))
      .map((x) => ({ id: `h:${x.holiday_on}`, date: String(x.holiday_on), days: n(x.days) }))
  ];
  const approvalUses = (use: ApprovalUse) => {
    if (use.singleUse) return datedAnnualUses("new", use.date, use.endOn, use.days, holidays, !crossesYear(use.date, use.endOn));
    const first = use.firstDay ?? firstDayAmount("annual", use.days);
    return annualUses(use.date, use.endOn, use.days, first, holidays, asOf).map(day => ({ id: "new", ...day }));
  };
  const extra = approval ? approvalUses(approval) : opts.extraUses ?? [];
  const original = approval?.original ? approvalUses(approval.original) : [];
  const annualGrants = grants.filter((grant) => grant.kind === "annual");
  const replacement = opts.replaceRequest;
  // 실제 부여가 없는 연도만 계산용으로 채운다. 마감일은 실제·가상 부여에 같은 기준으로 적용한다.
  if (hire) {
    const years = new Set([asOf, ...confirmedUses.map((use) => use.date), ...extra.map((use) => use.date), ...original.map((use) => use.date),
      ...(replacement ? [replacement.date] : [])].map((date) => Number(date.slice(0, 4))));
    for (const year of years) {
      if (!employedAtYearStart(leave, year)) continue;
      if (grants.some((grant) => grant.year === year && grant.kind === "annual")) continue;
      const days = annualAllocation(hire, year);
      if (days != null) grants.push({ id: `virtual:${year}`, kind: "annual", year, days, granted_on: `${year}-01-01`, expires_on: `${year}-12-31` });
    }
  }
  if (grants.length === 0 && (w.data ?? []).length === 0 && (r.data ?? []).length === 0 && !extra.length && !opts.replaceRequest && !projectNextYear) return null;
  const accr = hire ? monthlyAccrualDates(hire) : [];

  const lots: LotInput[] = [
    ...grants.filter((x) => x.kind !== "carried_debt").flatMap((x): LotInput[] => {
      const days = n(x.days as Num);
      // 입사한 해의 첫해 월차는 한꺼번에 1월 1일에 생기지 않고, 입사일과 같은 날이 매달 올 때마다 1일씩 생긴다 (취업규칙 대조 결정 5)
      if (x.kind === "annual" && hire && x.year === +hire.slice(0, 4) && days <= 11 && Number.isInteger(days)) {
        return accr.slice(0, days).map((d, i) => ({ id: `g:${x.id}:${i}`, kind: "annual" as const, label: `${x.year} 월차 ${i + 1}`, grantedOn: d, days: 1, expiresOn: x.expires_on ? String(x.expires_on) : null }));
      }
      // 입사 다음 해(1월 1일 기준 아직 1년 미만): 그 해에 남은 월차는 매달 1일씩, 15일은 입사 1주년에 생긴다
      if (x.kind === "annual" && hire && x.year === +hire.slice(0, 4) + 1 && days === 11 - firstYearMonths(hire) + 15) {
        const done = firstYearMonths(hire);
        return [
          ...accr.slice(done, 11).map((d, i) => ({ id: `g:${x.id}:m${i}`, kind: "annual" as const, label: `${x.year} 월차 ${done + i + 1}`, grantedOn: d, days: 1, expiresOn: x.expires_on ? String(x.expires_on) : null })),
          { id: `g:${x.id}:y`, kind: "annual" as const, label: `${x.year} 입사 1주년 연차`, grantedOn: `${x.year}${hire.slice(4)}`, days: 15, expiresOn: x.expires_on ? String(x.expires_on) : null }
        ];
      }
      return [{ id: `g:${x.id}`, kind: x.kind as "carryover" | "annual", label: x.kind === "carryover" ? `${x.year - 1} 이월` : `${x.year} 올해 할당`, grantedOn: String(x.granted_on), days, expiresOn: x.expires_on ? String(x.expires_on) : x.kind === "carryover" ? carryoverExpiresOn(+String(x.granted_on).slice(0, 4)) : null }];
    }),
    ...(w.data ?? []).map((x) => ({
      id: `w:${x.id}`,
      kind: "refresh" as const,
      label: `주말근무 ${String(x.work_on).slice(5)} (${x.recognized_hours == null || x.recognized_hours === x.hours
        ? `인정 ${n(x.hours as Num)}시간` : `보고 ${n(x.hours as Num)}시간 → 인정 ${n(x.recognized_hours as Num)}시간`})`,
      grantedOn: x.valid_from ?? addDays(String(x.work_on), 1),
      ...weekendGrant(x)
    }))
  ];
  const uses: UseInput[] = [
    ...confirmedUses,
    // 지난해에서 넘어온 마이너스: 해 첫날 올해 할당에서 차감하고, 모자라면 마이너스로 남는다
    ...grants.filter((x) => x.kind === "carried_debt").map((x) => ({ id: `d:${x.id}`, date: String(x.granted_on), days: n(x.days as Num) }))
  ];
  const cut = !!opts.cutoff;
  const balanceYear = asOf.slice(0, 4);
  const yearEnd = balanceYear + "-12-31";
  const through = cut ? asOf : null;
  const debtDates = grants.filter((x) => x.kind === "carried_debt").map((x) => String(x.granted_on)).filter((d) => !through || d <= through).sort();
  const settledBefore = debtDates.length > 0 ? debtDates[debtDates.length - 1] : null; // 이월 마이너스가 있으면 그 날 이전 사용의 마이너스는 이월분이 대신 센다
  const lotsUsed = (cut ? lots.filter((lot) => lot.grantedOn <= asOf) : lots).map((lot) => {
    const year = lot.grantedOn.slice(0, 4);
    if (lot.kind !== "annual" || !approval || cut) return lot;
    const expiresOn = year + "-12-31";
    return lot.expiresOn && lot.expiresOn <= expiresOn ? lot : { ...lot, expiresOn };
  });
  const projectionInputs = uses;
  // 다음 해 1월 1일 부여 예정분 (실제 부여 전이라 계산용). 입사 2년 차의 월차 · 1주년 연차는 생기는 날짜 그대로 나뉘어 있다.
  const nextAnnual = lots.filter((lot) => lot.kind === "annual" && lot.id.startsWith(`g:virtual:${nextYear}`));
  const projection = projectNextYear ? buildUngrantedYear(lots, projectionInputs, nextStart, nextAnnual) : null;
  const baseUses = through ? uses.filter((use) => use.date <= through) : uses;
  const finalUses = replacement
    ? [...baseUses.filter((use) => use.id !== `r:${replacement.id}` && use.id !== `s:${replacement.id}`), replacement]
    : [...baseUses, ...extra];
  const requestsById = opts.includeRequestDetails
    ? new Map((r.data ?? []).map((x) => [String(x.id), { kind: String(x.leave_type), startOn: String(x.start_on), endOn: String(x.end_on ?? x.start_on) }]))
    : undefined;
  const base = (!approval && extra.length > 0) || replacement
    ? buildLedger(lotsUsed, baseUses, asOf, { debtSettledBefore: approval ? null : settledBefore }) : null;
  const current = approval ? buildLedger(lotsUsed, uses.filter((u) => u.date <= yearEnd), asOf, {
    debtSettledBefore: debtDates.filter((date) => date <= yearEnd).at(-1)
  }) : null;
  const projectedUses = [...baseUses];
  let projectedSettlement = settledBefore;
  if (approval) {
    const futureYears = [...new Set([
      ...lotsUsed.map((lot) => lot.grantedOn),
      ...[...baseUses, ...extra, ...original].map((use) => use.date)
    ].map((date) => date.slice(0, 4)).filter((year) => year > balanceYear))].sort();
    projectedSettlement = debtDates.filter((date) => date <= yearEnd).at(-1) ?? null;
    for (const year of futureYears) {
      const boundary = `${year}-01-01`;
      if (debtDates.includes(boundary)) {
        projectedSettlement = boundary;
        continue;
      }
      const prior = buildLedger(lotsUsed, projectedUses.filter((use) => use.date < boundary), boundary, {
        debtSettledBefore: projectedSettlement
      });
      if (prior.debt <= 0) continue;
      projectedUses.push({ id: `d:virtual:${year}`, date: boundary, days: prior.debt });
      projectedSettlement = boundary;
    }
  }
  // 수정 전후에 같은 이월 기준을 적용해 이전 해의 추가 마이너스도 비교한다.
  const comparisonDebt = approval ? buildLedger(lotsUsed, projectedUses, asOf).debt : 0;
  // 올해 장부의 계산용 부여도 신청에 사용하고, 다음 해는 실제 부여 전까지 이월 예정으로 판정한다.
  const currentAnnual = grants.filter((grant) => grant.id === `virtual:${balanceYear}`);
  const approvalGrants = [...annualGrants, ...currentAnnual];
  function assess(proposal: ApprovalUse, dated: UseInput[], confirmed = false) {
    const eligible = dated.filter((use) => confirmed || (employedAtYearStart(leave, use.date.slice(0, 4)) &&
      (proposal.firstYear || approvalGrants.some((grant) =>
        String(grant.year) === use.date.slice(0, 4) && grant.granted_on <= use.date))));
    const nextUses = projection && !proposal.firstYear ? dated.filter((use) => use.date.startsWith(nextYear)) : [];
    const nextDays = nextUses.reduce((sum, use) => sum + use.days, 0);
    const otherUses = eligible.filter((use) => !nextUses.includes(use));
    const nextDate = nextUses[0]?.date;
    const priorProposalUses = otherUses.filter((use) => use.date < nextStart);
    const nextBalance = nextDate && priorProposalUses.length
      ? buildUngrantedYear(lots, [...projectionInputs, ...priorProposalUses], nextStart, nextAnnual)
      : projection;
    const nextDebt = nextDate && nextBalance ? nextBalance.addedDebt(nextDate, nextUses) : 0;
    const forced = confirmed ? 0 : proposal.days - nextDays - otherUses.reduce((sum, use) => sum + use.days, 0);
    const uses = [...projectedUses, ...otherUses];
    return { uses, negative: forced + nextDebt + Math.max(0, buildLedger(lotsUsed, uses, asOf).debt - comparisonDebt) };
  }
  const decision = approval ? assess({ ...approval, firstYear }, extra) : null;
  const originalNegative = approval?.original ? assess(approval.original, original, true).negative : 0;
  const result = buildLedger(lotsUsed, decision?.uses ?? finalUses, asOf, { debtSettledBefore: projectedSettlement });
  const negativeDays = Math.max(0, (decision?.negative ?? 0) - originalNegative);
  let requestBalance: AnnualRequestApproval | undefined;
  if (approval && current) {
    requestBalance = {
      status: negativeDays > 0 ? "requested" : "confirmed",
      balanceYear, remainingBefore: current.totalRemaining, negativeDays,
      cumulativeNegativeDays: current.debt + negativeDays
    };
    if (approval.excludeId) {
      // 원본을 제외한 확정 내역에 변경 후 근무일을 한 번만 반영한다.
      const changed = [...uses, ...extra];
      const thisYear = buildLedger(lotsUsed, changed.filter(use => use.date <= yearEnd), asOf, {
        debtSettledBefore: debtDates.filter(date => date <= yearEnd).at(-1)
      });
      requestBalance.balances = [{ year: balanceYear, remaining: thisYear.totalRemaining }];
      if (approval.endOn >= nextStart) {
        const next = projection
          ? buildUngrantedYear(lots, changed, nextStart, nextAnnual).judgedRemaining(nextStart)
          : buildLedger(lotsUsed, changed.filter(use => use.date <= nextEnd), nextStart, {
            debtSettledBefore: debtDates.filter(date => date <= nextEnd).at(-1)
          }).totalRemaining;
        requestBalance.balances.push({ year: nextYear, remaining: next });
      }
    }
    const requestYear = approval.date.slice(0, 4);
    if (!approval.excludeId && approval.endOn.startsWith(requestYear)) {
      const boundary = requestYear + "-01-01";
      const yearUses = projectedUses.filter((use) => use.date <= requestYear + "-12-31");
      const carriedUses = yearUses.filter((use) => use.id.startsWith("d:"));
      let settlement = carriedUses.map((use) => use.date).sort().at(-1);
      let carriedDebt = carriedUses.filter((use) => use.date === boundary).reduce((sum, use) => sum + use.days, 0);
      // 이월 기록이 아직 없으면 신청 연도 첫날에 앞 해의 부족분을 반영한다.
      if (!settlement || settlement < boundary) {
        carriedDebt = buildLedger(lotsUsed, yearUses.filter((use) => use.date < boundary), boundary, {
          debtSettledBefore: settlement
        }).debt;
        if (carriedDebt > 0) {
          yearUses.push({ id: `d:virtual:${requestYear}`, date: boundary, days: carriedDebt });
          settlement = boundary;
        }
      }
      const granted = approvalGrants.some((grant) => String(grant.year) === requestYear && grant.granted_on <= approval.date);
      const availableLots = lotsUsed.filter((lot) => approval.firstYear || requestYear === balanceYear ||
        !lot.id.startsWith(`g:virtual:${requestYear}`));
      const forecast = requestYear === nextYear ? projection : null;
      const canReceiveGrant = employedAtYearStart(leave, requestYear);
      const remainingBefore = forecast?.remainingOn(approval.date) ?? (canReceiveGrant
        ? buildLedger(availableLots, yearUses, approval.date, { debtSettledBefore: settlement }).totalRemaining : 0);
      if (forecast) carriedDebt = forecast.carriedDebt;
      const balanceShortfall = Math.max(0, approval.days - Math.max(remainingBefore, 0));
      const addedDebt = forecast ? negativeDays : balanceShortfall;
      requestBalance = {
        status: addedDebt > 0 ? "requested" : "confirmed",
        balanceYear: requestYear, remainingBefore, negativeDays: addedDebt,
        cumulativeNegativeDays: Math.max(0, -remainingBefore) + addedDebt,
        ...(!granted && !approval.firstYear ? {
          balanceReason: `${forecast && nextAnnual.length ? `${requestYear}년 부여 예정분 포함` : `${requestYear}년 연차 아직 부여 전`}${carriedDebt > 0 ? ` — 앞 해 마이너스 ${carriedDebt.toFixed(2)}일 이월` : ""}`
        } : {})
      };
    }
  }
  return {
    ...result,
    ...(opts.includeNextYearBalance && projection ? { nextYearBalance: {
      ...projection.balanceOn(nextStart),
      forecastRemaining: projection.forecastRemaining(hire ? annualAllocation(hire, Number(nextYear)) ?? 0 : 0)
    } } : {}),
    ...(requestBalance ? { approval: requestBalance } : {}),
    ...(opts.includeCurrentBalance ? { currentBalance: summarizeLedger({ ...result, asOf }, asOf.slice(0, 4)) } : {}),
    ...(base ? { debtBase: base.debt, remainingBase: base.totalRemaining } : {}),
    ...(requestsById ? { requestsById } : {}),
    asOf,
    sample: false
  };
}
