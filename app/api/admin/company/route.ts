import { NextRequest, NextResponse } from "next/server";
import { cleanText, jsonError, logAdminChange, requireActor } from "@/lib/org/server";

export const dynamic = "force-dynamic";

/** 회사 정보(회사명) 바꾸기. 로고는 /api/me/photo (kind=company). */
export async function PUT(request: NextRequest) {
  const auth = await requireActor(request, { superOnly: true });
  if (auth instanceof NextResponse) return auth;
  const { actor, svc } = auth;
  const body = (await request.json().catch(() => ({}))) as { name?: unknown };
  const name = cleanText(body.name, 60);
  if (!name || name === "invalid") return jsonError("회사명을 1~60자로 입력해 주세요.", 400);

  const res = await svc.from("company_info").upsert({ id: 1, name, updated_at: new Date().toISOString() });
  if (res.error) return jsonError("회사 정보 칸이 아직 준비되지 않았습니다.", 409);
  await logAdminChange(svc, actor, "회사명 변경", name);
  return NextResponse.json({ ok: true });
}
