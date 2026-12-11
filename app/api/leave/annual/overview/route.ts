import { NextRequest, NextResponse } from "next/server";
import { requireLeaveUser } from "@/lib/leave/access";
import { kstToday } from "@/lib/leave/ledger-db";
import { buildAnnualPersonal, buildAnnualTeam } from "@/lib/leave/overview";

export const runtime = "nodejs";

/** 조회 범위에 따라 개인 자료 또는 전사 자료를 반환한다. */
export async function GET(request: NextRequest) {
  const gate = await requireLeaveUser(request);
  if ("error" in gate) return gate.error;
  const { admin, user } = gate;
  const scope = request.nextUrl.searchParams.get("scope");
  const asOf = kstToday();
  try {
    if (scope === "team") return NextResponse.json(await buildAnnualTeam(admin, asOf));
    const personal = buildAnnualPersonal(admin, user.id, user.email?.split("@")[0] ?? "", asOf);
    const [me, team] = await Promise.all([personal, scope === "personal" ? null : buildAnnualTeam(admin, asOf)]);
    if (me) return NextResponse.json({ ...me, ...team });
  } catch {
    return NextResponse.json({ error: "연차대장 자료를 불러오지 못했습니다." }, { status: 500 });
  }
  return NextResponse.json({ error: "내 연차 자료를 불러오지 못했습니다." }, { status: 500 });
}
