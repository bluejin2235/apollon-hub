import { NextRequest, NextResponse } from "next/server";
import { requireLeaveCeo } from "@/lib/leave/access";
import { getCalendarSink } from "@/lib/leave/notion-sink";
import { isLeaveMailPreview, sendBirthdayDecisionMail } from "@/lib/leave/mail";
import { LEAVE_TYPE_LABEL } from "@/lib/leave/rules";

export const runtime = "nodejs";

/** 생일 반차 예외 신청을 대표가 승인·반려한다 (순서도 3-1). 승인하면 확정 + 노션 등록, 둘 다 본인에게 메일. */
export async function POST(request: NextRequest) {
  const gate = await requireLeaveCeo(request);
  if ("error" in gate) return gate.error;
  let body: { id?: string; action?: string; note?: string };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }
  const id = String(body.id ?? "");
  const approve = body.action === "approve";
  if (!id || (!approve && body.action !== "reject")) return NextResponse.json({ error: "요청이 올바르지 않습니다." }, { status: 400 });
  const note = typeof body.note === "string" ? body.note.trim().slice(0, 300) || null : null;
  if (!approve && !note) return NextResponse.json({ error: "반려 사유를 적어 주세요." }, { status: 400 });

  const { data: cur } = await gate.admin.from("leave_requests").select("id, user_id, leave_type, start_on, end_on, status").eq("id", id).maybeSingle();
  if (!cur || cur.leave_type !== "birthday_half" || cur.status !== "requested") return NextResponse.json({ error: "처리할 승인 요청이 없습니다." }, { status: 404 });

  const { error } = await gate.admin
    .from("leave_requests")
    .update({ status: approve ? "confirmed" : "rejected", decided_by: gate.user.id, decided_at: new Date().toISOString(), decision_note: approve ? null : note })
    .eq("id", id)
    .eq("status", "requested");
  if (error?.code === "23505") return NextResponse.json({ error: "같은 날짜에 이미 확정된 연차가 있습니다." }, { status: 409 });
  if (error) return NextResponse.json({ error: "저장하지 못했습니다" }, { status: 500 });

  const sink = getCalendarSink();
  let notion: "created" | "failed" | "skipped" = "skipped";
  if (approve && sink.mode === "notion") {
    try {
      const [{ data: staff }, { data: prof }] = await Promise.all([
        gate.admin.from("leave_staff").select("notion_user_id").eq("user_id", cur.user_id).maybeSingle(),
        gate.admin.from("profiles").select("name").eq("id", cur.user_id).maybeSingle()
      ]);
      const r = await sink.create({
        title: `${String(prof?.name ?? "")} ${LEAVE_TYPE_LABEL.birthday_half}`,
        start: String(cur.start_on),
        end: String(cur.end_on),
        leaveType: "birthday_half",
        attendeeNotionUserId: (staff?.notion_user_id as string | null) ?? null
      });
      await gate.admin.from("leave_requests").update({ notion_page_id: r.pageId }).eq("id", id);
      notion = "created";
    } catch {
      notion = "failed";
    }
  }
  const mailSent = await sendBirthdayDecisionMail(gate.admin, String(cur.user_id), id, String(cur.start_on), approve, note, notion).catch(() => false);
  return NextResponse.json({ ok: true, status: approve ? "confirmed" : "rejected", notion, mailPreview: isLeaveMailPreview(), mailSent });
}
