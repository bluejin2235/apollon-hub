import { NextRequest, NextResponse } from "next/server";
import { requireLeaveCeo } from "@/lib/leave/access";
import { kstToday, loadLedger } from "@/lib/leave/ledger-db";
import { nameMap } from "@/lib/leave/names";

export const runtime = "nodejs";
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * 퇴사 정산 계산 표시 (대표). 기준일(기본: 퇴사일, 없으면 오늘) 현재 남은 연차·리프레시, 마이너스를 보여 준다.
 * 금액(통상임금 기준 수당·공제)은 계산하지 않는다 — 급여는 사람이 처리 (가정).
 */
export async function GET(request: NextRequest) {
  const gate = await requireLeaveCeo(request);
  if ("error" in gate) return gate.error;
  const userId = request.nextUrl.searchParams.get("userId") ?? "";
  if (!/^[0-9a-f-]{36}$/i.test(userId)) return NextResponse.json({ error: "userId 형식" }, { status: 400 });
  const { data: st } = await gate.admin.from("leave_staff").select("hire_date, leave_date, dept, position").eq("user_id", userId).maybeSingle();
  if (!st) return NextResponse.json({ error: "직원을 찾지 못했습니다." }, { status: 404 });
  const asOfParam = request.nextUrl.searchParams.get("asOf") ?? "";
  const asOf = DATE_RE.test(asOfParam) ? asOfParam : st.leave_date ? String(st.leave_date) : kstToday();
  const ledger = await loadLedger(gate.admin, userId, asOf, { cutoff: true });
  const names = await nameMap(gate.admin, [userId]);
  const lots = ledger?.lots ?? [];
  const remainOf = (kind: string) => lots.filter((l) => l.kind === kind).reduce((a, l) => a + l.remaining, 0);
  const debt = ledger?.debt ?? 0;
  const total = ledger?.totalRemaining ?? 0;
  return NextResponse.json({
    name: names.get(userId) ?? "",
    hireDate: st.hire_date,
    leaveDate: st.leave_date ?? null,
    asOf,
    annualRemaining: remainOf("annual"),
    carryoverRemaining: remainOf("carryover"),
    refreshRemaining: remainOf("refresh"),
    totalRemaining: total,
    debt,
    // 정산 방향: 남은 연차가 있으면 미사용 수당 후보, 마이너스면 공제 후보 (금액은 사람이 판단)
    result: debt > 0 ? "마이너스 연차 정산 필요" : total > 0 ? "남은 연차 정산 필요" : "정산할 연차 없음",
    lots
  });
}
