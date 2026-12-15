import { NextRequest, NextResponse } from "next/server";
import { jsonError, logAdminChange, requireActor } from "@/lib/org/server";

export const dynamic = "force-dynamic";

const MAX_BYTES = 3 * 1024 * 1024;
const TYPES: Record<string, string> = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp" };

/**
 * 얼굴 사진(또는 회사 로고) 올리기. multipart: file, [userId], [kind=company]
 * - 본인 사진은 누구나. 다른 사람 사진·회사 로고는 슈퍼관리자만.
 */
export async function POST(request: NextRequest) {
  const auth = await requireActor(request);
  if (auth instanceof NextResponse) return auth;
  const { actor, svc } = auth;

  const form = await request.formData().catch(() => null);
  const file = form?.get("file");
  if (!(file instanceof File)) return jsonError("사진 파일이 없습니다.", 400);
  const ext = TYPES[file.type];
  if (!ext) return jsonError("PNG · JPG · WEBP 사진만 올릴 수 있습니다.", 400);
  if (file.size > MAX_BYTES) return jsonError("사진은 3MB 이하만 올릴 수 있습니다.", 400);

  const kind = String(form?.get("kind") ?? "member");
  const targetId = String(form?.get("userId") ?? actor.id);
  const isSuper = actor.role === "슈퍼관리자";

  if (kind === "company" && !isSuper) return jsonError("회사 로고는 슈퍼관리자만 바꿀 수 있습니다.", 403);
  if (kind !== "company" && targetId !== actor.id && !isSuper) {
    return jsonError("다른 사람의 사진은 슈퍼관리자만 바꿀 수 있습니다.", 403);
  }

  const path = kind === "company" ? `company/logo-${Date.now()}.${ext}` : `members/${targetId}-${Date.now()}.${ext}`;
  const bytes = Buffer.from(await file.arrayBuffer());
  const upload = await svc.storage.from("profile-photos").upload(path, bytes, { contentType: file.type, upsert: false });
  if (upload.error) return jsonError("사진 저장 공간이 아직 준비되지 않았거나 올리기에 실패했습니다.", 500);

  const publicUrl = svc.storage.from("profile-photos").getPublicUrl(path).data.publicUrl;

  if (kind === "company") {
    const res = await svc.from("company_info").upsert({ id: 1, logo_url: publicUrl, updated_at: new Date().toISOString() });
    if (res.error) return jsonError("회사 정보 칸이 아직 준비되지 않았습니다.", 500);
    await logAdminChange(svc, actor, "회사 로고 변경", "회사 정보");
  } else {
    const res = await svc.from("profiles").update({ photo_url: publicUrl }).eq("id", targetId);
    if (res.error) return jsonError("사진 칸이 아직 준비되지 않았습니다.", 500);
    if (targetId !== actor.id) await logAdminChange(svc, actor, "구성원 사진 변경", targetId);
  }
  return NextResponse.json({ ok: true, url: publicUrl });
}
