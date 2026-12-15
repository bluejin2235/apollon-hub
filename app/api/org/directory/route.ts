import { NextRequest, NextResponse } from "next/server";
import { loadDirectory, requireActor } from "@/lib/org/server";

export const dynamic = "force-dynamic";

/** 조직도 · 프로필 카드용 자료. 휴대폰은 본인이 공개로 켠 것(과 본인·슈퍼관리자)만 넣어 보낸다. */
export async function GET(request: NextRequest) {
  const auth = await requireActor(request);
  if (auth instanceof NextResponse) return auth;
  const directory = await loadDirectory(auth.svc, auth.actor);
  return NextResponse.json(directory, { headers: { "Cache-Control": "no-store" } });
}
