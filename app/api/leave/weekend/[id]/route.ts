import { NextRequest, NextResponse } from "next/server";
import { isLeaveCeo, requireLeaveUser } from "@/lib/leave/access";
import { getCalendarSink } from "@/lib/leave/notion-sink";
import { isMissingLeaveColumn, kstToday } from "@/lib/leave/ledger-db";
import { refreshDaysForHours, refreshExpiresOn } from "@/lib/leave/calc";
import { completeWeekend, weekendCancellation } from "@/lib/leave/rules";
import { claimMail, sendWeekendDecisionMail, sendWeekendReportResultMail } from "@/lib/leave/mail";

export const runtime = "nodejs";
type Ctx = { params: Promise<{ id: string }> };

/**
 * 주말근무 한 건 처리. body.action:
 *  approve | reject — 대표이사만 (SV·CD·조직장은 알림만 받는다). 옛 이름 approve_sv·approve_leader 도 approve 로 받는다.
 *  cancel — 신청자 본인 취소 (근무일 포함 미래만 — 지난 날짜는 대표에게 요청, 대표만 취소)
 *  complete — 신청자가 근무 뒤 시간·내용을 보고 (approved 일 때만)
 *  approve_report — 대표이사가 인정 시간을 확정하고 리프레시 지급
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
    const approved = action !== "reject";
    const status = approved ? "approved" : "rejected";
    const update = approved
      ? { status, sv_approved_by: me, sv_approved_at: now, leader_approved_by: me, leader_approved_at: now }
      : { status, reject_note: note };
    const { data: decided, error } = await admin.from("leave_weekend_work").update(update)
      .eq("id", id).eq("status", "requested").select("id").maybeSingle();
    if (error) return NextResponse.json({ error: "저장하지 못했습니다." }, { status: 500 });
    if (!decided) return NextResponse.json({ error: "이미 처리된 신청입니다." }, { status: 409 });
    let cdId = w.cd_id as string | null | undefined;
    if (!cdId && mailRow.project) {
      if (w.project_id) {
        const { data: project } = await admin.from("hub_projects").select("cd_user_id").eq("id", w.project_id).maybeSingle();
        cdId = project?.cd_user_id;
      } else {
        const assigned = () => admin.from("hub_projects").select("cd_user_id")
          .eq("sv_user_id", mailRow.sv_id ?? mailRow.user_id);
        const { data: named } = await assigned().eq("name", mailRow.project).limit(2);
        let projects = named ?? [];
        const code = /^A[0-9]{2}[BDRME][0-9]{2}(?=_)/.exec(mailRow.project)?.[0];
        if (!projects.length && code) {
          const { data: coded } = await assigned().eq("code", code).eq("name", mailRow.project.slice(code.length + 1)).limit(2);
          projects = coded ?? [];
        }
        if (projects.length === 1) cdId = projects[0].cd_user_id;
      }
    }
    if (await claimMail(admin, `wk:${id}:${approved ? "approve" : "reject"}`)) {
      await sendWeekendDecisionMail(admin, { ...mailRow, cd_id: cdId }, approved, approved ? null : note).catch(() => undefined);
    }
    return NextResponse.json({ ok: true, status });
  }

  const isCeo = await isLeaveCeo(admin, gate.user);
  if (action === "approve_report" || action === "reject_report") {
    if (!isCeo || w.user_id === me) return NextResponse.json({ error: "보고 승인·반려는 대표이사만 할 수 있습니다" }, { status: 403 });
    if (w.status !== "reported") return NextResponse.json({ error: "승인 대기 중인 보고가 아닙니다" }, { status: 409 });
    if (action === "reject_report") {
      // 반려: 보고를 비우고 승인됨 상태로 돌려 보내 다시 등록하게 한다
      const { data: rej } = await admin.from("leave_weekend_work").update({ status: "approved", hours: null, work_note: null, refresh_days: null, expires_on: null, report_reject_note: note ?? "대표가 근무 보고를 반려했습니다." }).eq("id", id).eq("status", "reported").select("id");
      if (rej && rej.length > 0) await sendWeekendReportResultMail(admin, mailRow, false, note).catch(() => undefined);
      return NextResponse.json({ ok: true, status: "approved" });
    }
    const reportedHours = Number(w.hours ?? 0);
    const requestedHours = body.recognizedHours === undefined ? reportedHours : body.recognizedHours;
    if (typeof requestedHours !== "number" || !Number.isFinite(requestedHours) ||
        requestedHours < 0 || requestedHours > 24 || requestedHours !== Number(requestedHours.toFixed(2))) {
      return NextResponse.json({ error: "인정 근무 시간은 0~24시간 사이에서 소수 둘째 자리까지 입력해 주세요." }, { status: 400 });
    }
    const expiresOn = refreshExpiresOn(String(w.work_on));
    const finish = (hours: number, saveRecognition: boolean) => admin.from("leave_weekend_work").update({
      status: "done", refresh_days: refreshDaysForHours(hours, String(w.work_on)), expires_on: expiresOn,
      ...(saveRecognition ? { recognized_hours: hours } : {})
    }).eq("id", id).eq("status", "reported").select("id").maybeSingle();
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
    if (refreshDays > 0) {
      try {
        const { data: prof } = await admin.from("profiles").select("name").eq("id", w.user_id as string).maybeSingle();
        const page = await getCalendarSink().create({ title: `${String(prof?.name ?? "")} 휴일 근무`, start: String(w.work_on), leaveType: "weekend_work" });
        await admin.from("leave_weekend_work").update({ notion_page_id: page.pageId }).eq("id", id);
        notion = "created";
      } catch {
        notion = "failed";
      }
    }
    if (await claimMail(admin, `wk:${id}:done`)) await sendWeekendReportResultMail(admin, { ...mailRow, hours: reportedHours, recognized_hours: recognizedHours, refresh_days: refreshDays, expires_on: expiresOn }, true, null).catch(() => undefined);
    return NextResponse.json({ ok: true, status: "done", recognizedHours, refreshDays, expiresOn, notion });
  }
  if (action === "cancel") {
    const permission = weekendCancellation(w.status, String(w.work_on), kstToday(), w.user_id === me, isCeo);
    if (permission === "forbidden") return NextResponse.json({ error: "본인 신청만 취소할 수 있으며 지난 날짜는 대표에게 요청해야 합니다." }, { status: 403 });
    if (permission === "invalid_status") return NextResponse.json({ error: "취소할 수 없는 상태입니다." }, { status: 409 });
    const { data: cancelled, error } = await admin.from("leave_weekend_work").update({ status: "cancelled" })
      .eq("id", id).in("status", ["requested", "approved"]).select("id").maybeSingle();
    if (error) return NextResponse.json({ error: "취소하지 못했습니다." }, { status: 500 });
    if (!cancelled) return NextResponse.json({ error: "취소할 수 없는 상태입니다." }, { status: 409 });
    return NextResponse.json({ ok: true, status: "cancelled" });
  }
  if (w.user_id !== me) return NextResponse.json({ error: "본인 신청만 처리할 수 있습니다" }, { status: 403 });

  if (action === "complete") {
    if (w.status !== "approved") return NextResponse.json({ error: "대표 승인이 끝난 건만 기록할 수 있습니다" }, { status: 409 });
    if (String(w.work_on) > kstToday()) return NextResponse.json({ error: "근무일이 지난 뒤에 기록할 수 있습니다" }, { status: 409 });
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
      .select("id");
    let result = await save({ ...report, work_place: workPlace });
    const placeUnavailable = isMissingLeaveColumn(result.error, "work_place");
    if (placeUnavailable) result = await save(report);
    const { data: up, error } = result;
    if (error || !up || up.length === 0) return NextResponse.json({ error: "저장하지 못했습니다" }, { status: 500 });
    return NextResponse.json({ ok: true, status: "reported", placeSaved: !placeUnavailable });
  }
  return NextResponse.json({ error: "action 이 올바르지 않습니다" }, { status: 400 });
}
