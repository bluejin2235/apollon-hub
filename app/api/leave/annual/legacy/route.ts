import { isLeaveStaffId } from "@/lib/leave/rules";
import { NextRequest, NextResponse } from "next/server";
import { isLeaveCeo, isLeavePreviewEmail, requireLeaveUser } from "@/lib/leave/access";
import { buildLegacyResponse } from "@/lib/leave/legacy";

export const runtime = "nodejs";

/** 지난 연도(2022~2025 과거 기록 + 올해 요약). 다른 직원에게는 날짜, 대분류, 일수와 집계만 공개한다. */
export async function GET(request: NextRequest) {
  const gate = await requireLeaveUser(request, "ledger");
  if ("error" in gate) return gate.error;
  const { admin, user } = gate;
  const ceo = isLeavePreviewEmail(user.email) && await isLeaveCeo(admin, user);
  const asked = request.nextUrl.searchParams.get("userId");
  const target = asked || user.id;
  if (asked && !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(asked)) return NextResponse.json({ error: "직원 번호 형식이 올바르지 않습니다." }, { status: 400 });
  if (target !== user.id && !isLeaveStaffId(target)) return NextResponse.json({ error: "직원 기록을 찾지 못했습니다." }, { status: 404 });
  try {
    const body = await buildLegacyResponse(admin, target, ceo, ceo || target === user.id);
    if (!body) return NextResponse.json({ error: "직원 기록을 찾지 못했습니다." }, { status: 404 });
    return NextResponse.json(body, { headers: { "Cache-Control": "private, no-store" } });
  } catch (err) {
    console.error("[leave/legacy]", err);
    return NextResponse.json({ error: "직원 기록을 불러오지 못했습니다." }, { status: 500 });
  }
}
