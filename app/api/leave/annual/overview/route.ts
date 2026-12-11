import { NextRequest, NextResponse } from "next/server";
import { requireLeaveUser } from "@/lib/leave/access";
import { buildAnnualOverview } from "@/lib/leave/overview";

export const runtime = "nodejs";

/** 연차·반차 새 화면이 한 번에 쓰는 자료: 내 잔여·내 휴가·팀 일정·휴일. 병가·경조 사유는 나가지 않는다. */
export async function GET(request: NextRequest) {
  const gate = await requireLeaveUser(request);
  if ("error" in gate) return gate.error;
  const { admin, user } = gate;
  const body = await buildAnnualOverview(admin, user.id, user.email?.split("@")[0] ?? "");
  if (!body) return NextResponse.json({ error: "load failed" }, { status: 500 });
  return NextResponse.json(body);
}
