import { readLeaveBody } from "@/lib/leave/json-body";
import { decideChange } from "@/lib/leave/decideChange";
import { NextRequest, NextResponse } from "next/server";
import { requireLeaveCeo } from "@/lib/leave/access";
export const runtime = "nodejs";

/**
 * 대표가 요청 내용과 기존 휴가·근무 규칙을 확인하고 원본에 반영한다.
 * body: { id, result: "changed" | "cancelled" | "rejected", note?, newStartOn?, newEndOn?, newHalf? }
 */
export async function POST(request: NextRequest) {
  const gate = await requireLeaveCeo(request);
  if ("error" in gate) return gate.error;
  const b = await readLeaveBody(request);
  if (!b) return NextResponse.json({ error: "요청 본문은 객체여야 합니다." }, { status: 400 });
  return decideChange(gate, b);
}
