import { NextRequest, NextResponse } from "next/server";
import { loadDirectory, requireActor } from "@/lib/org/server";

export const dynamic = "force-dynamic";

/** 조직도 · 프로필 카드용 자료. 휴대폰은 본인이 공개로 켠 것(과 본인·슈퍼관리자)만 넣어 보낸다. */
export async function GET(request: NextRequest) {
  const auth = await requireActor(request);
  if (auth instanceof NextResponse) return auth;
  // 관리자 화면(구성원 관리)만 ?admin=1 로 비공개 번호까지 받는다. 조직도 · 프로필 카드는 공개한 번호만.
  const adminView = request.nextUrl.searchParams.get("admin") === "1" && auth.actor.role === "슈퍼관리자";
  const directory = await loadDirectory(auth.svc, auth.actor, adminView);
  return NextResponse.json(directory, { headers: { "Cache-Control": "no-store" } });
}
