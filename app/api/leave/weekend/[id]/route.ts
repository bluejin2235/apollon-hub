import { NextRequest, NextResponse } from "next/server";
import { isLeaveCeo, requireLeaveUser } from "@/lib/leave/access";
import { getCalendarSink } from "@/lib/leave/notion-sink";
import { kstToday } from "@/lib/leave/ledger-db";
import { completeWeekend } from "@/lib/leave/rules";
import { claimMail, sendWeekendDecisionMail, sendWeekendReportResultMail } from "@/lib/leave/mail";

export const runtime = "nodejs";
type Ctx = { params: Promise<{ id: string }> };

/**
 * 주말근무 한 건 처리. body.action:
 *  approve | reject — 대표이사만 (SV·CD·조직장은 알림만 받는다). 옛 이름 approve_sv·approve_leader 도 approve 로 받는다.
 *  cancel — 신청자 본인 취소 (근무일 포함 미래만 — 지난 날짜는 대표에게 요청, 대표만 취소)
 *  complete — 신청자가 근무 뒤 시간·내용을 기록 (approved 일 때만) → 리프레시 지급 → 노션 일정
 */
export async function POST(request: NextRequest, ctx: Ctx) {
  const gate = await requireLeaveUser(request);
  if ("error" in gate) return gate.error;
  const { id } = await ctx.params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({ error: "id 형식" }, { status: 400 });
  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }
  const action = String(body.action ?? "");
  const admin = gate.admin;
  const { data: w } = await admin.from("leave_weekend_work").select("*").eq("id", id).maybeSingle();
  if (!w) return NextResponse.json({ error: "없는 신청" }, { status: 404 });
  const me = gate.user.id;
  const now = new Date().toISOString();
  const note = String(body.note ?? "").trim().slice(0, 300) || null;
  const mailRow = { id, user_id: String(w.user_id), work_on: String(w.work_on), project: (w.project as string | null) ?? null, sv_id: (w.sv_id as string | null) ?? null };

  if (action === "approve" || action === "approve_sv" || action === "approve_leader" || action === "reject") {
    // 승인·반려는 대표이사만 한다 (블루진 12-10). SV·CD·조직장은 알림만 받는다.
    if (w.status !== "requested") return NextResponse.json({ error: "승인 대기 상태가 아닙니다" }, { status: 409 });
    const ceo = await isLeaveCeo(admin, gate.user);
    if (!ceo || w.user_id === me) return NextResponse.json({ error: "승인·반려는 대표이사만 할 수 있습니다" }, { status: 403 });
    if (action === "reject") {
      await admin.from("leave_weekend_work").update({ status: "rejected", reject_note: note }).eq("id", id).eq("status", "requested");
      if (await claimMail(admin, `wk:${id}:reject`)) await sendWeekendDecisionMail(admin, mailRow, false, note).catch(() => undefined);
      return NextResponse.json({ ok: true, status: "rejected" });
    }
    const { error } = await admin
      .from("leave_weekend_work")
      .update({ status: "approved", sv_approved_by: me, sv_approved_at: now, leader_approved_by: me, leader_approved_at: now })
      .eq("id", id)
      .eq("status", "requested");
    if (error) return NextResponse.json({ error: "저장하지 못했습니다" }, { status: 500 });
    if (await claimMail(admin, `wk:${id}:approve`)) await sendWeekendDecisionMail(admin, mailRow, true, null).catch(() => undefined);
    return NextResponse.json({ ok: true, status: "approved" });
  }

  const isCeo = await isLeaveCeo(admin, gate.user);
  if (action === "approve_report" || action === "reject_report") {
    // 휴일 근무 보고: 대표는 승인·반려만 한다. 리프레시 일수는 취업규칙 35조 2항 자동 계산값(보고 때 이미 저장).
    if (!isCeo || w.user_id === me) return NextResponse.json({ error: "보고 승인·반려는 대표이사만 할 수 있습니다" }, { status: 403 });
    if (w.status !== "reported") return NextResponse.json({ error: "승인 대기 중인 보고가 아닙니다" }, { status: 409 });
    if (action === "reject_report") {
      // 반려: 보고를 비우고 승인됨 상태로 돌려 보내 다시 등록하게 한다
      const { data: rej } = await admin.from("leave_weekend_work").update({ status: "approved", hours: null, work_note: null, refresh_days: null, expires_on: null, report_reject_note: note }).eq("id", id).eq("status", "reported").select("id");
      if (rej && rej.length > 0) await sendWeekendReportResultMail(admin, mailRow, false, note).catch(() => undefined);
      return NextResponse.json({ ok: true, status: "approved" });
    }
    const { data: up } = await admin.from("leave_weekend_work").update({ status: "done" }).eq("id", id).eq("status", "reported").select("id");
    if (!up || up.length === 0) return NextResponse.json({ error: "저장하지 못했습니다" }, { status: 500 });
    let notion: "created" | "skipped" | "failed" = "skipped";
    if (Number(w.refresh_days ?? 0) > 0) {
      try {
        const { data: prof } = await admin.from("profiles").select("name").eq("id", w.user_id as string).maybeSingle();
        const page = await getCalendarSink().create({ title: `${String(prof?.name ?? "")} 휴일 근무`, start: String(w.work_on), leaveType: "weekend_work" });
        await admin.from("leave_weekend_work").update({ notion_page_id: page.pageId }).eq("id", id);
        notion = "created";
      } catch {
        notion = "failed";
      }
    }
    if (await claimMail(admin, `wk:${id}:done`)) await sendWeekendReportResultMail(admin, { ...mailRow, hours: w.hours as number | null, refresh_days: w.refresh_days as number | null, expires_on: w.expires_on as string | null }, true, null).catch(() => undefined);
    return NextResponse.json({ ok: true, status: "done", refreshDays: w.refresh_days, expiresOn: w.expires_on, notion });
  }
  if (action === "cancel" && isCeo && w.user_id !== me) {
    // 대표는 지난 기록도 고친다
    await admin.from("leave_weekend_work").update({ status: "cancelled" }).eq("id", id).in("status", ["requested", "approved"]);
    return NextResponse.json({ ok: true, status: "cancelled" });
  }
  if (w.user_id !== me) return NextResponse.json({ error: "본인 신청만 처리할 수 있습니다" }, { status: 403 });

  if (action === "cancel") {
    if (String(w.work_on) < kstToday() && !isCeo) return NextResponse.json({ error: "지난 날짜는 수정할 수 없습니다. 대표에게 요청해 주세요." }, { status: 403 });
    if (w.status !== "requested" && w.status !== "approved") return NextResponse.json({ error: "취소할 수 없는 상태" }, { status: 409 });
    await admin.from("leave_weekend_work").update({ status: "cancelled" }).eq("id", id).in("status", ["requested", "approved"]);
    return NextResponse.json({ ok: true, status: "cancelled" });
  }

  if (action === "complete") {
    if (w.status !== "approved") return NextResponse.json({ error: "대표 승인이 끝난 건만 기록할 수 있습니다" }, { status: 409 });
    if (String(w.work_on) > kstToday()) return NextResponse.json({ error: "근무일이 지난 뒤에 기록할 수 있습니다" }, { status: 409 });
    const hours = Number(body.hours);
    const workNote = String(body.note ?? "").trim().slice(0, 500);
    if (!workNote) return NextResponse.json({ error: "근무 내용을 적어 주세요" }, { status: 400 });
    const r = completeWeekend(String(w.work_on), hours);
    if (!r) return NextResponse.json({ error: "근무 시간이 올바르지 않습니다 (휴식 제외, 0~24)" }, { status: 400 });
    const { data: up, error } = await admin
      .from("leave_weekend_work")
      .update({ status: "reported", hours, work_note: workNote, refresh_days: r.refreshDays, expires_on: r.expiresOn })
      .eq("id", id)
      .eq("status", "approved")
      .select("id");
    if (error || !up || up.length === 0) return NextResponse.json({ error: "저장하지 못했습니다" }, { status: 500 });
    // 리프레시 일수는 취업규칙 35조 2항으로 자동 계산(대표는 일수를 정하지 않는다). 지급은 대표가 보고를 승인한 뒤.
    return NextResponse.json({ ok: true, status: "reported", refreshDays: r.refreshDays, expiresOn: r.expiresOn });
  }
  return NextResponse.json({ error: "action 이 올바르지 않습니다" }, { status: 400 });
}
