import type { SupabaseClient, User } from "@supabase/supabase-js";
import { NextResponse } from "next/server";
import { matchesApproval, NEGATIVE_TYPES } from "./mail-action";
import { kstToday, loadLedger } from "@/lib/leave/ledger-db";
import { createNotionEvent, mailConfirmed } from "@/lib/leave/request-confirmation";
import { notifyAllStaff } from "@/lib/leave/all-mail";
import { isLeaveMailPreview, sendLeaveRejectionMail } from "@/lib/leave/mail";
import { findLeaveOverlap } from "@/lib/leave/request-overlap";
import { recalcCarryAfter } from "@/lib/leave/carry";

export async function approvalBalance(
  admin: Parameters<typeof loadLedger>[0],
  row: { user_id: string; leave_type: string; start_on: string; end_on: string; days: number },
  today: string
) {
  const ledger = await loadLedger(admin, row.user_id, today, {
    approval: { date: row.start_on, endOn: row.end_on, days: Number(row.days), singleUse: row.leave_type === "sick_other" }
  }).catch(() => null);
  return ledger?.approval ?? null;
}

export async function decideNegative(gate: { admin: SupabaseClient; user: User }, body: Record<string, unknown>, version?: string) {
  const id = String(body?.id ?? "");
  const approve = body?.action === "approve";
  const note = typeof body?.note === "string" ? body.note.trim().slice(0, 300) : "";
  if (!/^[0-9a-f-]{36}$/i.test(id) || (!approve && body?.action !== "reject")) {
    return NextResponse.json({ error: "요청이 올바르지 않습니다." }, { status: 400 });
  }
  if (!approve && !note) return NextResponse.json({ error: "반려 사유를 적어 주세요." }, { status: 400 });

  const { admin } = gate;
  const { data: row, error: readError } = await admin.from("leave_requests").select("*")
    .eq("id", id).in("leave_type", NEGATIVE_TYPES).eq("status", "requested").maybeSingle();
  if (readError) return NextResponse.json({ error: "신청을 확인하지 못했습니다." }, { status: 500 });
  if (!row) return NextResponse.json({ error: "처리할 승인 요청이 없습니다." }, { status: 404 });
  const changedRequest = () => NextResponse.json({ error: "신청 내용이 바뀌었습니다. 다시 확인하세요" }, { status: 409 });
  if (!matchesApproval(version, row)) return changedRequest();
  if (approve) {
    if (body.startOn !== row.start_on || body.endOn !== row.end_on || body.days !== Number(row.days)) return changedRequest();
    if (row.leave_type === "sick_other" && !row.negative_consent_at) {
      return NextResponse.json({ error: "신청할 때 입력한 본인의 급여 공제 동의가 필요합니다." }, { status: 400 });
    }
    const overlap = await findLeaveOverlap(admin, row.user_id, row.start_on, row.end_on, id);
    if (overlap.error) return NextResponse.json({ error: "겹치는 신청을 확인하지 못했습니다." }, { status: 500 });
    if (overlap.data?.length) return NextResponse.json({ error: "날짜가 겹치는 신청이 있습니다." }, { status: 409 });
  }
  const balance = approve ? await approvalBalance(admin, row, kstToday()) : null;
  const status = approve ? "confirmed" : "rejected";
  const { data: changed, error } = await admin.from("leave_requests").update({
    status, decided_by: gate.user.id, decided_at: new Date().toISOString(), decision_note: approve ? null : note
  }).eq("id", id).eq("status", "requested").eq("leave_type", row.leave_type)
    .eq("start_on", row.start_on).eq("end_on", row.end_on).eq("days", row.days).select("id").maybeSingle();
  if (error?.code === "23505") return NextResponse.json({ error: "날짜가 겹치는 신청이 있습니다." }, { status: 409 });
  if (error) return NextResponse.json({ error: "처리 결과를 저장하지 못했습니다." }, { status: 500 });
  if (!changed) return changedRequest();
  if (!approve) {
    const mailSent = await sendLeaveRejectionMail(admin, row.user_id, id, row.leave_type, row.start_on, note).catch(() => false);
    return NextResponse.json({ ok: true, status, mailPreview: isLeaveMailPreview(), mailSent });
  }
  const today = kstToday();
  if (row.start_on < today.slice(0, 4) + "-01-01") await recalcCarryAfter(admin, row.user_id, row.start_on, today);
  const notion = await createNotionEvent(admin, row.user_id, null, row.leave_type, row.start_on, row.end_on, id);
  const mailSent = await mailConfirmed(admin, row.user_id, id, row.leave_type, row.start_on, row.end_on, Number(row.days), false, notion, true, balance);
  await notifyAllStaff(admin, { source: "req", id, userId: row.user_id, type: row.leave_type, startOn: row.start_on, endOn: row.end_on, days: row.days, action: "등록" });
  return NextResponse.json({ ok: true, status, notion, mailPreview: isLeaveMailPreview(), mailSent });
}
