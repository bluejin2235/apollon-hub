import { readLeaveBody } from "@/lib/leave/json-body";
import { decideBirthday } from "@/lib/leave/decideBirthday";
import { NextRequest, NextResponse } from "next/server";
import { requireLeaveCeo } from "@/lib/leave/access";
export const runtime = "nodejs";

/** 생일 반차 예외 신청을 대표가 승인·반려한다 (순서도 3-1). 승인하면 확정 + 노션 등록, 둘 다 본인에게 메일. */
export async function POST(request: NextRequest) {
  const gate = await requireLeaveCeo(request);
  if ("error" in gate) return gate.error;
  const body = await readLeaveBody(request);
  if (!body) return NextResponse.json({ error: "요청 본문은 객체여야 합니다." }, { status: 400 });
  return decideBirthday(gate, body);
}
