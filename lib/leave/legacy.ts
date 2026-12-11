import type { SupabaseClient } from "@supabase/supabase-js";
import { kstToday, loadLedger } from "@/lib/leave/ledger-db";
import { nameMap } from "@/lib/leave/names";

/** 이전 연차대장(2022~2025) 과거 기록. 허브 잔여 계산에는 쓰지 않고 연도별 보기 전용이다. */
export type LegacyRefreshRow = {
  project: string | null;
  workNote: string | null;
  workOn: string | null;
  hours: number | null;
  days: number | null;
  validFrom: string | null;
  validTo: string | null;
  place: string | null;
  memo: string | null;
};

export type LegacyYear = {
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

export type LegacyPerson = { userId: string; name: string; dept: string | null; position: string | null; hireDate: string | null };

export type LegacyResponse = {
  person: LegacyPerson;
  years: LegacyYear[]; // 최신 연도 먼저
  people?: LegacyPerson[]; // 대표만: 직원 목록
};

const n = (v: unknown): number | null => (v === null || v === undefined || v === "" ? null : Number.isFinite(Number(v)) ? Number(v) : null);

export async function loadLegacyYears(admin: SupabaseClient, userId: string): Promise<LegacyYear[]> {
  const [uq, rq] = await Promise.all([
    admin.from("leave_legacy_usage").select("year, carry_in, grant_days, extra_days, company_holiday, refresh, monthly, remaining, memo").eq("user_id", userId).order("year", { ascending: false }),
    admin.from("leave_legacy_refresh").select("year, project, work_note, work_on, hours, refresh_days, valid_from, valid_to, place, memo").eq("user_id", userId).order("work_on", { ascending: true, nullsFirst: true })
  ]);
  if (uq.error) throw uq.error;
  if (rq.error) throw rq.error;
  const rows = new Map<number, LegacyRefreshRow[]>();
  for (const r of rq.data ?? []) {
    const y = Number(r.year);
    const list = rows.get(y) ?? [];
    list.push({
      project: (r.project as string | null) ?? null,
      workNote: (r.work_note as string | null) ?? null,
      workOn: r.work_on ? String(r.work_on) : null,
      hours: n(r.hours),
      days: n(r.refresh_days),
      validFrom: r.valid_from ? String(r.valid_from) : null,
      validTo: r.valid_to ? String(r.valid_to) : null,
      place: (r.place as string | null) ?? null,
      memo: (r.memo as string | null) ?? null
    });
    rows.set(y, list);
  }
  return (uq.data ?? []).map((u) => {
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
      refreshRows: rows.get(Number(u.year)) ?? []
    };
  });
}
/** 지난 연도 화면 자료 (API 와 미리보기가 같이 쓴다). 직원이 아니면 null. */
export async function buildLegacyResponse(admin: SupabaseClient, target: string, ceo: boolean): Promise<LegacyResponse | null> {
  const staffQ = await admin.from("leave_staff").select("user_id, dept, position, hire_date");
  if (staffQ.error) throw staffQ.error;
  const names = await nameMap(admin, (staffQ.data ?? []).map((s) => String(s.user_id)));
  const all: LegacyPerson[] = (staffQ.data ?? [])
    .map((s) => ({
      userId: String(s.user_id),
      name: names.get(String(s.user_id)) ?? "",
      dept: (s.dept as string | null) ?? null,
      position: (s.position as string | null) ?? null,
      hireDate: s.hire_date ? String(s.hire_date) : null
    }))
    .sort((a, b) => a.name.localeCompare(b.name, "ko"));
  const person = all.find((p) => p.userId === target);
  if (!person) return null;

  const years = await loadLegacyYears(admin, target);

  // 올해: 지금 원장에서 읽은 요약 (과거 연도와 같은 모양으로 맞춘다)
  const asOf = kstToday();
  const thisYear = Number(asOf.slice(0, 4));
  const ledger = await loadLedger(admin, target, asOf).catch(() => null);
  if (ledger) {
    const monthly = Array.from({ length: 12 }, () => 0);
    for (const u of ledger.uses) if (u.date.slice(0, 4) === String(thisYear)) monthly[+u.date.slice(5, 7) - 1] += u.days;
    const carry = ledger.lots.filter((l) => l.kind === "carryover").reduce((a, l) => a + l.days, 0);
    const grant = ledger.lots.filter((l) => l.kind === "annual" && l.grantedOn.slice(0, 4) === String(thisYear)).reduce((a, l) => a + l.days, 0);
    const refresh = ledger.lots.filter((l) => l.kind === "refresh").reduce((a, l) => a + l.days, 0);
    years.unshift({
      year: thisYear,
      source: "current",
      carryIn: carry,
      grant,
      extra: null,
      companyHoliday: null,
      refresh,
      monthly,
      used: monthly.reduce((a, b) => a + b, 0),
      remaining: ledger.totalRemaining,
      memo: null,
      refreshRows: []
    });
  }
  return { person, years, ...(ceo ? { people: all } : {}) };
}