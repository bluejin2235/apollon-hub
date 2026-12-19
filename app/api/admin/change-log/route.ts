import { NextRequest, NextResponse } from "next/server";
import { jsonError, requireActor } from "@/lib/org/server";

export const dynamic = "force-dynamic";

/** 관리자 변경 기록 (슈퍼관리자만 읽음). 최근 200건. */
export async function GET(request: NextRequest) {
  const auth = await requireActor(request, { superOnly: true });
  if (auth instanceof NextResponse) return auth;
  const res = await auth.svc
    .from("admin_change_log")
    .select("id, actor_name, action, target, detail, created_at")
    .order("created_at", { ascending: false })
    .limit(200);
  if (res.error) return jsonError("관리자 변경 기록 표가 아직 준비되지 않았습니다.", 409);
  return NextResponse.json({ items: res.data ?? [] }, { headers: { "Cache-Control": "no-store" } });
}
