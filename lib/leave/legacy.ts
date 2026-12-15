import { departedProfileIds, isActiveStaff } from "./staff-status";
import { isLeaveStaffId } from "./rules";
import { FOUNDATION_DAY_KIND, FOUNDATION_DAY_LABEL } from "./holidays";
import { effectiveBirthdayDates } from "./birthday";
import type { SupabaseClient } from "@supabase/supabase-js";
import { kstToday, loadDoneWeekendWork, loadLedger, loadLedgerHolidays, loadLeaveProjectLabels, type LedgerReads } from "@/lib/leave/ledger-db";
import { nameMap } from "@/lib/leave/names";
import { publicLeaveKind, type PublicLeave } from "@/lib/leave/annual";
import { congratsReason } from "@/lib/leave/congrats";
import { addDays, summarizeLedger, weekendGrant, type LeaveLotBalances } from "@/lib/leave/calc";

/** 이전 연차대장(2022~2025) 과거 기록. 허브 잔여 계산에는 쓰지 않고 연도별 보기 전용이다. */
export type LegacyRefreshRow = {
  project: string | null;
  workNote: string | null;
  workOn: string | null;
  hours: number | null;
  recognizedHours?: number | null;
  days: number | null;
  validFrom: string | null;
  validTo: string | null;
  place: string | null;
  memo: string | null;
};

export type LegacyDaily = {
  kind: string; // annual · half_am · half_pm · half · birthday_half · congrats · sick · menstrual · refresh_use · health_check · company_holiday · other
  title: string | null;
  startOn: string;
  endOn: string;
  days: number;
  holidayDays: number | null;
  needsCheck: boolean;
  note: string | null;
  requestId?: string;
  splitUse?: boolean;
  certificateRequestId?: string;
};

export type LegacyYear = Partial<LeaveLotBalances> & {
  dailyOnly?: boolean; // 연도 요약 없이 날짜별 기록만 있는 해
  daily: LegacyDaily[];
  year: number;
  source: "legacy" | "current";
  carryIn: number | null;
  grant: number | null;
  extra: number | null;
  companyHoliday: number | null;
  refresh: number | null;
  monthly: number[]; // 1~12월 사용일, 12칸
  used: number;
  remaining: number | null;
  memo: string | null;
  refreshRows: LegacyRefreshRow[];
};

export type LegacyPerson = { departed?: boolean; userId: string; name: string; dept: string | null; position: string | null; hireDate: string | null };

export type LegacyResponse = {
  person: LegacyPerson;
  years: LegacyYear[]; // 최신 연도 먼저
  people?: LegacyPerson[]; // 대표만: 직원 목록
};

export type PublicLegacyResponse = {
  years: (Pick<LegacyYear, "year" | "carryIn" | "grant" | "refresh" | "remaining"> & Partial<LeaveLotBalances> & {
    used: number | null;
    monthly: number[] | null;
    daily: (Omit<PublicLeave, "days"> & { days?: number })[];
    refreshRows: Pick<LegacyRefreshRow, "workOn" | "days" | "validTo">[];
  })[];
};

function publicDaily({ kind, startOn, endOn, days, title }: LegacyDaily) {
  const publicKind = publicLeaveKind(kind);
  return { kind: publicKind, startOn, endOn, ...(kind === "company_holiday" && title === FOUNDATION_DAY_LABEL ? { title } : {}), ...(publicKind === "off" ? {} : { days }) };
}

const n = (v: unknown): number | null => (v === null || v === undefined || v === "" ? null : Number.isFinite(Number(v)) ? Number(v) : null);

export function legacyRefreshRow(row: Record<string, unknown>, project: string | null): LegacyRefreshRow {
  return {
    project,
    workNote: (row.work_note as string | null) ?? null,
    workOn: row.work_on ? String(row.work_on) : null,
    hours: n(row.hours),
    recognizedHours: n(row.recognized_hours),
    days: n(row.refresh_days),
    validFrom: row.valid_from ? String(row.valid_from) : null,
    validTo: row.valid_to ? String(row.valid_to) : null,
    place: (row.place as string | null) ?? null,
    memo: (row.memo as string | null) ?? null
  };
}

export const refreshRecordKey = (userId: string, workOn: string, validTo: string | null, days: number | null) =>
  JSON.stringify([userId, workOn, validTo, days]);

const TIMED_NOTE = "시각이 붙은 일정이라 하루로 읽음";
const PLANNED_NOTE = "제목에 예정이 있어 확인 필요";

/** 플로우의 원문 대신 정해진 안내 문구만 반환한다. */
export function formatLegacyCheckNote(note: string | null, needsCheck: boolean): string | null {
  if (!needsCheck) return null;
  const messages: string[] = [];
  if (note?.includes("예정")) messages.push(PLANNED_NOTE);
  if (note && (/\b\d{10,14}\b/.test(note) || /\d{1,2}:\d{2}|시각|시간/.test(note))) messages.push(TIMED_NOTE);
  return messages.join(" · ") || "옮겨 온 기록 확인 필요";
}

async function loadLegacyRefresh(admin: SupabaseClient, userId: string) {
  return admin.from("leave_legacy_refresh").select("*").eq("user_id", userId)
    .order("work_on", { ascending: true, nullsFirst: true });
}

async function loadLegacyYears(admin: SupabaseClient, userId: string, refresh: ReturnType<typeof loadLegacyRefresh>, projects: ReturnType<typeof loadLeaveProjectLabels>): Promise<LegacyYear[]> {
  const [uq, rq, dq, projectFor] = await Promise.all([
    admin.from("leave_legacy_usage").select("year, carry_in, grant_days, extra_days, company_holiday, refresh, monthly, remaining, memo").eq("user_id", userId).order("year", { ascending: false }),
    refresh,
    admin.from("leave_legacy_daily").select("user_id, kind, title, start_on, end_on, days, holiday_days, needs_check, check_note").or(`user_id.eq.${userId},kind.eq.company_holiday`).order("start_on", { ascending: true }),
    projects
  ]);
  if (dq.error) throw dq.error;
  if (uq.error) throw uq.error;
  if (rq.error) throw rq.error;
  const rows = new Map<number, LegacyRefreshRow[]>();
  for (const r of rq.data ?? []) {
    const y = Number(r.year);
    const list = rows.get(y) ?? [];
    list.push(legacyRefreshRow(r, projectFor(r)));
    rows.set(y, list);
  }
  const daily = new Map<number, LegacyDaily[]>();
  for (const d of dq.data ?? []) {
    const y = Number(String(d.start_on).slice(0, 4));
    const list = daily.get(y) ?? [];
    const kind = String(d.kind);
    const personal = String(d.user_id) === userId;
    list.push({
      kind,
      title: kind === "menstrual" ? null : personal || kind === "company_holiday" ? (d.title as string | null) ?? null : null,
      startOn: String(d.start_on),
      endOn: String(d.end_on),
      days: Number(d.days),
      holidayDays: n(d.holiday_days),
      needsCheck: !!d.needs_check,
      note: formatLegacyCheckNote(d.check_note, !!d.needs_check)
    });
    daily.set(y, list);
  }
  const base: LegacyYear[] = (uq.data ?? []).map((u) => {
    const monthly = Array.from({ length: 12 }, (_, i) => n((u.monthly as unknown[] | null)?.[i]) ?? 0);
    return {
      year: Number(u.year),
      source: "legacy" as const,
      carryIn: n(u.carry_in),
      grant: n(u.grant_days),
      extra: n(u.extra_days),
      companyHoliday: n(u.company_holiday),
      refresh: n(u.refresh),
      monthly,
      used: monthly.reduce((a, b) => a + b, 0),
      remaining: n(u.remaining),
      memo: (u.memo as string | null) ?? null,
      refreshRows: rows.get(Number(u.year)) ?? [],
      daily: daily.get(Number(u.year)) ?? []
    };
  });
  const have = new Set(base.map((y) => y.year));
  for (const year of new Set([...daily.keys(), ...rows.keys()])) {
    const list = daily.get(year) ?? [];
    if (have.has(year) || (!rows.has(year) && !list.some((d) => d.kind !== "company_holiday"))) continue;
    base.push({ year, source: "legacy", dailyOnly: true, carryIn: null, grant: null, extra: null, companyHoliday: null, refresh: null, monthly: Array.from({ length: 12 }, () => 0), used: 0, remaining: null, memo: "이 해는 엑셀 요약이 없고 플로우 캘린더의 날짜별 기록만 있습니다.", refreshRows: rows.get(year) ?? [], daily: list });
  }
  return base.sort((a, b) => b.year - a.year);
}
async function loadRequestDays(admin: SupabaseClient, target: string, privateView: boolean, holidays: ReadonlySet<string>): Promise<Map<number, Map<string, LegacyDaily>>> {
  const byYear = new Map<number, Map<string, LegacyDaily>>();
  const pageSize = 500;
  for (let offset = 0; ; offset += pageSize) {
    const table = admin.from("leave_requests");
    const columns = privateView
      ? table.select("id, leave_type, start_on, end_on, days, reason, congrats_kind, cert_path")
      : table.select("id, leave_type, start_on, end_on, days, reason");
    const { data, error } = await columns
      .eq("user_id", target).eq("status", "confirmed").gte("end_on", "2021-01-01")
      .order("start_on").order("id").range(offset, offset + pageSize - 1);
    if (error) throw error;
    for (const row of data) {
      const r = effectiveBirthdayDates(row, holidays);
      const year = Number(r.start_on.slice(0, 4));
      const daily = byYear.get(year) ?? new Map<string, LegacyDaily>();
      daily.set(String(r.id), {
        requestId: String(r.id),
        kind: r.leave_type,
        title: privateView ? (r.leave_type === "congrats" ? congratsReason("congrats_kind" in r ? r.congrats_kind : null, r.reason) : r.reason) : null,
        startOn: r.start_on,
        endOn: r.end_on,
        days: Number(r.days),
        holidayDays: null,
        needsCheck: false,
        note: null,
        ...("cert_path" in r && r.cert_path ? { certificateRequestId: String(r.id) } : {})
      });
      byYear.set(year, daily);
    }
    if (data.length < pageSize) return byYear;
  }
}

/** 지난 연도 화면 자료 (API 와 미리보기가 같이 쓴다). 직원이 아니면 null. */
export async function buildLegacyResponse(admin: SupabaseClient, target: string, ceo: boolean, privateView: boolean, asOf = kstToday(), ledgerPromise = loadLedger(admin, target, asOf, { includeRequestDetails: true }), ownReads?: { staff: NonNullable<LedgerReads["staff"]>; profile: PromiseLike<{ data: { name: string | null } | null }>; holidays?: LedgerReads["holidays"] }): Promise<LegacyResponse | PublicLegacyResponse | null> {
  const people = async () => {
    if (!ceo && ownReads) {
      const [{ data, error }, profile] = await Promise.all([ownReads.staff, ownReads.profile]);
      if (error) throw error;
      return { rows: data ? [data] : [], names: new Map([[target, String(profile.data?.name ?? "")]]) };
    }
    const staff = admin.from("leave_staff").select("user_id, dept, position, hire_date, leave_date");
    const { data, error } = await (ceo ? staff : staff.eq("user_id", target));
    if (error) throw error;
    const rows = (data ?? []).filter((row) => row.user_id === target || isLeaveStaffId(row.user_id));
    return { rows, names: await nameMap(admin, rows.map((row) => String(row.user_id))) };
  };
  const refresh = loadLegacyRefresh(admin, target);
  const weekendPromise = loadDoneWeekendWork(admin, target, true);
  const projects = Promise.all([refresh, weekendPromise]).then(([imported, weekend]) =>
    loadLeaveProjectLabels(admin, [...(imported.data ?? []), ...(weekend.data ?? [])]));
  const holidayRows = Promise.resolve(ownReads?.holidays ?? loadLedgerHolidays(admin));
  const [{ rows, names }, years, ledger, requestDaysByYear, weekend, projectFor, holidays] = await Promise.all([
    people(),
    loadLegacyYears(admin, target, refresh, projects),
    ledgerPromise.catch(() => null),
    holidayRows.then(({ data, error }) => {
      if (error) throw error;
      return loadRequestDays(admin, target, privateView, new Set(data.map((row) => row.holiday_on)));
    }),
    weekendPromise,
    projects,
    holidayRows
  ]);
  const departed = await departedProfileIds(admin, rows.map(row => String(row.user_id)));
  const all: LegacyPerson[] = rows
    .map((s) => ({
      userId: String(s.user_id),
      name: names.get(String(s.user_id)) ?? "",
      dept: (s.dept as string | null) ?? null,
      position: (s.position as string | null) ?? null,
      departed: departed.has(String(s.user_id)) || !isActiveStaff({ leave_date: s.leave_date }, asOf),
      hireDate: s.hire_date ? String(s.hire_date) : null
    }))
    .sort((a, b) => a.name.localeCompare(b.name, "ko"));
  const person = all.find((p) => p.userId === target);
  if (!person) return null;

  // 올해: 지금 원장에서 읽은 요약 (과거 연도와 같은 모양으로 맞춘다)
  const thisYear = Number(asOf.slice(0, 4));
  if (weekend.error) throw weekend.error;
  const refreshByYear = new Map<number, LegacyRefreshRow[]>();
  for (const row of weekend.data ?? []) {
    const year = Number(String(row.work_on).slice(0, 4));
    const entries = refreshByYear.get(year) ?? [];
    const grant = weekendGrant(row);
    entries.push({
      project: projectFor(row), workNote: row.work_note ?? null, workOn: row.work_on ?? null,
      hours: n(row.hours), recognizedHours: n(row.recognized_hours ?? row.hours), days: grant.days, validFrom: row.valid_from ?? addDays(row.work_on, 1),
      validTo: grant.expiresOn, place: row.work_place ?? null, memo: null
    });
    refreshByYear.set(year, entries);
  }
  // 휴일 변경으로 차감일이 하나도 남지 않은 신청도 저장 당시 일수로 되돌리지 않는다.
  if (ledger?.requestsById) {
    const charged = new Set(ledger.uses.map(use => use.id));
    for (const [id, request] of ledger.requestsById) {
      if (!["annual", "half_am", "half_pm"].includes(request.kind) || charged.has("r:" + id)) continue;
      const row = requestDaysByYear.get(Number(request.startOn.slice(0, 4)))?.get(id);
      if (row) row.days = 0;
    }
  }
  const consumedRequestIds = new Set<string>();
  const requestUsesByYear = new Map<number, LegacyDaily[]>();
  if (ledger) {
    const monthly = Array.from({ length: 12 }, () => 0);
    const daily: LegacyDaily[] = [];
    const displayed = new Map<string, LegacyDaily>();
    for (const use of ledger.uses) {
      const year = Number(use.date.slice(0, 4));
      const source = use.id.slice(0, 2);
      const requestId = use.id.slice(2);
      const request = source === "r:" || source === "s:" ? ledger.requestsById?.get(requestId) : undefined;
      const requestDay = requestDaysByYear.get(Number(request?.startOn.slice(0, 4)))?.get(requestId);
      const split = request && request.startOn.slice(0, 4) !== request.endOn.slice(0, 4);
      if (year !== thisYear && !split) continue;
      if (year === thisYear) monthly[+use.date.slice(5, 7) - 1] += use.days;
      if (requestDay) consumedRequestIds.add(requestId);
      const key = year + ":" + use.id;
      const previousRow = displayed.get(key);
      if (previousRow) {
        if (split || !requestDay || source === "r:") previousRow.days += use.days;
        if (split && previousRow.endOn < use.date) previousRow.endOn = use.date;
        continue;
      }
      if (requestDay && !split) {
        const row = { ...requestDay, days: source === "r:" ? use.days : requestDay.days };
        displayed.set(key, row);
        daily.push(row);
        continue;
      }
      const entry: LegacyDaily = {
        kind: request?.kind ?? (source === "h:" ? "company_holiday" : source === "d:" ? "carried_debt" : "other"),
        title: requestDay?.title ?? null,
        startOn: use.date,
        endOn: split ? use.date : request?.endOn ?? use.date,
        days: use.days,
        holidayDays: null,
        needsCheck: false,
        note: requestDay?.note ?? null,
        ...(request ? { requestId } : {}),
        ...(split ? { splitUse: true } : {}),
        ...(requestDay?.certificateRequestId ? { certificateRequestId: requestDay.certificateRequestId } : {})
      };
      if (request) displayed.set(key, entry);
      if (year === thisYear) daily.push(entry);
      else {
        const entries = requestUsesByYear.get(year) ?? [];
        entries.push(entry);
        requestUsesByYear.set(year, entries);
      }
    }
    const { carryGiven, carryUsed, carryRemain, carryExpired, grant, grantUsed, grantRemain, refreshGiven, used, remaining } = ledger.currentBalance ?? summarizeLedger(ledger, String(thisYear));
    const imported = years.findIndex((entry) => entry.year === thisYear);
    const previous = imported >= 0 ? years.splice(imported, 1)[0] : undefined;
    years.unshift({
      year: thisYear,
      source: "current",
      carryIn: carryGiven,
      carryUsed,
      carryRemain,
      carryExpired,
      grant,
      grantUsed,
      grantRemain,
      extra: null,
      companyHoliday: null,
      refresh: refreshGiven,
      monthly,
      used,
      remaining,
      memo: null,
      refreshRows: previous?.refreshRows ?? [],
      daily: [...daily, ...(previous?.daily ?? [])]
    });
  }
  for (const year of new Set([...requestDaysByYear.keys(), ...requestUsesByYear.keys(), ...refreshByYear.keys()])) {
    const daily = [
      ...(requestUsesByYear.get(year) ?? []),
      ...[...(requestDaysByYear.get(year)?.entries() ?? [])]
        .filter(([id]) => !consumedRequestIds.has(id)).map(([, row]) => row)
    ];
    const refreshRows = refreshByYear.get(year) ?? [];
    if (!daily.length && !refreshRows.length) continue;
    const entry = years.find((item) => item.year === year);
    if (entry) {
      entry.daily = [...entry.daily, ...daily].sort((a, b) => a.startOn.localeCompare(b.startOn));
      entry.refreshRows.push(...refreshRows.filter((row) => !entry.refreshRows.some((imported) =>
        imported.workOn === row.workOn && imported.validTo === row.validTo && imported.days === row.days
      )));
    } else {
      years.push({ year, source: "legacy", dailyOnly: true, carryIn: null, grant: null, extra: null, companyHoliday: null, refresh: null, monthly: Array.from({ length: 12 }, () => 0), used: 0, remaining: null, memo: "이 해는 신청 원장의 날짜별 기록만 있습니다.", refreshRows, daily });
    }
  }
  const foundationByYear = new Map((holidays.data ?? []).filter((row) => row.kind === FOUNDATION_DAY_KIND)
    .map((row) => [Number(row.holiday_on.slice(0, 4)), row.holiday_on]));
  for (const entry of years) {
    const date = foundationByYear.get(entry.year);
    if (!date) continue;
    entry.daily = entry.daily.filter((row) => row.kind !== "company_holiday" || (row.title !== FOUNDATION_DAY_LABEL && row.startOn !== date));
    entry.daily.push({ kind: "company_holiday", title: FOUNDATION_DAY_LABEL, startOn: date, endOn: date,
      days: 0, holidayDays: 0, needsCheck: false, note: null });
    entry.daily.sort((a, b) => a.startOn.localeCompare(b.startOn));
  }
  years.sort((a, b) => b.year - a.year);
  if (privateView) return { person, years, ...(ceo ? { people: all.filter((person) => isLeaveStaffId(person.userId)) } : {}) };

  // 공개 응답은 허용한 필드만 새 객체에 담는다.
  return { years: years.filter(({ year }) => year >= 2021).map((entry) => ({
    year: entry.year, carryIn: entry.carryIn, grant: entry.grant, refresh: entry.refresh,
    carryUsed: entry.carryUsed, carryRemain: entry.carryRemain, carryExpired: entry.carryExpired,
    grantUsed: entry.grantUsed, grantRemain: entry.grantRemain,
    used: entry.dailyOnly ? null : entry.used, remaining: entry.remaining, monthly: entry.dailyOnly ? null : entry.monthly,
    daily: [...new Map(entry.daily.map(publicDaily).map((row) => [JSON.stringify(row), row])).values()],
    refreshRows: entry.refreshRows.map(({ workOn, days, validTo }) => ({ workOn, days, validTo }))
  })) };
}
