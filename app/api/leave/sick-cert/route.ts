import { randomUUID } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { canReadSickLedger, requireLeaveUser } from "@/lib/leave/access";
import { notifyCeoCertUploaded } from "@/lib/leave/mail";
import { certObjectExists } from "@/lib/leave/cert";
import { kstToday } from "@/lib/leave/ledger-db";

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
  if (!ext) return NextResponse.json({ error: "피디에프 · 제이피지 · 피엔지 파일만 올릴 수 있습니다." }, { status: 400 });
  if (file.size > MAX || file.size === 0) return NextResponse.json({ error: "파일 크기는 10메가바이트 이하여야 합니다." }, { status: 400 });
  const path = `${gate.user.id}/${randomUUID()}.${ext}`;
  const { error } = await gate.admin.storage.from(BUCKET).upload(path, Buffer.from(await file.arrayBuffer()), { contentType: file.type, upsert: false, metadata: { originalName: file.name.slice(0, 255) } });
  if (error) return NextResponse.json({ error: "올리지 못했습니다" }, { status: 500 });
  return NextResponse.json({ ok: true, path });
}

/** 증명서 보기: 신청한 본인과 병가 대장 열람자. 5분짜리 서명 주소를 준다. */
export async function GET(request: NextRequest) {
  const gate = await requireLeaveUser(request, "ledger");
  if ("error" in gate) return gate.error;
  const id = request.nextUrl.searchParams.get("id") ?? "";
  if (!/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({ error: "신청 번호 형식이 올바르지 않습니다." }, { status: 400 });
  const canRead = await canReadSickLedger(gate.admin, gate.user);
  const query = gate.admin.from("leave_requests").select("cert_path").eq("id", id).in("leave_type", ["sick_work", "sick_other"]);
  const { data: r } = await (canRead ? query : query.eq("user_id", gate.user.id)).maybeSingle();
  if (!r?.cert_path) return NextResponse.json({ error: "증명서가 없습니다" }, { status: 404 });
  const { data, error } = await gate.admin.storage.from(BUCKET).createSignedUrl(String(r.cert_path), 300);
  if (error || !data) return NextResponse.json({ error: "열지 못했습니다" }, { status: 500 });
  return NextResponse.json({ ok: true, url: data.signedUrl }, { headers: { "Cache-Control": "private, no-store" } });
}

const PATH_RE = /^[0-9a-f-]{36}\/[0-9a-f-]{36}\.(pdf|jpg|png)$/i;

/**
 * 올린 증명서를 병가가 끝난 뒤 내 병가 신청에 붙인다.
 * 본인만 붙일 수 있고, 대표가 최종 승인한 뒤에는 바꿀 수 없다. 붙이면 대표에게 알림 메일(켜져 있을 때).
 */
export async function PATCH(request: NextRequest) {
  const gate = await requireLeaveUser(request);
  if ("error" in gate) return gate.error;
  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "요청 형식이 올바르지 않습니다." }, { status: 400 });
  }
  const id = String(body.id ?? "");
  const path = String(body.path ?? "");
  if (!/^[0-9a-f-]{36}$/i.test(id) || !PATH_RE.test(path) || !path.startsWith(`${gate.user.id}/`)) return NextResponse.json({ error: "요청 형식이 맞지 않습니다." }, { status: 400 });
  const { data: r } = await gate.admin.from("leave_requests").select("id, user_id, leave_type, start_on, end_on, status, sick_approved_at").eq("id", id).maybeSingle();
  if (!r || r.user_id !== gate.user.id || !String(r.leave_type).startsWith("sick") || r.status !== "confirmed") return NextResponse.json({ error: "내 병가 신청을 찾지 못했습니다." }, { status: 404 });
  if (r.end_on >= kstToday()) return NextResponse.json({ error: "진단서는 병가 종료일 다음 날부터 연결할 수 있습니다." }, { status: 400 });
  if (r.sick_approved_at) return NextResponse.json({ error: "대표가 이미 최종 승인한 병가입니다. 바꿀 일이 있으면 대표에게 말해 주세요." }, { status: 409 });
  if (!(await certObjectExists(gate.admin, path))) return NextResponse.json({ error: "올린 증명서 파일을 찾지 못했습니다. 다시 올려 주세요." }, { status: 400 });
  const uploadedAt = new Date().toISOString();
  const { data, error } = await gate.admin.from("leave_requests").update({ cert_path: path, cert_uploaded_at: uploadedAt })
    .eq("id", id).eq("status", "confirmed").eq("start_on", r.start_on).eq("end_on", r.end_on).is("sick_approved_at", null).select("id").maybeSingle();
  if (error) return NextResponse.json({ error: "저장하지 못했습니다" }, { status: 500 });
  if (!data) return NextResponse.json({ error: "병가 기록이 변경되었습니다. 다시 불러와 주세요." }, { status: 409 });
  await notifyCeoCertUploaded(gate.admin, id, gate.user.email ?? "", String(r.start_on), String(r.end_on));
  return NextResponse.json({ ok: true, uploadedAt });
}
