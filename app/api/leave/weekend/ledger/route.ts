import { departedIds, kstToday } from "@/lib/leave/staff-status";
import { isLeaveStaffId, isWeekend } from "@/lib/leave/rules";
import { NextRequest, NextResponse } from "next/server";
import { projectLabel } from "@/components/leave-annual/project-codes";
import { isLeaveSuperAdmin, requireLeaveUser } from "@/lib/leave/access";
import { LEAVE_PAGE_SIZE, leaveYearPage } from "@/lib/leave/annual";
import { addDays, weekendGrant } from "@/lib/leave/calc";
import { readLeaveBody } from "@/lib/leave/json-body";
import { weekendCarryWarning } from "@/lib/leave/carry";
import { createHash } from "node:crypto";
import { pendingMessage, refreshWarning, uuid, validateWeekend, weekendChanges, weekendValues, type WeekendValues } from "@/lib/leave/weekend-ledger";
import { isMissingLeaveColumn, loadLedgerHolidays, loadLeaveProjectLabels } from "@/lib/leave/ledger-db";
import { legacyRefreshRow, refreshRecordKey } from "@/lib/leave/legacy";
import { nameMap } from "@/lib/leave/names";
import type { SupabaseClient } from "@supabase/supabase-js";

export const runtime = "nodejs";

async function loadWeekendRows(
  admin: SupabaseClient,
  table: "leave_weekend_work" | "leave_legacy_refresh",
  range: { start: string; end: string },
  employee: string | null
) {
  const rows = [];
  const batchSize = 500;
  for (let offset = 0; ; offset += batchSize) {
    const query = admin.from(table).select("*");
    if (table === "leave_legacy_refresh") {
      query.or(`and(work_on.gte.${range.start},work_on.lte.${range.end}),and(work_on.is.null,year.eq.${range.start.slice(0, 4)})`);
    } else {
      query.in("status", ["reported", "done"]).gte("work_on", range.start).lte("work_on", range.end);
    }
    if (employee) query.eq("user_id", employee);
    const { data, error } = await query.order("id").range(offset, offset + batchSize - 1);
    if (error) throw error;
    rows.push(...data.filter((row) => isLeaveStaffId(row.user_id)));
    if (data.length < batchSize) return rows;
  }
}

export async function GET(request: NextRequest) {
  const gate = await requireLeaveUser(request, "weekend-ledger");
  if ("error" in gate) return gate.error;
  const params = request.nextUrl.searchParams;
  const range = leaveYearPage(params);
  const employee = params.get("employee");
  if (!range || (employee && !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(employee))) {
    return NextResponse.json({ error: "조회 조건이 올바르지 않습니다." }, { status: 400 });
  }
  const failed = () => NextResponse.json({ error: "휴일근무 기록을 불러오지 못했습니다." }, { status: 500 });
  try {
    const [current, imported] = await Promise.all([
      loadWeekendRows(gate.admin, "leave_weekend_work", range, employee),
      loadWeekendRows(gate.admin, "leave_legacy_refresh", range, employee)
    ]);
    const currentKeys = new Set(current.filter((row) => row.status === "done").map((row) => {
      const grant = weekendGrant(row);
      return refreshRecordKey(row.user_id, row.work_on, grant.expiresOn, grant.days);
    }));
    const importedKeys = new Set<string>();
    const merged = [
      ...current.map((row) => ({ row, legacy: false })),
      ...imported.flatMap((row) => {
        const entry = legacyRefreshRow(row, row.project ?? null);
        if (row.user_id && entry.workOn && currentKeys.has(refreshRecordKey(row.user_id, entry.workOn, entry.validTo, entry.days))) return [];
        const key = JSON.stringify([row.user_id ?? row.person_name, row.year, row.project_id ?? null, entry]);
        if (importedKeys.has(key)) return [];
        importedKeys.add(key);
        return [{ row, legacy: true }];
      })
    ].sort((a, b) => (b.row.work_on ?? "").localeCompare(a.row.work_on ?? "") || a.row.id.localeCompare(b.row.id) || Number(a.legacy) - Number(b.legacy));
    const page = merged.slice(range.offset, range.offset + LEAVE_PAGE_SIZE);
    const rows = page.map(({ row }) => row);
    const oldNames = [...new Set<string>(rows.flatMap((row) => (
      !row.project_id && row.project && !/^A\d{2}[BDRME]\d{2}_/.test(row.project) ? [row.project] : []
    )))];
    const [departed, projectFor, names, oldProjects] = await Promise.all([
      departedIds(gate.admin, rows.map((row) => row.user_id)),
      loadLeaveProjectLabels(gate.admin, rows),
      nameMap(gate.admin, rows.map((row) => row.user_id)),
      oldNames.length ? gate.admin.from("hub_projects").select("code, name").in("name", oldNames) : null
    ]);
    if (oldProjects?.error && !isMissingLeaveColumn(oldProjects.error, "code")) return failed();
    const oldLabels = new Map<string, string | null>();
    for (const project of oldProjects?.data ?? []) {
      oldLabels.set(project.name, oldLabels.has(project.name) ? null : projectLabel(project));
    }
    const canEdit = await isLeaveSuperAdmin(gate.admin, gate.user);
    return NextResponse.json({
      canEdit,
      hasMore: merged.length > range.offset + LEAVE_PAGE_SIZE,
      rows: page.map(({ row, legacy }) => {
        const project = (!row.project_id && oldLabels.get(row.project)) || projectFor(row);
        return {
          ...weekendValues(row, legacy), project, pending: !legacy && row.status !== "done",
          id: legacy ? "legacy-" + row.id : row.id, userId: row.user_id ?? null,
          departed: departed.has(row.user_id), name: names.get(row.user_id) || row.person_name || "이름 미등록",
          ...(canEdit && (legacy || row.status === "done") ? { version: version(row) } : {})
        };
      })
    }, { headers: { "Cache-Control": "private, no-store" } });
  } catch {
    return failed();
  }
}

const approvalFields = ["status", "sv_approved_at", "sv_approved_by", "leader_approved_at", "leader_approved_by",
  "report_first_approved_at", "report_reject_note", "reject_note"];
const guardedFields = ["user_id", ...approvalFields, "project_id", "project", "work_on", "hours", "recognized_hours",
  "refresh_days", "work_place", "place", "work_note", "valid_from", "valid_to", "expires_on", "updated_at"];

function version(row: Record<string, unknown>) {
  return createHash("sha256").update(JSON.stringify(guardedFields.map(key => row[key]))).digest("hex");
}

export async function PATCH(request: NextRequest) {
  const gate = await requireLeaveUser(request, "weekend-ledger");
  if ("error" in gate) return gate.error;
  const { admin, user } = gate;
  const fail = (error: string, status = 400) => NextResponse.json({ error }, { status });
  if (!await isLeaveSuperAdmin(admin, user)) return fail("슈퍼관리자만 수정할 수 있습니다.", 403);
  const body = await readLeaveBody(request);
  if (!body || typeof body.id !== "string" || Object.keys(body).some(key => !["id", "version", "values", "confirmed"].includes(key))) {
    return fail("수정 요청을 확인해 주세요.");
  }
  const legacy = body.id.startsWith("legacy-");
  const id = body.id.replace(/^legacy-/, "");
  if (!uuid.test(id)) return fail("기록 번호를 확인해 주세요.");
  const table = legacy ? "leave_legacy_refresh" : "leave_weekend_work";
  const { data: row, error } = await admin.from(table).select("*").eq("id", id).maybeSingle();
  if (error) return fail("근무 기록을 읽지 못했습니다.", 500);
  if (!row || !isLeaveStaffId(row.user_id)) {
    return fail("수정할 기록을 찾지 못했습니다.", 404);
  }
  if (!legacy && row.status !== "done") return fail(pendingMessage, 409);
  const conflict = () => fail("다른 사람이 먼저 수정했습니다. 대장을 다시 불러와 주세요.", 409);
  if (body.version !== version(row)) return conflict();
  const before = weekendValues(row, legacy);
  const values = body.values as WeekendValues;
  const today = kstToday();
  const invalid = validateWeekend(values, false, legacy ? before : undefined, today);
  if (invalid) return fail(invalid);
  if (values.date && values.date !== before.date && !isWeekend(values.date)) {
    const year = Number(values.date.slice(0, 4));
    const holidays = await loadLedgerHolidays(admin, year, year);
    if (holidays.error) return fail("근무일을 확인하지 못했습니다.", 500);
    if (!holidays.data.some(day => day.holiday_on === values.date)) return fail("공휴일, 전사 휴무일 또는 토·일만 근무일로 지정할 수 있습니다.");
  }
  const changes = weekendChanges(before, values);
  if (!changes.length) return fail("바뀐 칸이 없습니다.");
  const warning = refreshWarning(before, values);
  if (warning && body.confirmed !== true) return fail(warning);
  const patch: Record<string, unknown> = {};
  const columns = {
    projectId: "project_id", date: "work_on", reported: "hours", recognized: "recognized_hours",
    refresh: "refresh_days", place: legacy ? "place" : "work_place", note: "work_note",
    starts: "valid_from", ends: legacy ? "valid_to" : "expires_on"
  };
  for (const change of changes) patch[columns[change.key]] = change.after;
  if ("project_id" in patch) {
    if (!values.projectId) return fail("프로젝트를 선택해 주세요.");
    const project = await admin.from("hub_projects").select("id, code, name").eq("id", values.projectId).maybeSingle();
    if (project.error || !project.data) return fail("프로젝트를 다시 선택해 주세요.");
    patch.project = projectLabel(project.data);
  }
  if (legacy && values.date !== before.date) patch.year = Number(values.date?.slice(0, 4));
  // 보고 시간만 고쳐도 기존의 묵시적 인정 시간은 유지한다.
  if (!legacy && values.recognized !== values.reported && row.recognized_hours == null) {
    patch.recognized_hours = values.recognized;
  }
  if (!legacy && row.status === "done" && row.refresh_days == null && changes.some(c => c.key === "recognized" || c.key === "date")) {
    patch.refresh_days = values.refresh;
  }
  if (!legacy && values.date && values.starts && values.date !== before.date) patch.valid_from = values.starts;
  if (!legacy && values.date && values.starts === addDays(values.date, 1) && !Object.hasOwn(row, "valid_from")) delete patch.valid_from;
  for (const [key, column] of Object.entries(columns)) {
    if (column in patch && !Object.hasOwn(row, column)) {
      return fail(`${changes.find(c => c.key === key)?.label ?? "해당 항목"} 저장 칸이 아직 준비되지 않았습니다.`, 422);
    }
  }
  if (Object.hasOwn(row, "updated_at")) patch.updated_at = new Date().toISOString();
  try {
    const log = await admin.from("leave_weekend_edit_log").insert({
      actor_id: user.id, source_table: table, record_id: id, employee_id: row.user_id, changes
    });
    if (log.error) {
      if (["42P01", "PGRST205"].includes(log.error.code)) {
        return fail("수정 기록 표가 아직 없어 저장할 수 없습니다. 관리자에게 문의하세요", 409);
      }
      return fail("수정 기록을 저장하지 못했습니다.", 500);
    }
  } catch {
    return fail("수정 기록을 저장하지 못했습니다.", 500);
  }
  let update = admin.from(table).update(patch).eq("id", id);
  for (const field of guardedFields) {
    if (!Object.hasOwn(row, field)) continue;
    if (row.updated_at && !["updated_at", "user_id", ...approvalFields].includes(field)) continue;
    update = row[field] == null ? update.is(field, null) : update.eq(field, row[field]);
  }
  const saved = await update.select("id").maybeSingle();
  if (saved.error?.code === "23505") return fail("같은 날의 근무 기록이 이미 있습니다.", 409);
  if (saved.error) return fail("휴일근무 기록을 저장하지 못했습니다.", 500);
  if (!saved.data) return conflict();
  if (row.status === "done" && changes.some(c => ["refresh", "date", "starts", "ends"].includes(c.key))) {
    const warning = await weekendCarryWarning(admin, row.user_id, [row.work_on, values.date].sort()[0], today);
    if (warning) return NextResponse.json({ ok: true, warning });
  }
  return NextResponse.json({ ok: true });
}
