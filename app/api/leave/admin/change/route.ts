import { NextRequest, NextResponse } from "next/server";
import { requireLeaveCeo } from "@/lib/leave/access";
import { isLeaveMailPreview, sendChangeResultMail } from "@/lib/leave/mail";
import { activeLeaveStatus, activeWeekendStatus, validLeaveDate } from "@/lib/leave/edit";
import { changeWeekend } from "@/lib/leave/weekend-edit";
import { requestDays } from "@/lib/leave/rules";
import { getCalendarSink } from "@/lib/leave/notion-sink";

export const runtime = "nodejs";

/**
 * 대표가 휴일 근무 수정 요청을 처리하거나 이미 반영된 휴가 수정 요청을 닫는다.
 * body: { id, result: "changed" | "cancelled" | "rejected", note?, newStartOn? }
 */
export async function POST(request: NextRequest) {
  const gate = await requireLeaveCeo(request);
  if ("error" in gate) return gate.error;
  let b: Record<string, unknown>;
  try {
    b = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "요청 본문이 올바르지 않습니다." }, { status: 400 });
  }
  const id = String(b.id ?? "");
  const result = String(b.result ?? "");
  if (!/^[0-9a-f-]{36}$/i.test(id) || !["changed", "cancelled", "rejected"].includes(result)) return NextResponse.json({ error: "요청이 올바르지 않습니다." }, { status: 400 });
  const note = typeof b.note === "string" ? b.note.trim().slice(0, 300) || null : null;
  if (result === "rejected" && !note) return NextResponse.json({ error: "반려 사유를 적어 주세요." }, { status: 400 });
  const { data: cur, error: readError } = await gate.admin.from("leave_change_requests").select("*").eq("id", id).maybeSingle();
  if (readError) return NextResponse.json({ error: "수정 요청을 확인하지 못했습니다." }, { status: 500 });
  if (!cur) return NextResponse.json({ error: "처리할 요청이 없습니다." }, { status: 404 });
  if (cur.status !== "open") {
    return cur.result === result ? NextResponse.json({ ok: true, already: true })
      : NextResponse.json({ error: "이미 다른 결과로 처리된 요청입니다." }, { status: 409 });
  }
  const { data: orig, error: originalError } = cur.weekend_id
    ? await gate.admin.from("leave_weekend_work").select("*").eq("id", cur.weekend_id).eq("user_id", cur.user_id).maybeSingle()
    : await gate.admin.from("leave_requests").select("*").eq("id", cur.request_id).eq("user_id", cur.user_id).maybeSingle();
  if (originalError) return NextResponse.json({ error: "원본 기록을 확인하지 못했습니다." }, { status: 500 });
  const newStartOn = String(b.newStartOn ?? "");
  const birthday = !cur.weekend_id && orig?.leave_type === "birthday_half";
  if (birthday && result !== "rejected") {
    const cancel = result === "cancelled";
    const alreadyApplied = cancel ? orig.status === "cancelled" : orig.start_on === newStartOn && activeLeaveStatus(orig.status);
    if (!alreadyApplied) {
      if (!activeLeaveStatus(orig.status)) return NextResponse.json({ error: "수정할 생일 반차를 찾지 못했습니다." }, { status: 404 });
      if (!cancel) {
        if (!validLeaveDate(newStartOn) || newStartOn.slice(0, 4) !== orig.start_on.slice(0, 4)) {
          return NextResponse.json({ error: "원래 사용일과 같은 해의 날짜를 선택해 주세요." }, { status: 400 });
        }
        const { data: holidays, error } = await gate.admin.from("leave_holidays").select("holiday_on");
        if (error) return NextResponse.json({ error: "휴일을 확인하지 못했습니다." }, { status: 500 });
        if (requestDays("birthday_half", newStartOn, newStartOn, new Set(holidays.map((row) => row.holiday_on))) === null) {
          return NextResponse.json({ error: "생일 반차는 근무일로만 바꿀 수 있습니다." }, { status: 400 });
        }
        const overlap = await gate.admin.from("leave_requests").select("id").eq("user_id", cur.user_id)
          .in("status", ["confirmed", "requested"]).neq("id", orig.id).lte("start_on", newStartOn).gte("end_on", newStartOn).limit(1);
        if (overlap.error) return NextResponse.json({ error: "겹치는 일정을 확인하지 못했습니다." }, { status: 500 });
        if (overlap.data.length) return NextResponse.json({ error: "같은 날짜에 이미 신청한 휴가가 있습니다." }, { status: 409 });
      }
      const { data: saved, error } = await gate.admin.from("leave_requests")
        .update(cancel ? { status: "cancelled" } : { start_on: newStartOn, end_on: newStartOn, days: 0.5, annual_days: 0 })
        .eq("id", orig.id).eq("status", orig.status).eq("start_on", orig.start_on).select("id").maybeSingle();
      if (error?.code === "23505") return NextResponse.json({ error: "같은 날짜에 이미 신청한 휴가가 있습니다." }, { status: 409 });
      if (error) return NextResponse.json({ error: "생일 반차를 변경하지 못했습니다." }, { status: 500 });
      if (!saved) return NextResponse.json({ error: "기록이 이미 변경되었습니다. 메시지함을 다시 확인해 주세요." }, { status: 409 });
    }
    if (orig.notion_page_id) {
      const sink = getCalendarSink();
      if (cancel) await sink.cancel(orig.notion_page_id).catch(() => undefined);
      else {
        const { data: profile } = await gate.admin.from("profiles").select("name").eq("id", cur.user_id).maybeSingle();
        await sink.update(orig.notion_page_id, { title: (profile?.name ?? "") + " 생일 반차", start: newStartOn, end: newStartOn, leaveType: "birthday_half" }).catch(() => undefined);
      }
    }
  } else if (cur.weekend_id && result !== "rejected") {
    if (!orig) return NextResponse.json({ error: "원본 근무 기록을 찾지 못했습니다." }, { status: 404 });
    const cancel = result === "cancelled";
    if (!cancel && !validLeaveDate(newStartOn)) return NextResponse.json({ error: "근무일을 올바르게 입력해 주세요." }, { status: 400 });
    const alreadyApplied = cancel ? orig.status === "cancelled" : orig.work_on === newStartOn && activeWeekendStatus(orig.status);
    if (!alreadyApplied) {
      const saved = await changeWeekend(gate.admin, gate.user.id, true, cur.weekend_id, { startOn: newStartOn }, cancel, id);
      if (!saved.ok) return saved;
    }
  } else if (result === "cancelled" && orig?.status !== "cancelled") {
    return NextResponse.json({ error: "원본 기록의 취소를 먼저 처리해 주세요." }, { status: 409 });
  }
  if (!cur.weekend_id && !birthday && result === "changed" && (!newStartOn || orig?.start_on !== newStartOn)) {
    return NextResponse.json({ error: "원본 기록의 날짜 변경을 먼저 처리해 주세요." }, { status: 409 });
  }
  const { data: done, error } = await gate.admin.from("leave_change_requests").update({ status: "done", result, result_note: note, handled_at: new Date().toISOString() }).eq("id", id).eq("status", "open").select("id");
  if (error) return NextResponse.json({ error: "저장하지 못했습니다" }, { status: 500 });
  if (!done || done.length === 0) return NextResponse.json({ error: "다른 처리자가 요청을 먼저 처리했습니다. 메시지함을 다시 확인해 주세요." }, { status: 409 });
  const mailSent = await sendChangeResultMail(gate.admin, String(cur.user_id), String(cur.weekend_id ?? cur.request_id), String(orig?.work_on ?? orig?.start_on ?? ""), result as "changed" | "cancelled" | "rejected", newStartOn || null, note).catch(() => false);
  return NextResponse.json({ ok: true, mailPreview: isLeaveMailPreview(), mailSent });
}
