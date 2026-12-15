import type { SupabaseClient } from "@supabase/supabase-js";
import { carryoverExpiresOn, yearEndCarry } from "./calc";
import { loadLedger } from "./ledger-db";

/**
 * 해 시작 때 만든 이월분(carryover)과 이월 마이너스(carried_debt)를 지난해 장부 기준으로 다시 계산해 고친다.
 * 이월 확정 뒤에 전년도 날짜로 소급 입력·수정이 들어오면 호출한다. 올해 할당(annual)은 건드리지 않는다 (대표 직접 입력 보호).
 * 이월 행이 이미 없던 사람은 그대로 둔다(해 시작 만들기를 안 한 해는 건드리지 않음).
 */
export async function recalcCarry(admin: SupabaseClient, userId: string, year: number, strict = false): Promise<{ changed: boolean }> {
  const { data: rows, error } = await admin.from("leave_grants").select("id, kind, days").eq("user_id", userId).eq("year", year).in("kind", ["annual", "carryover", "carried_debt"]);
  if (error && strict) throw error;
  if (!rows || !rows.some((x) => x.kind === "annual")) return { changed: false }; // 이 해 시작 연차를 아직 안 만들었으면 할 일 없음
  const prev = await loadLedger(admin, userId, `${year - 1}-12-31`, { cutoff: true }).catch((error: unknown) => {
    if (strict) throw error;
    return null;
  });
  if (!prev) return { changed: false };
  const { carry, debt } = yearEndCarry(prev);
  let changed = false;
  for (const [kind, days, note, exp] of [
    ["carryover", carry, `${year - 1} 남은 연차 이월 (재계산)`, carryoverExpiresOn(year)],
    ["carried_debt", debt, `${year - 1} 마이너스 연차 이월 (재계산)`, null]
  ] as const) {
    const cur = rows.find((x) => x.kind === kind);
    const curDays = cur ? Number(cur.days) : 0;
    if (Math.abs(curDays - days) < 1e-9) continue;
    changed = true;
    const saved = cur && days <= 0 ? await admin.from("leave_grants").delete().eq("id", cur.id)
      : cur ? await admin.from("leave_grants").update({ days, note }).eq("id", cur.id)
      : await admin.from("leave_grants").insert({ user_id: userId, kind, year, days, granted_on: `${year}-01-01`, expires_on: exp, note });
    if (saved.error && strict) throw saved.error;
  }
  return { changed };
}

/** 소급 입력·수정이 들어온 날짜(date)가 지난해 이전이면, 그 다음 해부터 올해까지 이월을 다시 계산 */
export async function recalcCarryAfter(admin: SupabaseClient, userId: string, date: string, today: string, strict = false): Promise<void> {
  const ty = +today.slice(0, 4);
  for (let y = +date.slice(0, 4) + 1; y <= ty; y++) {
    try {
      await recalcCarry(admin, userId, y, strict);
    } catch (error) {
      if (strict) throw error;
    }
  }
}

export async function weekendCarryWarning(admin: SupabaseClient, userId: string, date: string, today: string) {
  try {
    await recalcCarryAfter(admin, userId, date, today, true);
  } catch {
    return "이월 재계산 실패, 다시 저장하거나 대표 관리에서 재계산";
  }
}
