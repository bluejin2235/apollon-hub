import { NextRequest, NextResponse } from "next/server";
import { isLeaveCeo, requireLeaveUser } from "@/lib/leave/access";
import { buildLegacyResponse } from "@/lib/leave/legacy";

export const runtime = "nodejs";

/** 지난 연도(2022~2025 과거 기록 + 올해 요약). 본인은 자기 것만, 대표는 ?userId= 로 직원별. */
export async function GET(request: NextRequest) {
  const gate = await requireLeaveUser(request);
  if ("error" in gate) return gate.error;
  const { admin, user } = gate;
  const ceo = await isLeaveCeo(admin, user);
  const asked = request.nextUrl.searchParams.get("userId");
  if (asked && asked !== user.id && !ceo) return NextResponse.json({ error: "forbidden" }, { status: 403 });
  try {
    const body = await buildLegacyResponse(admin, asked && ceo ? asked : user.id, ceo);
    if (!body) return NextResponse.json({ error: "not found" }, { status: 404 });
    return NextResponse.json(body);
  } catch (err) {
    console.error("[leave/legacy]", err);
    return NextResponse.json({ error: "load failed" }, { status: 500 });
  }
}