import { readLeaveBody } from "@/lib/leave/json-body";
import { isActiveStaff, departedIds } from "@/lib/leave/staff-status";
import type { SupabaseClient } from "@supabase/supabase-js";
import { NextRequest, NextResponse } from "next/server";
import { loadWeekendApprovals, weekendApproval, weekendProjectSv } from "@/lib/leave/weekend-approver";
import { canManageLeaveProjects, isLeaveCeo, requireLeaveUser, requireOwnLeaveHistoryUser } from "@/lib/leave/access";
import { projectLabel } from "@/components/leave-annual/project-codes";
import { changeRequestUnavailable, loadOwnChangeResults } from "@/lib/leave/edit";
import { isLeaveStaffId, isWeekend, SV_POSITIONS } from "@/lib/leave/rules";
import { isLeaveMailPreview, notifyWeekendRequest } from "@/lib/leave/mail";
import { notifyAllStaff, weekendNotice } from "@/lib/leave/all-mail";
import { LEAVE_PAGE_SIZE, leaveYearPage } from "@/lib/leave/annual";
import { isMissingLeaveColumn, kstToday, loadLedgerHolidays, loadLeaveProjectLabels } from "@/lib/leave/ledger-db";

export const runtime = "nodejs";
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const COLS = "id, user_id, work_on, reason, project, sv_id, status, sv_approved_at, leader_approved_at, hours, work_note, refresh_days, expires_on, created_at, recognized_hours".split(", ");

async function withProject(admin: SupabaseClient, rows: Record<string, unknown>[], mine = false) {
  const [label, pending, approvals] = await Promise.all([
    loadLeaveProjectLabels(admin, rows),
    mine && rows.length ? loadOwnChangeResults(admin, String(rows[0].user_id), "weekend_id", rows.map((row) => String(row.id))) : null,
    loadWeekendApprovals(admin, rows)
  ]);
  if (pending?.error && !changeRequestUnavailable(pending.error) && !isMissingLeaveColumn(pending.error, "weekend_id")) {
    throw new Error("근무 수정 요청을 불러오지 못했습니다.");
  }
  return rows.map((record) => ({
    ...Object.fromEntries(COLS.map((column) => [column, record[column]])),
    project: label(record),
    approval_stage: approvals.get(String(record.id))?.stageLabel ?? null,
    approver_name: approvals.get(String(record.id))?.stage ? approvals.get(String(record.id))?.approverName : null,
    recognized_hours: record.status === "done" ? record.recognized_hours ?? record.hours : null,
    ...(mine ? { change_requested: false, ...pending?.results.get(String(record.id)), work_place: record.work_place ?? null, reject_note: record.reject_note, report_reject_note: record.report_reject_note } : {})
  }));
}

/** 내 주말근무 + (대표라면) 승인 대기 전체 */
export async function GET(request: NextRequest) {
  const { searchParams } = request.nextUrl;
  const id = searchParams.get("id");
  const gate = id || searchParams.has("year") ? await requireOwnLeaveHistoryUser(request) : await requireLeaveUser(request);
  if ("error" in gate) return gate.error;
  if (id) {
    if (!/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({ mine: [] });
    const { data, error } = await gate.admin.from("leave_weekend_work").select("*").eq("user_id", gate.user.id).eq("id", id);
    if (error) return NextResponse.json({ error: "근무 기록을 불러오지 못했습니다." }, { status: 500 });
    return NextResponse.json({ mine: await withProject(gate.admin, data ?? [], true) }, { headers: { "Cache-Control": "private, no-store" } });
  }
  if (request.nextUrl.searchParams.has("year")) {
    const range = leaveYearPage(request.nextUrl.searchParams);
    if (!range) return NextResponse.json({ error: "조회 연도 또는 페이지가 올바르지 않습니다." }, { status: 400 });
    const { data, error } = await gate.admin.from("leave_weekend_work").select("*")
      .eq("user_id", gate.user.id).neq("status", "cancelled")
      .or(`and(work_on.gte.${range.start},work_on.lte.${range.end}),and(status.eq.approved,work_on.lte.${kstToday()}),status.eq.reported`)
      .order("work_on", { ascending: false }).order("id").range(range.offset, range.offset + LEAVE_PAGE_SIZE);
    if (error) return NextResponse.json({ error: "근무 기록을 불러오지 못했습니다." }, { status: 500 });
    return NextResponse.json({ mine: await withProject(gate.admin, data.slice(0, LEAVE_PAGE_SIZE), true), hasMore: data.length > LEAVE_PAGE_SIZE }, { headers: { "Cache-Control": "private, no-store" } });
  }
  const cand = await gate.admin.from("leave_staff").select("user_id, position, dept, hire_date, leave_date").in("position", SV_POSITIONS);
  const candidates = (cand.data ?? []).filter((row) => isActiveStaff(row) && isLeaveStaffId(row.user_id));
  const ids = candidates.map((c) => c.user_id as string);
  const names = ids.length ? await gate.admin.from("profiles").select("id, name, status").in("id", ids) : { data: [] };
  const nameOf = new Map((names.data ?? []).filter((p) => isActiveStaff({ status: p.status })).map((p) => [p.id, p.name]));
  const svCandidates = candidates.filter((c) => nameOf.has(c.user_id)).map((c) => ({ id: c.user_id as string, name: nameOf.get(c.user_id as string) ?? "", position: c.position as string }));
  const mine = await gate.admin.from("leave_weekend_work").select("*")
    .eq("user_id", gate.user.id).order("work_on", { ascending: false }).limit(100);
  const forApproval = (await canManageLeaveProjects(gate.admin, gate.user))
    ? await gate.admin.from("leave_weekend_work").select("*")
      .in("status", ["requested", "reported"]).order("work_on").limit(100)
    : { data: [] as Record<string, unknown>[], error: null };
  if (mine.error || forApproval.error) return NextResponse.json({ error: "근무 기록을 불러오지 못했습니다." }, { status: 500 });
  const approvalRows = (forApproval.data ?? []).filter((row) => isLeaveStaffId(row.user_id));
  const approvals = await loadWeekendApprovals(gate.admin, approvalRows);
  // 기존 신청 화면은 사전 승인과 최종 승인만 지원한다.
  const actionable = approvalRows.filter((row) => {
    const stage = approvals.get(String(row.id))?.stage;
    return stage === "pre" || stage === "final";
  });
  return NextResponse.json({ mine: await withProject(gate.admin, mine.data ?? [], true), forApproval: await withProject(gate.admin, actionable), svCandidates });
}

/** 휴일 근무 신청: 토·일·법정 공휴일·대체공휴일·전사연휴만. 사전 승인 뒤 근무하고 보고한다. */
export async function POST(request: NextRequest) {
  const gate = await requireLeaveUser(request);
  if ("error" in gate) return gate.error;
  const body = await readLeaveBody(request);
  if (!body) return NextResponse.json({ error: "요청 본문은 객체여야 합니다." }, { status: 400 });
  const workOn = String(body.workOn ?? "");
  const reason = String(body.reason ?? "").trim().slice(0, 300);
  if (!DATE_RE.test(workOn)) return NextResponse.json({ error: "날짜 형식" }, { status: 400 });
  const year = Number(workOn.slice(0, 4));
  const { data: holidays, error: holidayError } = await loadLedgerHolidays(gate.admin, year, year);
  if (holidayError) return NextResponse.json({ error: "근무일을 확인하지 못했습니다." }, { status: 500 });
  if (!isWeekend(workOn) && !holidays.some((row) => row.holiday_on === workOn)) return NextResponse.json({ error: "토·일, 법정 공휴일·대체공휴일, 전사 휴무일에만 신청할 수 있습니다 (취업규칙 43조)." }, { status: 400 });
  if (!reason) return NextResponse.json({ error: "근무 사유를 적어 주세요." }, { status: 400 });
  const ceo = await isLeaveCeo(gate.admin, gate.user);
  if (workOn < kstToday() && !ceo) return NextResponse.json({ error: "지난 날짜는 신청할 수 없습니다. 대표에게 요청해 주세요." }, { status: 400 });
  const projectId = String(body.projectId ?? "");
  if (projectId && !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(projectId)) {
    return NextResponse.json({ error: "목록에서 프로젝트를 골라 주세요." }, { status: 400 });
  }
  const { data: selected, error: projectError } = projectId ? await gate.admin.from("hub_projects")
    .select("*").eq("id", projectId).neq("status", "종료").maybeSingle() : { data: null, error: null };
  if (projectError) return NextResponse.json({ error: "프로젝트를 확인하지 못했습니다." }, { status: 500 });
  if (projectId && !selected) return NextResponse.json({ error: "신청할 수 있는 프로젝트를 다시 골라 주세요." }, { status: 400 });

  const departed = await departedIds(gate.admin, [selected?.sv_user_id, selected?.cd_user_id].filter(Boolean));
  const svId = weekendProjectSv(selected ?? undefined, departed);
  const pre = weekendApproval({ user_id: gate.user.id, status: "requested" }, svId, new Map());
  const autoApproved = ceo && !pre.approverId;
  const cdId = departed.has(selected?.cd_user_id) ? null : selected?.cd_user_id ?? null;
  const { data: dup } = await gate.admin
    .from("leave_weekend_work")
    .select("id")
    .eq("user_id", gate.user.id)
    .eq("work_on", workOn)
    .in("status", ["requested", "approved", "reported", "done"])
    .limit(1);
  if (dup && dup.length > 0) return NextResponse.json({ error: "같은 날 이미 신청했습니다." }, { status: 409 });
  const row = {
    user_id: gate.user.id,
    work_on: workOn,
    reason,
    project: selected ? projectLabel(selected) : null,
    sv_id: svId,
    ...(autoApproved ? { status: "approved", sv_approved_at: new Date().toISOString(), leader_approved_at: new Date().toISOString() } : {})
  };
  const insert = (record: typeof row & { project_id?: string | null; cd_id?: string | null }) => gate.admin.from("leave_weekend_work").insert(record).select("id").single();
  const linkedRow = { ...row, project_id: projectId || null, cd_id: cdId };
  let result = await insert(linkedRow);
  if (isMissingLeaveColumn(result.error, "cd_id")) result = await insert({ ...row, project_id: projectId || null });
  if (isMissingLeaveColumn(result.error, "project_id")) result = await insert(row);
  const { data, error } = result;
  if (error?.code === "23503") return NextResponse.json({ error: "프로젝트 또는 담당자가 변경됐습니다. 다시 골라 주세요." }, { status: 409 });
  if (error?.code === "23505") return NextResponse.json({ error: "같은 날 이미 신청했습니다." }, { status: 409 });
  if (error || !data) return NextResponse.json({ error: "저장하지 못했습니다" }, { status: 500 });
  // 승인자 없이 바로 사전 승인된 건은 지금 전사에 알린다(그 밖의 건은 decideWeekend 의 사전 승인 때)
  if (autoApproved) await notifyAllStaff(gate.admin, weekendNotice(String(data.id), gate.user.id, workOn, "등록"));
  const mailSent = autoApproved ? false : await notifyWeekendRequest(gate.admin, {
    ...linkedRow, id: String(data.id)
  }, reason).catch(() => false);
  return NextResponse.json({ ok: true, id: data.id, mailPreview: isLeaveMailPreview(), mailSent });
}
