import { readLeaveBody } from "@/lib/leave/json-body";
import { isLeaveStaffId } from "@/lib/leave/rules";
import { departedIds, departedProfileIds, isActiveStaff } from "@/lib/leave/staff-status";
import { after, NextRequest, NextResponse } from "next/server";
import { isLeaveSuperAdmin, requireLeaveUser } from "@/lib/leave/access";
import { weekendApproval, weekendProjectSv } from "@/lib/leave/weekend-approver";
import { nameMap } from "@/lib/leave/names";
import { isMissingLeaveColumn } from "@/lib/leave/ledger-db";
import { nextProjectCode, projectLabel, PROJECT_TYPES } from "@/components/leave-annual/project-codes";
import { projectPermissions } from "@/lib/leave/project-access";
import { projectChanges, type ProjectFields, type ProjectSnapshot } from "@/lib/leave/project-fields";
import type { SupabaseClient } from "@supabase/supabase-js";
import { sendProjectMail } from "@/lib/leave/mail";

export const runtime = "nodejs";

const STATUS = ["상시", "진행중", "종료", "예정"];
const TYPES: readonly string[] = Object.values(PROJECT_TYPES);
const isUuid = (v: unknown): v is string => typeof v === "string" && /^[0-9a-f-]{36}$/i.test(v);
function isMissingFunction(error: { code: string; message: string }, name: string) {
  if (error.code === "PGRST202") return true;
  return error.code === "42883" &&
    (error.message.startsWith(`function public.${name}(`) || error.message.startsWith(`function ${name}(`));
}

export async function HEAD(request: NextRequest) {
  const gate = await requireLeaveUser(request, "projects");
  return new NextResponse(null, {
    status: "error" in gate ? gate.error.status : 204,
    headers: { "Cache-Control": "private, no-store" }
  });
}

/** 프로젝트 리스트 (코드 · 이름 · Type · Status · SV · CD). 휴일 근무 신청 때 이 목록에서 고른다. */
export async function GET(request: NextRequest) {
  const manage = request.nextUrl.searchParams.get("manage") === "1";
  const gate = await requireLeaveUser(request, "projects");
  if ("error" in gate) return gate.error;
  const query = gate.admin
    .from("hub_projects")
    .select("id, code, name, type, status, note, sv_user_id, cd_user_id, sort_no, updated_at")
    .order("code").order("name").order("id");
  const { data, error } = await (manage ? query : query.neq("status", "종료"));
  if (error) return NextResponse.json({ error: "프로젝트 표를 읽지 못했습니다" }, { status: 500 });
  const ids = (data ?? []).flatMap((p) => [p.sv_user_id, p.cd_user_id]).filter(Boolean).map(String);
  const [names, departed] = await Promise.all([nameMap(gate.admin, ids), departedIds(gate.admin, ids)]);
  const projects = (data ?? []).map((p) => ({
    ...p,
    weekend_approver_name: weekendApproval({ status: "requested", user_id: gate.user.id }, weekendProjectSv(p, departed), names).approverName,
    sv_departed: departed.has(p.sv_user_id),
    cd_departed: departed.has(p.cd_user_id),
    sv_name: p.sv_user_id ? names.get(String(p.sv_user_id)) ?? "" : "",
    cd_name: p.cd_user_id ? names.get(String(p.cd_user_id)) ?? "" : ""
  }));
  if (!manage) return NextResponse.json({ projects, types: TYPES, statuses: STATUS });
  const permissions = await projectPermissions(gate.admin, gate.user);
  const staff: { id: string; name: string }[] = [];
  if (permissions.canManage) {
    const employees = await gate.admin.from("leave_staff").select("user_id, hire_date, leave_date");
    if (employees.error) return NextResponse.json({ error: "담당자를 불러오지 못했습니다." }, { status: 500 });
    const active = employees.data.filter((row) => isLeaveStaffId(row.user_id) && isActiveStaff(row)).map((row) => String(row.user_id));
    const [people, inactive] = await Promise.all([nameMap(gate.admin, active), departedProfileIds(gate.admin, active)]);
    for (const id of active) {
      const name = people.get(id);
      if (name && !inactive.has(id)) staff.push({ id, name });
    }
    staff.sort((a, b) => a.name.localeCompare(b.name, "ko"));
  }
  return NextResponse.json({ projects, types: TYPES, statuses: STATUS, ...permissions, staff });
}

async function checkAssignments(admin: SupabaseClient, fields: Partial<ProjectFields>) {
  const ids = [fields.sv_user_id, fields.cd_user_id].filter((id): id is string => !!id);
  if (!ids.length) return;
  const { data, error } = await admin.from("leave_staff").select("user_id, hire_date, leave_date").in("user_id", ids);
  if (error) return NextResponse.json({ error: "담당자를 확인하지 못했습니다." }, { status: 500 });
  const inactive = await departedProfileIds(admin, ids);
  if (ids.some((id) => inactive.has(id) || !isLeaveStaffId(id) || !data.some((s) => s.user_id === id && isActiveStaff(s)))) {
    return NextResponse.json({ error: "재직 중인 직원을 선택해 주세요." }, { status: 400 });
  }
}

function notify(admin: SupabaseClient, author: string, project: ProjectSnapshot, previous?: ProjectSnapshot, time = Date.now()) {
  after(async () => {
    try {
      await sendProjectMail(admin, author, project, previous, time);
    } catch (error) {
      console.error("프로젝트 공지 메일 발송 실패", error);
    }
  });
}

function assignee(value: unknown) {
  return value == null || value === "" ? null : isUuid(value) ? value.toLowerCase() : undefined;
}

export async function POST(request: NextRequest) {
  const gate = await requireProjectManager(request);
  if ("error" in gate) return gate.error;
  const b = await readLeaveBody(request);
  if (!b) return NextResponse.json({ error: "요청 본문은 객체여야 합니다." }, { status: 400 });
  if (typeof b.name !== "string") return NextResponse.json({ error: "프로젝트 이름을 적어 주세요." }, { status: 400 });
  const year = String(b.year ?? "");
  const typeCode = String(b.typeCode ?? "");
  const name = String(b.name ?? "").trim().slice(0, 120);
  const status = String(b.status ?? "");
  if (!/^20[0-9]{2}$/.test(year)) return NextResponse.json({ error: "연도를 골라 주세요." }, { status: 400 });
  if (!name) return NextResponse.json({ error: "프로젝트 이름을 적어 주세요." }, { status: 400 });
  if (!/^[BDRME]$/.test(typeCode)) return NextResponse.json({ error: "유형을 골라 주세요." }, { status: 400 });
  if (!STATUS.includes(status)) return NextResponse.json({ error: "상태를 골라 주세요." }, { status: 400 });
  const sv = assignee(b.svUserId);
  const cd = assignee(b.cdUserId);
  if (sv === undefined || cd === undefined) return NextResponse.json({ error: "담당자를 다시 골라 주세요." }, { status: 400 });
  const invalid = await checkAssignments(gate.admin, { sv_user_id: sv, cd_user_id: cd });
  if (invalid) return invalid;
  const args = {
    p_prefix: `A${year.slice(-2)}${typeCode}`,
    p_name: name,
    p_type: PROJECT_TYPES[typeCode as keyof typeof PROJECT_TYPES],
    p_status: status,
    p_note: String(b.note ?? "").trim().slice(0, 300) || null,
    p_sv: sv,
    p_cd: cd
  };
  const created = (code: string) => {
    notify(gate.admin, gate.user.id, { code, name, type: args.p_type, status, note: args.p_note, sv_user_id: sv, cd_user_id: cd });
    return NextResponse.json({ ok: true, code }, { status: 201 });
  };
  let useRpc = true;
  for (let attempt = 0; attempt < 4; attempt++) {
    if (useRpc) {
      const result = await gate.admin.rpc("create_leave_project", args);
      if (!result.error) return created(result.data);
      const { code: errorCode } = result.error;
      useRpc = !isMissingFunction(result.error, "create_leave_project");
      if (useRpc) {
        if (errorCode === "23505" || errorCode === "40001" || errorCode === "40P01") continue;
        if (errorCode === "22003") return NextResponse.json({ error: "이 연도와 유형의 프로젝트 번호를 모두 사용했습니다." }, { status: 409 });
        return NextResponse.json({ error: "프로젝트를 저장하지 못했습니다." }, { status: 500 });
      }
    }
    const [latest, order] = await Promise.all([
      gate.admin.from("hub_projects").select("code").filter("code", "match", "^" + args.p_prefix + "[0-9]{2}$")
        .order("code", { ascending: false }).limit(1).maybeSingle(),
      gate.admin.from("hub_projects").select("sort_no").order("sort_no", { ascending: false, nullsFirst: false }).limit(1).maybeSingle()
    ]);
    if (latest.error || order.error) return NextResponse.json({ error: "프로젝트를 읽지 못했습니다." }, { status: 500 });
    const code = nextProjectCode(latest.data ? [latest.data.code] : [], year.slice(-2), typeCode);
    if (!code) return NextResponse.json({ error: "이 연도와 유형의 프로젝트 번호를 모두 사용했습니다." }, { status: 409 });
    const { error } = await gate.admin.from("hub_projects").insert({
      code, name: args.p_name, type: args.p_type, status: args.p_status, note: args.p_note,
      sv_user_id: args.p_sv, cd_user_id: args.p_cd, sort_no: (order.data?.sort_no ?? 0) + 1
    });
    if (!error) return created(code);
    if (error.code === "23505") continue;
    return NextResponse.json({ error: "프로젝트를 저장하지 못했습니다." }, { status: 500 });
  }
  return NextResponse.json({ error: "다른 프로젝트가 동시에 등록됐습니다. 다시 시도해 주세요." }, { status: 409 });
}

async function requireProjectManager(request: NextRequest) {
  const gate = await requireLeaveUser(request, "projects");
  if ("error" in gate) return gate;
  if (!(await projectPermissions(gate.admin, gate.user)).canManage) {
    return { error: NextResponse.json({ error: "프로젝트를 등록하거나 수정할 권한이 없습니다." }, { status: 403 }) };
  }
  return gate;
}

export async function DELETE(request: NextRequest) {
  const gate = await requireLeaveUser(request, "projects");
  if ("error" in gate) return gate.error;
  if (!await isLeaveSuperAdmin(gate.admin, gate.user)) return NextResponse.json({ error: "슈퍼관리자만 삭제할 수 있습니다." }, { status: 403 });
  const id = request.nextUrl.searchParams.get("id");
  if (!isUuid(id)) return NextResponse.json({ error: "프로젝트를 다시 골라 주세요." }, { status: 400 });
  const linked = () => NextResponse.json({ error: "연결된 휴일근무 또는 리프레시 기록이 있습니다. 상태를 종료로 바꿔 주세요." }, { status: 409 });
  const failed = () => NextResponse.json({ error: "프로젝트를 삭제하지 못했습니다." }, { status: 500 });
  const missing = () => NextResponse.json({ error: "프로젝트를 찾을 수 없습니다." }, { status: 404 });
  const { admin } = gate;
  const { data, error } = await admin.rpc("delete_leave_project", { p_id: id });
  if (!error) return data ? NextResponse.json({ ok: true }) : missing();
  if (error.code === "23503") return linked();
  if (!isMissingFunction(error, "delete_leave_project")) return failed();

  const target = await admin.from("hub_projects").select("code, name").eq("id", id).maybeSingle();
  if (target.error) return failed();
  if (!target.data) return missing();
  const labels = [target.data.name, projectLabel(target.data)];
  for (const table of ["leave_weekend_work", "leave_legacy_refresh"]) {
    const ref = await admin.from(table).select("id").eq("project_id", id).limit(1).maybeSingle();
    const noProjectId = isMissingLeaveColumn(ref.error, "project_id");
    if (ref.error && !noProjectId) return failed();
    if (ref.data) return linked();
    for (const label of labels) {
      const legacy = await admin.from(table).select("id").eq("project", label).limit(1).maybeSingle();
      if (legacy.error) return failed();
      if (legacy.data) return linked();
    }
  }
  const deleted = await admin.from("hub_projects").delete().eq("id", id).select("id").maybeSingle();
  if (deleted.error?.code === "23503") return linked();
  if (deleted.error) return failed();
  return deleted.data ? NextResponse.json({ ok: true }) : missing();
}

export async function PATCH(request: NextRequest) {
  const gate = await requireProjectManager(request);
  if ("error" in gate) return gate.error;
  const b = await readLeaveBody(request);
  if (!b) return NextResponse.json({ error: "요청 본문은 객체여야 합니다." }, { status: 400 });
  const bad = (error: string) => NextResponse.json({ error }, { status: 400 });
  if (!isUuid(b?.id)) return bad("프로젝트를 다시 골라 주세요.");
  if (Object.keys(b).some((key) => !["id", "updated_at", "name", "status", "note", "svUserId", "cdUserId"].includes(key))) {
    return bad("코드와 연도, 유형은 변경할 수 없습니다.");
  }
  const version = b.updated_at;
  if (version !== null && typeof version !== "string") return bad("편집 시점의 수정 일시가 필요합니다.");
  const conflict = () => NextResponse.json({ error: "다른 사람이 먼저 수정했습니다. 새로고침 후 다시 하세요" }, { status: 409 });
  const patch: Partial<ProjectFields> = {};
  if (b.name !== undefined) {
    if (typeof b.name !== "string" || !b.name.trim()) return bad("프로젝트 이름을 적어 주세요.");
    patch.name = b.name.trim().slice(0, 120);
  }
  if (b.status !== undefined) {
    if (typeof b.status !== "string" || !STATUS.includes(b.status)) return bad("상태를 골라 주세요.");
    patch.status = b.status;
  }
  if (b.note !== undefined) patch.note = String(b.note ?? "").trim().slice(0, 300) || null;
  if (b.svUserId !== undefined) patch.sv_user_id = assignee(b.svUserId);
  if (b.cdUserId !== undefined) patch.cd_user_id = assignee(b.cdUserId);
  if (Object.values(patch).some((value) => value === undefined)) return bad("담당자를 다시 골라 주세요.");
  const invalid = await checkAssignments(gate.admin, patch);
  if (invalid) return invalid;

  const { admin } = gate;
  const { data: previous, error } = await admin.from("hub_projects")
    .select("code, type, name, status, note, sv_user_id, cd_user_id, updated_at").eq("id", b.id).maybeSingle();
  if (error) return NextResponse.json({ error: "프로젝트를 읽지 못했습니다." }, { status: 500 });
  if (!previous) return NextResponse.json({ error: "프로젝트를 찾을 수 없습니다." }, { status: 404 });
  if (previous.updated_at !== version) return conflict();
  const project = { ...previous, ...patch };
  if (!projectChanges(previous, project, new Map()).length) return bad("변경된 내용이 없습니다.");
  const time = version ? Math.max(Date.now(), Date.parse(version) + 1) : Date.now();
  const update = admin.from("hub_projects").update({ ...patch, updated_at: new Date(time).toISOString() }).eq("id", b.id);
  const guarded = version === null ? update.is("updated_at", null) : update.eq("updated_at", version);
  const saved = await guarded.select("id").maybeSingle();
  if (saved.error) return NextResponse.json({ error: "저장하지 못했습니다." }, { status: 500 });
  if (!saved.data) return conflict();
  notify(admin, gate.user.id, project, previous, time);
  return NextResponse.json({ ok: true });
}
