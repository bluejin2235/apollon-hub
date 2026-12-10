import type { SupabaseClient } from "@supabase/supabase-js";
import { buildLedger, type LedgerResult, type LotInput, type UseInput } from "./calc";

export type LeaveLedger = LedgerResult & { asOf: string; sample: boolean };

export const kstToday = (): string => new Date(Date.now() + 9 * 3600 * 1000).toISOString().slice(0, 10);

/** 로컬에서 표가 없을 때만 보이는 예시 (숫자는 모두 가짜) */
export function sampleLedger(asOf: string): LeaveLedger {
  const lots: LotInput[] = [
    { id: "c", kind: "carryover", label: "2026 이월", grantedOn: "2027-01-01", days: 3, expiresOn: "2027-06-30" },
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

/** DB 의 한 직원 기록으로 장부를 만든다. 기록이 하나도 없으면 null. */
export async function loadLedger(admin: SupabaseClient, userId: string, asOf: string, opts: { cutoff?: boolean } = {}): Promise<LeaveLedger | null> {
  // opts.cutoff: 기준일 이후의 지급·사용은 장부에서 뺀다 (퇴사 정산·해 말 이월 계산용)
  const [g, w, r, h] = await Promise.all([
    admin.from("leave_grants").select("id, kind, year, days, granted_on, expires_on").eq("user_id", userId),
    admin.from("leave_weekend_work").select("id, work_on, hours, refresh_days, expires_on").eq("user_id", userId).eq("status", "done"),
    admin.from("leave_requests").select("id, leave_type, start_on, days, annual_days").eq("user_id", userId).eq("status", "confirmed"),
    admin.from("leave_holidays").select("holiday_on, label, days, kind")
  ]);
  for (const x of [g, w, r, h]) if (x.error) throw new Error(x.error.message);
  const grants = g.data ?? [];
  if (grants.length === 0 && (w.data ?? []).length === 0 && (r.data ?? []).length === 0) return null;

  const lots: LotInput[] = [
    ...grants.filter((x) => x.kind !== "carried_debt").map((x) => ({
      id: `g:${x.id}`,
      kind: x.kind as "carryover" | "annual",
      label: x.kind === "carryover" ? `${x.year - 1} 이월` : `${x.year} 올해 할당`,
      grantedOn: String(x.granted_on),
      days: n(x.days as Num),
      expiresOn: x.expires_on ? String(x.expires_on) : null
    })),
    ...(w.data ?? []).map((x) => ({
      id: `w:${x.id}`,
      kind: "refresh" as const,
      label: `주말근무 ${String(x.work_on).slice(5)} (${n(x.hours as Num)}시간)`,
      grantedOn: String(x.work_on),
      days: n(x.refresh_days as Num),
      expiresOn: x.expires_on ? String(x.expires_on) : null
    }))
  ];
  const uses: UseInput[] = [
    ...(r.data ?? [])
      // 생일 반차는 연차에서 차감하지 않는다 (신청 카드 「차감 없음」, 메일 「연차 잔여에서 차감되지 않습니다」)
      .filter((x) => !String(x.leave_type).startsWith("sick") && x.leave_type !== "congrats" && x.leave_type !== "birthday_half")
      .map((x) => ({ id: `r:${x.id}`, date: String(x.start_on), days: n(x.days as Num) })),
    // 병가는 대표가 나눈 연차 일수만 연차에서 뺀다. 아직 안 나눴으면: 업무 관련 병가는 0일, 그 외(감기 등)는 연차 규정대로 전부 연차
    ...(r.data ?? [])
      .filter((x) => String(x.leave_type).startsWith("sick"))
      .map((x) => ({ id: `s:${x.id}`, date: String(x.start_on), days: sickAnnualDays(x.leave_type as string, x.days as Num, x.annual_days as Num) }))
      .filter((u) => u.days > 0),
    // 지난해에서 넘어온 마이너스: 해 첫날 올해 할당에서 차감하고, 모자라면 마이너스로 남는다
    ...grants.filter((x) => x.kind === "carried_debt").map((x) => ({ id: `d:${x.id}`, date: String(x.granted_on), days: n(x.days as Num) })),
    // 전사연휴(company)만 전원 연차에서 자동 차감. 법정 공휴일(public)은 그날을 안 세므로 차감 없음
    ...(h.data ?? []).filter((x) => x.kind !== "public").map((x) => ({ id: `h:${x.holiday_on}`, date: String(x.holiday_on), days: n(x.days as Num) }))
  ];
  const cut = !!opts.cutoff;
  return {
    ...buildLedger(
      cut ? lots.filter((l) => l.grantedOn <= asOf) : lots,
      cut ? uses.filter((u) => u.date <= asOf) : uses,
      asOf
    ),
    asOf,
    sample: false
  };
}
