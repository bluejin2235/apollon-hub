import { NextRequest, NextResponse } from "next/server";
import { requireLeaveUser } from "@/lib/leave/access";
import { kstToday, loadLedger, sampleLedger } from "@/lib/leave/ledger-db";

export const runtime = "nodejs";

/** 내 연차 장부 (건별: 근무일·받은·쓴·남은·소멸 예정일). 오픈 전: 이택진 계정만 (서버 검사). */
export async function GET(request: NextRequest) {
  const gate = await requireLeaveUser(request);
  if ("error" in gate) return gate.error;
  const asOf = kstToday();
  try {
    const live = await loadLedger(gate.admin, gate.user.id, asOf);
    if (live) return NextResponse.json(live);
    // 운영에서는 가짜 데이터를 보이지 않는다
    if (process.env.NODE_ENV === "production") {
      return NextResponse.json({ lots: [], debt: 0, totalRemaining: 0, uses: [], asOf, sample: false });
    }
    return NextResponse.json(sampleLedger(asOf));
  } catch (err) {
    console.error("[leave/ledger]", err);
    // 표가 아직 없는 로컬에서는 예시로 화면을 확인할 수 있게 한다
    if (process.env.NODE_ENV !== "production") return NextResponse.json(sampleLedger(asOf));
    return NextResponse.json({ error: "load failed" }, { status: 500 });
  }
}
