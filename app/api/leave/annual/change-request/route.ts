import { NextRequest, NextResponse } from "next/server";
import { requireLeaveUser } from "@/lib/leave/access";
import { kstToday } from "@/lib/leave/ledger-db";
import { notifyCeoChangeRequest } from "@/lib/leave/mail";
import { LIST_TYPES } from "@/lib/leave/annual";

export const runtime = "nodejs";

/**
 * 지난 휴가 「대표에게 요청」 (시안 11→12). 지난 날짜는 본인이 못 고치므로 대표에게 수정 요청을 남기고 메일로 알린다.
 * 본인의 지난(시작일이 오늘 전) 확정 휴가만 되고, 처리 전 요청은 한 건에 하나만 둔다.
 */
export async function POST(request: NextRequest) {
  const gate = await requireLeaveUser(request);
  if ("error" in gate) return gate.error;
  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }
  const id = String(body.id ?? "");
  if (!/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({ error: "id 형식" }, { status: 400 });

  const { data: cur } = await gate.admin.from("leave_requests").select("id, user_id, leave_type, start_on, end_on, status").eq("id", id).maybeSingle();
  if (!cur || cur.status !== "confirmed" || cur.user_id !== gate.user.id) return NextResponse.json({ error: "요청할 휴가를 찾지 못했습니다." }, { status: 404 });
  if (!(LIST_TYPES as string[]).includes(String(cur.leave_type))) return NextResponse.json({ error: "이 종류는 여기서 요청할 수 없습니다." }, { status: 400 });
  if (String(cur.start_on) >= kstToday()) return NextResponse.json({ error: "아직 지나지 않은 휴가는 내 내역에서 직접 고칠 수 있습니다." }, { status: 400 });

  const { data: exist } = await gate.admin.from("leave_change_requests").select("id").eq("request_id", id).eq("status", "open").maybeSingle();
  if (exist) return NextResponse.json({ ok: true, already: true });
  const { data: change, error } = await gate.admin.from("leave_change_requests").insert({ request_id: id, user_id: gate.user.id, reason: String(body.reason ?? "").trim().slice(0, 300) || null }).select("id").single();
  if (error?.code === "23505") return NextResponse.json({ ok: true, already: true });
  if (error || !change) return NextResponse.json({ error: "요청을 저장하지 못했습니다" }, { status: 500 });

  const { data: prof } = await gate.admin.from("profiles").select("name").eq("id", gate.user.id).maybeSingle();
  await notifyCeoChangeRequest(gate.admin, String(prof?.name ?? gate.user.email ?? ""), String(change.id), String(cur.leave_type), String(cur.start_on), String(cur.end_on)).catch(() => undefined);
  return NextResponse.json({ ok: true });
}
