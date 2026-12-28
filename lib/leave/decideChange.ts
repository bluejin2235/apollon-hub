import type { SupabaseClient, User } from "@supabase/supabase-js";
import { NextResponse } from "next/server";
import { matchesApproval } from "./mail-action";
import { findLeaveOverlap } from "@/lib/leave/request-overlap";
import { annualRecord, lockedEnd } from "./in-progress-edit";
import { kstToday, loadLedgerHolidays } from "@/lib/leave/ledger-db";
import { isLeaveMailPreview, sendChangeResultMail } from "@/lib/leave/mail";
import { canRequestChange } from "@/lib/leave/edit";
import { changeWeekend } from "@/lib/leave/weekend-edit";
import { changeHalfFor, readChangeTarget, shiftChangeEnd, validateChangeDates, type ChangeResult } from "@/lib/leave/change-request";
import { cancelLeave, editLeave } from "@/lib/leave/request-edit";
import { healthCheckType, isHealthCheck, requestDays } from "@/lib/leave/rules";
import { HALF_OF, isAnnualKind, kindForHalf, validAnnualChange } from "@/lib/leave/ongoing-change";
import { getCalendarSink } from "@/lib/leave/notion-sink";
import { notifyAllStaff } from "@/lib/leave/all-mail";

export async function decideChange(gate: { admin: SupabaseClient; user: User }, b: Record<string, unknown>, version?: string) {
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
  if (!matchesApproval(version, cur, orig)) return NextResponse.json({ error: "수정 내용이 변경되었습니다." }, { status: 409 });
  const target = readChangeTarget(cur);
  if ((target.requestKind === "cancel" && result === "changed") || (target.requestKind === "change" && result === "cancelled")) {
    return NextResponse.json({ error: "직원이 선택한 요청 구분을 확인해 주세요." }, { status: 400 });
  }
  if (!orig && result !== "rejected") return NextResponse.json({ error: "원본 기록을 찾지 못했습니다." }, { status: 404 });
  if (result !== "rejected" && !canRequestChange(orig.status, !!cur.weekend_id) &&
      !(result === "cancelled" && orig.status === "cancelled")) {
    return NextResponse.json({ error: "확정된 휴가나 승인된 휴일 근무의 요청만 승인할 수 있습니다." }, { status: 409 });
  }
  const type = cur.weekend_id ? "weekend" : String(orig?.leave_type ?? "");
  const annualType = isAnnualKind(type);
  const originalHalf = annualType ? HALF_OF[type] : changeHalfFor(type, orig?.menstrual_portion ?? (Number(orig?.days) === 1 ? "full" : "am"));
  const newStartOn = String(b.newStartOn ?? target.newStartOn ?? "");
  const newEndOn = String(b.newEndOn ?? (newStartOn === target.newStartOn ? target.newEndOn : null)
    ?? shiftChangeEnd(target.newStartOn ?? orig?.start_on, target.newEndOn ?? orig?.end_on, newStartOn));
  const newHalf = b.newHalf ?? target.newHalf ?? originalHalf;
  const locked = !cur.weekend_id && orig && lockedEnd(annualRecord(orig), kstToday(), cur.created_at);
  // 첫날의 반차 시간은 고정하고 이후 근무일은 종일로 계산한다.
  const dateType = locked && type.startsWith("half_") ? "annual" : type;
  // 연차 · 반차는 대표 승인으로 종류(종일 · 오전 · 오후)와 날짜(이미 쓴 날 포함)를 바꿀 수 있다 (12-24 시안)
  if (result === "changed" && (annualType ? !validAnnualChange(newStartOn, newEndOn, newHalf) : (locked && newHalf !== originalHalf ||
      !validateChangeDates(dateType, newStartOn, newEndOn, dateType === type ? newHalf : null, orig?.start_on < orig?.end_on)))) {
    return NextResponse.json({ error: "바꿀 날짜와 사용 시간을 확인해 주세요." }, { status: 400 });
  }
  // 건강검진 반차는 오전 · 오후가 종류 값이라, 고른 시간에 맞는 종류로 바꾼다
  const halfType = annualType ? kindForHalf(newHalf, type) : isHealthCheck(type) ? healthCheckType(newHalf) ?? type : type;
  let appliedEndOn = newEndOn;

  // 열려 있는 요청을 한 처리자만 변경한다. 중단된 처리는 일정 시간 뒤 다시 시도할 수 있다.
  const claimedAt = new Date().toISOString();
  const staleBefore = new Date(Date.now() - 5 * 60_000).toISOString();
  const { data: claimed, error: claimError } = await gate.admin.from("leave_change_requests")
    .update({ handled_at: claimedAt }).eq("id", id).eq("status", "open")
    .or("handled_at.is.null,handled_at.lt." + staleBefore).select("id").maybeSingle();
  if (claimError) return NextResponse.json({ error: "수정 요청을 처리할 수 없습니다." }, { status: 500 });
  if (!claimed) return NextResponse.json({ error: "이미 처리 중이거나 처리된 요청입니다." }, { status: 409 });
  let completed = false;
  try {
    const birthday = !cur.weekend_id && orig?.leave_type === "birthday_half";
    if (birthday && result !== "rejected") {
      const cancel = result === "cancelled";
      const alreadyApplied = cancel ? orig.status === "cancelled" : orig.start_on === newStartOn;
      if (!alreadyApplied) {
        if (!cancel) {
          if (newStartOn.slice(0, 4) !== orig.start_on.slice(0, 4)) {
            return NextResponse.json({ error: "원래 사용일과 같은 해의 날짜를 선택해 주세요." }, { status: 400 });
          }
          const { data: holidays, error } = await loadLedgerHolidays(gate.admin);
          if (error) return NextResponse.json({ error: "휴일을 확인하지 못했습니다." }, { status: 500 });
          const holidayDates = new Set(holidays.map((row) => row.holiday_on));
          if (requestDays("birthday_half", newStartOn, newStartOn, holidayDates) === null) {
            return NextResponse.json({ error: "생일 반차는 근무일로만 바꿀 수 있습니다." }, { status: 400 });
          }
          const overlap = await findLeaveOverlap(gate.admin, cur.user_id, newStartOn, newStartOn, orig.id, holidayDates);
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
      const day = cancel ? String(orig.start_on) : newStartOn;
      await notifyAllStaff(gate.admin, { source: "req", id: String(orig.id), userId: String(cur.user_id), type: "birthday_half", startOn: day, endOn: day, days: 0.5, action: cancel ? "취소" : "수정", stamp: id });
    } else if (cur.weekend_id && result !== "rejected") {
      const cancel = result === "cancelled";
      const alreadyApplied = cancel ? orig.status === "cancelled" : orig.work_on === newStartOn;
      if (!alreadyApplied) {
        const saved = await changeWeekend(gate.admin, gate.user.id, true, cur.weekend_id, { startOn: newStartOn }, cancel, id);
        if (!saved.ok) return saved;
      }
    } else if (result === "cancelled" && orig.status !== "cancelled") {
      const saved = await cancelLeave(gate.admin, gate.user, true, cur.request_id, id);
      if (!saved.ok) return saved;
    } else if (result === "changed") {
      const alreadyApplied = orig.start_on === newStartOn && orig.end_on === newEndOn &&
        orig.leave_type === halfType && (type !== "menstrual" || newHalf === originalHalf);
      if (!alreadyApplied) {
        const saved = await editLeave(gate.admin, gate.user, true, cur.request_id, {
          leaveType: halfType, startOn: newStartOn, endOn: newEndOn,
          ...(type === "menstrual" ? { portion: newHalf } : {}),
          ...(type === "congrats" && (target.newEndOn || b.newEndOn != null) ? { requestedEndOn: newEndOn } : {})
        }, id);
        if (!saved.ok) return saved;
        appliedEndOn = (await saved.json()).endOn;
      }
    }
    const { data: done, error } = await gate.admin.from("leave_change_requests").update({ status: "done", result, result_note: note, handled_at: new Date().toISOString() }).eq("id", id).eq("status", "open").eq("handled_at", claimedAt).select("id");
    if (error) return NextResponse.json({ error: "저장하지 못했습니다" }, { status: 500 });
    if (!done || done.length === 0) return NextResponse.json({ error: "다른 처리자가 요청을 먼저 처리했습니다. 메시지함을 다시 확인해 주세요." }, { status: 409 });
    completed = true;
    const mailSent = await sendChangeResultMail(gate.admin, String(cur.user_id), String(cur.weekend_id ?? cur.request_id), String(orig?.work_on ?? orig?.start_on ?? ""), result as ChangeResult, newStartOn || null, appliedEndOn || null, note, type, { orig, target, newHalf, requestedAt: cur.created_at }).catch(() => false);
    return NextResponse.json({ ok: true, mailPreview: isLeaveMailPreview(), mailSent });
  } finally {
    if (!completed) await gate.admin.from("leave_change_requests").update({ handled_at: null })
      .eq("id", id).eq("status", "open").eq("handled_at", claimedAt);
  }
}
