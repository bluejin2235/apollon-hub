import { departedIds } from "@/lib/leave/staff-status";
import { isLeaveStaffId } from "@/lib/leave/rules";
import { NextRequest, NextResponse } from "next/server";
import { projectLabel } from "@/components/leave-annual/project-codes";
import { requireLeaveUser } from "@/lib/leave/access";
import { LEAVE_PAGE_SIZE, leaveYearPage } from "@/lib/leave/annual";
import { addDays, refreshDaysForHours, refreshExpiresOn } from "@/lib/leave/calc";
import { isMissingLeaveColumn, loadLeaveProjectLabels } from "@/lib/leave/ledger-db";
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
  const gate = await requireLeaveUser(request, "ledger");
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
    const currentKeys = new Set(current.filter((row) => row.status === "done").map((row) =>
      refreshRecordKey(row.user_id, row.work_on, row.expires_on ?? null, row.refresh_days == null ? null : Number(row.refresh_days))
    ));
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
    return NextResponse.json({
      hasMore: merged.length > range.offset + LEAVE_PAGE_SIZE,
      rows: page.map(({ row, legacy }) => {
        const project = (!row.project_id && oldLabels.get(row.project)) || projectFor(row);
        if (legacy) {
          const entry = legacyRefreshRow(row, project);
          return {
            id: "legacy-" + row.id, userId: row.user_id ?? null, departed: departed.has(row.user_id), name: names.get(row.user_id) || row.person_name || "이름 미등록",
            project: entry.project, date: entry.workOn, reported: entry.hours, recognized: null, refresh: entry.days,
            place: entry.place, note: entry.workNote, starts: entry.validFrom, ends: entry.validTo
          };
        }
        const recognized = row.status === "done" ? row.recognized_hours ?? row.hours ?? null : null;
        const refresh = row.status !== "done" ? null : row.refresh_days != null
          ? Number(row.refresh_days)
          : recognized == null ? null : refreshDaysForHours(Number(recognized), row.work_on);
        return {
          id: row.id, userId: row.user_id, departed: departed.has(row.user_id), name: names.get(row.user_id) || "이름 미등록",
          project,
          date: row.work_on, reported: row.hours, recognized, refresh, pending: row.status === "reported",
          place: row.work_place ?? null, note: row.work_note,
          starts: refresh ? addDays(row.work_on, 1) : null,
          ends: refresh ? row.expires_on ?? refreshExpiresOn(row.work_on) : null
        };
      })
    }, { headers: { "Cache-Control": "private, no-store" } });
  } catch {
    return failed();
  }
}
