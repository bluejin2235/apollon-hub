import { NextRequest, NextResponse } from "next/server";
import { getApiUser, getServiceSupabase } from "@/lib/auth/get-api-user";
import { isOfficeViewer } from "@/lib/office/access";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** 허브 첫 화면이 「사무실」 카드를 보여줄지 묻는다. 대표 계정만 true (서버 판정). */
export async function GET(request: NextRequest) {
  const user = await getApiUser(request);
  const admin = getServiceSupabase();
  const allowed = !!user && !!admin && (await isOfficeViewer(admin, user));
  return NextResponse.json({ allowed }, { headers: { "Cache-Control": "no-store" } });
}
