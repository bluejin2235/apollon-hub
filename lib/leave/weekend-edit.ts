import type { SupabaseClient } from "@supabase/supabase-js";
import { NextResponse } from "next/server";
import { activeWeekendStatus, canRequestChange, changeRequestUnavailable, validLeaveDate } from "./edit";
import { weekendCarryWarning } from "./carry";
import { isMissingLeaveColumn, kstToday, loadLedgerHolidays } from "./ledger-db";
import { getCalendarSink } from "./notion-sink";
import { holdWeekendRegistration, notifyAllStaff, weekendNotice } from "@/lib/leave/all-mail";
import { isWeekend } from "./rules";
import { addedDebt, ledgerDebt, negativeCheckFailed, negativeConfirmResponse } from "@/lib/leave/negative-guard";

export async function changeWeekend(admin: SupabaseClient, actor: string, ceo: boolean, id: string, body: Record<string, unknown>, cancel: boolean, changeRequestId?: string) {
  const { data: row, error } = await admin.from("leave_weekend_work").select("*").eq("id", id).maybeSingle();
  if (error) return NextResponse.json({ error: "근무 기록을 확인하지 못했습니다." }, { status: 500 });
  if (!row || !activeWeekendStatus(row.status)) return NextResponse.json({ error: "처리할 근무 기록을 찾지 못했습니다." }, { status: 404 });
  const today = kstToday();
  if (!ceo && (row.user_id !== actor || row.work_on < today)) return NextResponse.json({ error: "본인의 오늘 이후 근무만 직접 수정하거나 취소할 수 있습니다." }, { status: 403 });
  if (row.work_on < today || changeRequestId) {
    if (!canRequestChange(row.status, true)) return NextResponse.json({ error: "승인된 휴일 근무의 요청만 처리할 수 있습니다." }, { status: 409 });
    const query = admin.from("leave_change_requests").select("id").eq("weekend_id", id).eq("user_id", row.user_id).eq("status", "open");
    if (changeRequestId) query.eq("id", changeRequestId);
    const pending = await query.maybeSingle();
    if (pending.error && !changeRequestUnavailable(pending.error) && !isMissingLeaveColumn(pending.error, "weekend_id")) {
      return NextResponse.json({ error: "수정 요청을 확인하지 못했습니다." }, { status: 500 });
    }
    if (!pending.data) return NextResponse.json({ error: "지난 근무는 메시지함의 수정 요청을 통해 처리해 주세요." }, { status: 403 });
  }
  const workOn = cancel ? row.work_on : String(body.workOn ?? body.startOn ?? row.work_on);
  const dateChanged = workOn !== row.work_on;
  const reason = cancel ? row.reason : String(body.workReason ?? (body.workOn ? body.reason : undefined) ?? row.reason ?? "").trim().slice(0, 300);
  if (!cancel) {
    if (!validLeaveDate(workOn)) return NextResponse.json({ error: "근무일을 올바르게 입력해 주세요." }, { status: 400 });
    if (!ceo && workOn < today) return NextResponse.json({ error: "변경할 근무일은 오늘 이후여야 합니다." }, { status: 403 });
    if (!reason) return NextResponse.json({ error: "근무 사유를 적어 주세요." }, { status: 400 });
    const year = Number(workOn.slice(0, 4));
    const [holiday, duplicate] = await Promise.all([
      loadLedgerHolidays(admin, year, year),
      admin.from("leave_weekend_work").select("id").eq("user_id", row.user_id).eq("work_on", workOn)
        .neq("id", id).in("status", ["requested", "approved", "reported", "done"]).limit(1)
    ]);
    if (holiday.error || duplicate.error) return NextResponse.json({ error: "근무일을 확인하지 못했습니다." }, { status: 500 });
    if (!isWeekend(workOn) && !holiday.data.some((row) => row.holiday_on === workOn)) return NextResponse.json({ error: "공휴일, 전사 휴무일 또는 토·일에만 근무를 신청할 수 있습니다." }, { status: 400 });
    if (duplicate.data.length) return NextResponse.json({ error: "같은 날 이미 신청했습니다." }, { status: 409 });
  }
  const changes = cancel ? { status: "cancelled" } : {
    work_on: workOn, reason,
    ...(dateChanged ? {
      status: "requested", sv_approved_by: null, sv_approved_at: null,
      leader_approved_by: null, leader_approved_at: null, reject_note: null,
      hours: null, work_note: null, refresh_days: null, expires_on: null, notion_page_id: null,
      ...Object.fromEntries(["valid_from", "report_first_approved_at", "report_reject_note", "recognized_hours", "work_place"]
        .filter((column) => Object.hasOwn(row, column)).map((column) => [column, null]))
    } : {})
  };
  // 완료된 휴일근무를 취소하거나 날짜를 바꾸면 리프레시가 사라진다. 이미 쓴 리프레시가 마이너스가 되면
  // 대표 「마이너스 승인」 없이는 남기지 않는다 (빈틈 점검 12-23)
  const guardDebt = row.status === "done" && (cancel || dateChanged);
  const debtBefore = guardDebt ? await ledgerDebt(admin, String(row.user_id), today, row.expires_on ?? row.work_on) : 0;
  const saved = await admin.from("leave_weekend_work").update(changes).eq("id", id)
    .eq("status", row.status).eq("work_on", row.work_on).select("id").maybeSingle();
  if (saved.error?.code === "23505") return NextResponse.json({ error: "같은 날 이미 신청했습니다." }, { status: 409 });
  if (saved.error) return NextResponse.json({ error: "저장하지 못했습니다." }, { status: 500 });
  if (!saved.data) return NextResponse.json({ error: "근무 기록이 이미 변경되었습니다. 다시 불러와 주세요." }, { status: 409 });
  const earliest = workOn < row.work_on ? workOn : row.work_on;
  const warning = row.status === "done" ? await weekendCarryWarning(admin, row.user_id, earliest, today) : undefined;
  if (guardDebt) {
    const added = addedDebt(debtBefore, await ledgerDebt(admin, String(row.user_id), today, row.expires_on ?? row.work_on));
    if (added === null || (added > 0 && !(ceo && body.confirmNegative === true))) {
      const back = Object.fromEntries(Object.keys(changes).map((key) => [key, (row as Record<string, unknown>)[key] ?? null]));
      await admin.from("leave_weekend_work").update(back).eq("id", id).eq("work_on", workOn);
      await weekendCarryWarning(admin, row.user_id, earliest, today);
      if (added === null) return negativeCheckFailed();
      if (!ceo) return NextResponse.json({ error: `이 변경으로 이미 쓴 리프레시가 연차 ${added.toFixed(2)}일 마이너스가 됩니다. 마이너스는 대표 승인이 필요합니다.`, code: "negative_after_refresh", negativeDays: added }, { status: 409 });
      return negativeConfirmResponse(added);
    }
  }
  if (row.notion_page_id) {
    if (cancel || dateChanged) await getCalendarSink().cancel(row.notion_page_id).catch(() => undefined);
    else {
      const profile = await admin.from("profiles").select("name").eq("id", row.user_id).maybeSingle();
      await getCalendarSink().update(row.notion_page_id, { title: `${profile.data?.name ?? ""} 휴일 근무`, start: workOn, leaveType: "weekend_work" }).catch(() => undefined);
    }
  }
  // 사전 승인으로 전사에 알린 휴일 근무가 취소되거나 근무일이 바뀌면 한 번 더 알린다.
  // 근무일 변경 뒤 다시 사전 승인될 때는 이미 변경 메일이 나갔으므로 등록 메일을 다시 보내지 않는다.
  if (["approved", "reported", "done"].includes(String(row.status)) && (cancel || dateChanged)) {
    const userId = String(row.user_id);
    const stamp = String(row.leader_approved_at ?? row.work_on);
    if (cancel) await notifyAllStaff(admin, { ...weekendNotice(id, userId, String(row.work_on), "취소"), stamp });
    else {
      await holdWeekendRegistration(admin, id, userId, workOn); // 재승인이 먼저 와도 등록이 중복되지 않게 먼저 잡는다
      await notifyAllStaff(admin, { ...weekendNotice(id, userId, workOn, "수정"), stamp });
    }
  }
  return NextResponse.json({ ok: true, warning, status: cancel ? "cancelled" : dateChanged ? "requested" : row.status });
}
