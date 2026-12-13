import { NextRequest, NextResponse } from "next/server";
import { requireLeaveCeo } from "@/lib/leave/access";
import { sendChangeResultMail } from "@/lib/leave/mail";

export const runtime = "nodejs";

/**
 * 지난 휴가 수정 요청을 닫는다 (대표). 실제 날짜 변경·취소는 PATCH·DELETE /api/leave/requests 가 하고,
 * 여기서는 요청을 처리 끝으로 표시하고 본인에게 결과 메일을 보낸다.
 * body: { id, result: "changed" | "cancelled" | "rejected", note?, newStartOn? }
 */
export async function POST(request: NextRequest) {
  const gate = await requireLeaveCeo(request);
  if ("error" in gate) return gate.error;
  let b: Record<string, unknown>;
  try {
    b = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }
  const id = String(b.id ?? "");
  const result = String(b.result ?? "");
  if (!/^[0-9a-f-]{36}$/i.test(id) || !["changed", "cancelled", "rejected"].includes(result)) return NextResponse.json({ error: "요청이 올바르지 않습니다." }, { status: 400 });
  const note = String(b.note ?? "").trim().slice(0, 300) || null;
  const { data: cur } = await gate.admin.from("leave_change_requests").select("*").eq("id", id).eq("status", "open").maybeSingle();
  if (!cur) return NextResponse.json({ error: "처리할 요청이 없습니다." }, { status: 404 });
  const { data: orig } = cur.weekend_id
    ? await gate.admin.from("leave_weekend_work").select("*").eq("id", cur.weekend_id).maybeSingle()
    : await gate.admin.from("leave_requests").select("*").eq("id", cur.request_id).maybeSingle();
  if (result === "cancelled" && orig?.status !== "cancelled") {
    return NextResponse.json({ error: "원본 기록의 취소를 먼저 처리해 주세요." }, { status: 409 });
  }
  if (result === "changed" && (!b.newStartOn || (orig?.work_on ?? orig?.start_on) !== b.newStartOn)) {
    return NextResponse.json({ error: "원본 기록의 날짜 변경을 먼저 처리해 주세요." }, { status: 409 });
  }
  const { data: done, error } = await gate.admin.from("leave_change_requests").update({ status: "done", result, result_note: note, handled_at: new Date().toISOString() }).eq("id", id).eq("status", "open").select("id");
  if (error) return NextResponse.json({ error: "저장하지 못했습니다" }, { status: 500 });
  if (!done || done.length === 0) return NextResponse.json({ ok: true, already: true }); // 이미 처리됨: 결과 메일을 다시 보내지 않는다
  await sendChangeResultMail(gate.admin, String(cur.user_id), String(cur.weekend_id ?? cur.request_id), String(orig?.work_on ?? orig?.start_on ?? ""), result as "changed" | "cancelled" | "rejected", String(b.newStartOn ?? "") || null, note).catch(() => undefined);
  return NextResponse.json({ ok: true });
}
