import type { SupabaseClient } from "@supabase/supabase-js";

export const kstToday = () => new Date(Date.now() + 9 * 3600 * 1000).toISOString().slice(0, 10);

type Employment = { status?: string | null; hire_date?: string | null; leave_date?: string | null };

/** 퇴사 상태를 우선하고, 날짜만 있으면 퇴사일 당일까지 재직한다. 입사일이 없는 기존 자료도 보존한다. */
export function isActiveStaff(row: Employment, today = kstToday()) {
  return row.status !== "퇴사" && (!row.hire_date || row.hire_date <= today) && (!row.leave_date || row.leave_date >= today);
}

export function validDepartureOrder(hireDate: string | null, leaveDate: string) {
  return !!hireDate && hireDate < leaveDate;
}

export function employedInYear(row: Employment, year: number) {
  return (!row.hire_date || row.hire_date <= `${year}-12-31`) &&
    isActiveStaff({ leave_date: row.leave_date }, `${year}-01-01`);
}

export const activeStaffFilter = (today = kstToday()) => `leave_date.is.null,leave_date.gte.${today}`;

export async function departedProfileIds(admin: SupabaseClient, ids: string[]) {
  const result = new Set<string>();
  const unique = [...new Set(ids.filter(Boolean))];
  for (let i = 0; i < unique.length; i += 100) {
    const { data, error } = await admin.from("profiles").select("id, status").in("id", unique.slice(i, i + 100));
    if (error) throw new Error("퇴사 여부를 확인하지 못했습니다.");
    for (const row of data) if (!isActiveStaff(row)) result.add(String(row.id));
  }
  return result;
}

export async function departedIds(admin: SupabaseClient, ids: string[], today = kstToday()) {
  const result = new Set<string>();
  const unique = [...new Set(ids.filter(Boolean))];
  for (let i = 0; i < unique.length; i += 100) {
    const batch = unique.slice(i, i + 100);
    const [staff, profiles] = await Promise.all([
      admin.from("leave_staff").select("user_id, leave_date").in("user_id", batch),
      departedProfileIds(admin, batch)
    ]);
    if (staff.error) throw new Error("퇴사 여부를 확인하지 못했습니다.");
    for (const id of profiles) result.add(id);
    for (const row of staff.data) if (!isActiveStaff(row, today)) result.add(String(row.user_id));
  }
  return result;
}
