import { randomUUID } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { isLeaveCeo, requireLeaveUser } from "@/lib/leave/access";

export const runtime = "nodejs";
const BUCKET = "leave-sick-cert";
const MAX = 10 * 1024 * 1024;
const TYPES: Record<string, string> = { "application/pdf": "pdf", "image/jpeg": "jpg", "image/png": "png" };

/** 병가 증명서 올리기 (비공개 저장소, 본인 폴더). 올린 경로를 병가 신청에 붙인다. */
export async function POST(request: NextRequest) {
  const gate = await requireLeaveUser(request);
  if ("error" in gate) return gate.error;
  const form = await request.formData().catch(() => null);
  const file = form?.get("file");
  if (!(file instanceof File)) return NextResponse.json({ error: "파일을 골라 주세요." }, { status: 400 });
  const ext = TYPES[file.type];
  if (!ext) return NextResponse.json({ error: "PDF · JPG · PNG 파일만 올릴 수 있습니다." }, { status: 400 });
  if (file.size > MAX || file.size === 0) return NextResponse.json({ error: "파일 크기는 10MB 이하여야 합니다." }, { status: 400 });
  const path = `${gate.user.id}/${randomUUID()}.${ext}`;
  const { error } = await gate.admin.storage.from(BUCKET).upload(path, Buffer.from(await file.arrayBuffer()), { contentType: file.type, upsert: false });
  if (error) return NextResponse.json({ error: "올리지 못했습니다" }, { status: 500 });
  return NextResponse.json({ ok: true, path });
}

/** 증명서 보기: 신청한 본인과 대표만. 5분짜리 서명 주소를 준다. */
export async function GET(request: NextRequest) {
  const gate = await requireLeaveUser(request);
  if ("error" in gate) return gate.error;
  const id = request.nextUrl.searchParams.get("id") ?? "";
  if (!/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({ error: "id 형식" }, { status: 400 });
  const { data: r } = await gate.admin.from("leave_requests").select("user_id, registered_by, cert_path").eq("id", id).maybeSingle();
  if (!r || !r.cert_path) return NextResponse.json({ error: "증명서가 없습니다" }, { status: 404 });
  const owner = r.user_id === gate.user.id;
  if (!owner && !(await isLeaveCeo(gate.admin, gate.user))) return NextResponse.json({ error: "본인과 대표만 볼 수 있습니다" }, { status: 403 });
  const { data, error } = await gate.admin.storage.from(BUCKET).createSignedUrl(String(r.cert_path), 300);
  if (error || !data) return NextResponse.json({ error: "열지 못했습니다" }, { status: 500 });
  return NextResponse.json({ ok: true, url: data.signedUrl });
}
