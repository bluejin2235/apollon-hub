// 마이너스 연차는 대표 승인 없이는 생기지 않게 한다 (블루진 12-23: 「마이너스가 되면 대표이사한테 승인 … 빈틈이 있으면 승인 없이 못 쓰도록 다 막아」).
// 신청·수정은 「대표 승인 대기(requested)」로 보내고, 대표만 하는 조작(병가 나눔 · 부여 입력 · 전사연휴 · 휴일근무 수정)이
// 이미 확정된 휴가를 마이너스로 만들면 저장한 뒤 다시 계산해 되돌리고, 대표가 「마이너스 승인」(confirmNegative)을 눌렀을 때만 남긴다.
import type { SupabaseClient } from "@supabase/supabase-js";
import { NextResponse } from "next/server";
import { kstToday, loadLedger } from "@/lib/leave/ledger-db";

export const NEGATIVE_CONFIRM_CODE = "negative_confirm_required";

/** 오늘 기준과 올해 말 기준(예약된 휴가 포함) 중 큰 마이너스. 계산이 안 되면 null(저장 쪽에서 안전하게 되돌린다). */
export async function ledgerDebt(admin: SupabaseClient, userId: string, today = kstToday()): Promise<number | null> {
  try {
    const [now, yearEnd] = await Promise.all([
      loadLedger(admin, userId, today),
      loadLedger(admin, userId, `${today.slice(0, 4)}-12-31`)
    ]);
    return Math.max(now?.debt ?? 0, yearEnd?.debt ?? 0);
  } catch {
    return null;
  }
}

/** 여러 직원의 마이너스를 한 번에 잰다 (전사연휴처럼 모두에게 걸리는 변경용). */
export async function ledgerDebts(admin: SupabaseClient, userIds: string[], today = kstToday()) {
  const values = await Promise.all(userIds.map((id) => ledgerDebt(admin, id, today)));
  return new Map(userIds.map((id, index) => [id, values[index]]));
}

/** 변경 전후 마이너스를 비교해 새로 생긴 일수. 어느 한쪽이라도 계산 못 하면 null. */
export function addedDebt(before: number | null, after: number | null): number | null {
  if (before === null || after === null) return null;
  const added = Math.round((after - before) * 100) / 100;
  return added > 0 ? added : 0;
}

export function negativeConfirmResponse(added: number, who?: string) {
  return NextResponse.json({
    code: NEGATIVE_CONFIRM_CODE,
    negativeDays: added,
    error: `이 변경으로 ${who ? who + "의 " : ""}연차가 ${added.toFixed(2)}일 마이너스가 됩니다. 마이너스는 대표 승인이 필요합니다. 「마이너스 승인」을 확인한 뒤 다시 저장해 주세요.`
  }, { status: 409 });
}

export function negativeCheckFailed() {
  return NextResponse.json({ error: "연차 잔여를 다시 확인하지 못해 변경을 되돌렸습니다. 잠시 뒤 다시 시도해 주세요." }, { status: 500 });
}
