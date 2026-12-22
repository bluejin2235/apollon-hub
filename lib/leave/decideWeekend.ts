import type { SupabaseClient, User } from "@supabase/supabase-js";
import { NextResponse } from "next/server";
import { matchesApproval } from "./mail-action";
import { changeWeekend } from "@/lib/leave/weekend-edit";
import { getCalendarSink } from "@/lib/leave/notion-sink";
import { notifyAllStaff, weekendNotice } from "@/lib/leave/all-mail";
import { isMissingLeaveColumn, kstToday } from "@/lib/leave/ledger-db";
import { refreshDaysForHours, refreshExpiresOn } from "@/lib/leave/calc";
import { completeWeekend } from "@/lib/leave/rules";
import { canReviewWeekend, loadWeekendApprovals } from "@/lib/leave/weekend-approver";
import { isLeaveMailPreview, notifyWeekendReportReview, claimMail, sendWeekendDecisionMail, sendWeekendReportResultMail } from "@/lib/leave/mail";

import { isLeaveCeo } from "@/lib/leave/access";

export function weekendActions(body: Record<string, unknown>) {
  const action = String(body.action ?? "");
  const pre = ["approve", "approve_sv", "approve_leader", "reject"].includes(action);
  const first = action === "approve_first_report" || action === "reject_first_report";
  const final = action === "approve_report" || action === "reject_report";
  const review = pre || first || final;
  return { action, pre, first, final, review };
}

export async function decideWeekend(gate: { admin: SupabaseClient; user: User }, id: string, body: Record<string, unknown>, version?: string) {
  const { action, pre, first, final, review } = weekendActions(body);
  const admin = gate.admin;
  const { data: w, error: readError } = await admin.from("leave_weekend_work").select("*").eq("id", id).maybeSingle();
  if (readError) return NextResponse.json({ error: "근무 기록을 확인하지 못했습니다." }, { status: 500 });
  if (!w) return NextResponse.json({ error: "없는 신청" }, { status: 404 });
  if (!matchesApproval(version, w)) return NextResponse.json({ error: "변경된 근무 기록입니다." }, { status: 409 });
  const me = gate.user.id;
  const now = new Date().toISOString();
  const note = typeof body.note === "string" ? body.note.trim().slice(0, 300) || null : null;
  const mailRow = { ...w, id, user_id: String(w.user_id), work_on: String(w.work_on), project: (w.project as string | null) ?? null, sv_id: (w.sv_id as string | null) ?? null };
  const isCeo = await isLeaveCeo(admin, gate.user);
  const approval = review ? (await loadWeekendApprovals(admin, [w], isCeo ? me : undefined)).get(String(w.id)) : undefined;
  if (review && (!approval || !canReviewWeekend(approval, me, isCeo) ||
      (pre ? approval.stage !== "pre" : first ? approval.stage !== "first" : approval.stage !== "final"))) {
    return NextResponse.json({ error: "이 단계의 승인·반려 권한이 없습니다." }, { status: 403 });
  }
  if (action.startsWith("reject") && !note) return NextResponse.json({ error: "반려 사유를 적어 주세요." }, { status: 400 });

  if (pre) {
    const approved = action !== "reject";
    const status = approved ? "approved" : "rejected";
    const update = approved
      ? { status, sv_approved_by: me, sv_approved_at: now, leader_approved_by: me, leader_approved_at: now }
      : { status, reject_note: note };
    const pendingRequest = admin.from("leave_weekend_work").update(update)
      .eq("id", id).eq("status", "requested").eq("work_on", w.work_on);
    if (w.reason == null) pendingRequest.is("reason", null);
    else pendingRequest.eq("reason", w.reason);
    const { data: decided, error } = await pendingRequest.select("id").maybeSingle();
    if (error) return NextResponse.json({ error: "저장하지 못했습니다." }, { status: 500 });
    if (!decided) return NextResponse.json({ error: "이미 처리된 신청입니다." }, { status: 409 });
    const mailSent = await claimMail(admin, `wk:${id}:${approved ? "approve" : "reject"}`) &&
      await sendWeekendDecisionMail(admin, mailRow, approved, approved ? null : note, me).catch(() => false);
    // 전사 알림은 사전 승인 때 한 번(신청·반려·근무 후 최종 승인 때는 보내지 않음)
    if (approved) await notifyAllStaff(admin, weekendNotice(id, String(w.user_id), String(w.work_on), "등록"));
    return NextResponse.json({ ok: true, status, mailPreview: isLeaveMailPreview(), mailSent });
  }

  if (first || final) {
    const pendingReport = (update: Record<string, unknown>) => {
      const query = admin.from("leave_weekend_work").update(update).eq("id", id).eq("status", "reported")
        .eq("work_on", w.work_on);
      if (w.hours == null) query.is("hours", null);
      else query.eq("hours", w.hours);
      if (w.work_note == null) query.is("work_note", null);
      else query.eq("work_note", w.work_note);
      if (approval?.hasFirstReview) {
        if (w.report_first_approved_at) query.eq("report_first_approved_at", w.report_first_approved_at);
        else query.is("report_first_approved_at", null);
      }
      return query.select("id").maybeSingle();
    };
    if (action === "approve_first_report") {
      const result = await pendingReport({ report_first_approved_at: now });
      if (result.error) return NextResponse.json({ error: "1차 승인 결과를 저장하지 못했습니다." }, { status: 500 });
      if (!result.data) return NextResponse.json({ error: "이미 처리되었거나 변경된 보고입니다." }, { status: 409 });
      const mailSent = await notifyWeekendReportReview(admin, { ...mailRow, report_first_approved_at: now }).catch(() => false);
      return NextResponse.json({ ok: true, status: "reported", mailPreview: isLeaveMailPreview(), mailSent });
    }
    if (action === "reject_report" || action === "reject_first_report") {
      const result = await pendingReport({
        status: "approved", hours: null, work_note: null, refresh_days: null, expires_on: null, report_reject_note: note,
        ...(approval?.hasFirstReview ? { report_first_approved_at: null } : {})
      });
      if (result.error) return NextResponse.json({ error: "반려 결과를 저장하지 못했습니다." }, { status: 500 });
      if (!result.data) return NextResponse.json({ error: "이미 처리되었거나 변경된 보고입니다." }, { status: 409 });
      const mailSent = await sendWeekendReportResultMail(admin, mailRow, false, note).catch(() => false);
      return NextResponse.json({ ok: true, status: "approved", mailPreview: isLeaveMailPreview(), mailSent });
    }
    if (String(w.work_on) > kstToday()) return NextResponse.json({ error: "근무 당일부터 최종 승인할 수 있습니다." }, { status: 400 });
    const reportedHours = Number(w.hours ?? 0);
    const requestedHours = body.recognizedHours === undefined ? reportedHours : body.recognizedHours;
    if (typeof requestedHours !== "number" || !Number.isFinite(requestedHours) ||
        requestedHours < 0 || requestedHours > 24 || requestedHours !== Number(requestedHours.toFixed(2))) {
      return NextResponse.json({ error: "인정 근무 시간은 0~24시간 사이에서 소수 둘째 자리까지 입력해 주세요." }, { status: 400 });
    }
    const expiresOn = refreshExpiresOn(String(w.work_on));
    const finish = (hours: number, saveRecognition: boolean) => pendingReport({
      status: "done", refresh_days: refreshDaysForHours(hours, String(w.work_on)), expires_on: expiresOn,
      ...(approval?.combinedReview && approval.hasFirstReview ? { report_first_approved_at: now } : {}),
      ...(saveRecognition ? { recognized_hours: hours } : {})
    });
    const recognizedHours = requestedHours;
    let result = await finish(recognizedHours, true);
    if (isMissingLeaveColumn(result.error, "recognized_hours")) {
      if (recognizedHours !== reportedHours) {
        return NextResponse.json({ error: "DB 적용 전이라 보고 시간과 다른 인정 시간은 아직 저장할 수 없습니다" }, { status: 409 });
      }
      result = await finish(recognizedHours, false);
    }
    if (result.error) return NextResponse.json({ error: "저장하지 못했습니다." }, { status: 500 });
    if (!result.data) return NextResponse.json({ error: "이미 처리된 보고입니다." }, { status: 409 });
    const refreshDays = refreshDaysForHours(recognizedHours, String(w.work_on));
    let notion: "created" | "skipped" | "failed" = "skipped";
    const sink = getCalendarSink();
    if (refreshDays > 0 && sink.mode === "notion") {
      try {
        const { data: prof } = await admin.from("profiles").select("name").eq("id", w.user_id as string).maybeSingle();
        const page = await sink.create({ title: `${String(prof?.name ?? "")} 휴일 근무`, start: String(w.work_on), leaveType: "weekend_work" });
        await admin.from("leave_weekend_work").update({ notion_page_id: page.pageId }).eq("id", id);
        notion = "created";
      } catch {
        notion = "failed";
      }
    }
    const mailSent = await claimMail(admin, `wk:${id}:done`) &&
      await sendWeekendReportResultMail(admin, { ...mailRow, hours: reportedHours, recognized_hours: recognizedHours, refresh_days: refreshDays, expires_on: expiresOn }, true, null).catch(() => false);
    return NextResponse.json({
      ok: true, status: "done", recognizedHours, refreshDays, expiresOn, notion, mailPreview: isLeaveMailPreview(), mailSent,
      ...(approval?.firstApprovalMissing ? { warning: "1차 승인 기록 없음" } : {})
    });
  }
  if (action === "cancel" || action === "edit") return changeWeekend(admin, me, isCeo, id, body, action === "cancel");
  if (w.user_id !== me) return NextResponse.json({ error: "본인 신청만 처리할 수 있습니다" }, { status: 403 });

  if (action === "complete") {
    if (w.status !== "approved") return NextResponse.json({ error: "대표 승인이 끝난 건만 기록할 수 있습니다" }, { status: 409 });
    if (String(w.work_on) > kstToday()) return NextResponse.json({ error: "근무 당일부터 보고할 수 있습니다" }, { status: 409 });
    const hours = Number(body.hours);
    const workNote = String(body.note ?? "").trim().slice(0, 500);
    const workPlace = typeof body.workPlace === "string" ? body.workPlace.trim().slice(0, 120) || null : null;
    if (!workNote) return NextResponse.json({ error: "근무 내용을 적어 주세요" }, { status: 400 });
    const r = completeWeekend(String(w.work_on), hours);
    if (!r) return NextResponse.json({ error: "근무 시간이 올바르지 않습니다 (휴식 제외, 0~24)" }, { status: 400 });
    const report = { status: "reported", hours, work_note: workNote, refresh_days: null, expires_on: null };
    const save = (record: typeof report & { work_place?: string | null }) => admin.from("leave_weekend_work")
      .update(record)
      .eq("id", id)
      .eq("status", "approved")
      .eq("work_on", w.work_on)
      .select("id");
    let result = await save({ ...report, work_place: workPlace });
    const placeUnavailable = isMissingLeaveColumn(result.error, "work_place");
    if (placeUnavailable) result = await save(report);
    const { data: up, error } = result;
    if (error || !up || up.length === 0) return NextResponse.json({ error: "저장하지 못했습니다" }, { status: 500 });
    await notifyWeekendReportReview(admin, { ...mailRow, ...report }).catch(() => undefined);
    return NextResponse.json({ ok: true, status: "reported", placeSaved: !placeUnavailable });
  }
  return NextResponse.json({ error: "action 이 올바르지 않습니다" }, { status: 400 });
}
