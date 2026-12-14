import { after, NextRequest, NextResponse } from "next/server";
import { canAccessLeaveOnServer, canManageLeaveProjects, requireLeaveUser } from "@/lib/leave/access";
import { weekendApproval, weekendProjectSv } from "@/lib/leave/weekend-approver";
import { nameMap } from "@/lib/leave/names";
import { isMissingLeaveColumn } from "@/lib/leave/ledger-db";
import { nextProjectCode, projectLabel, PROJECT_TYPES } from "@/components/leave-annual/project-codes";
import { collectLeaveMailTest, isLeaveMailPreview, sendProjectAddedMail } from "@/lib/leave/mail";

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
  if (!manage && !canAccessLeaveOnServer(gate.user)) {
    return NextResponse.json({ error: "프로젝트에 접근할 권한이 없습니다." }, { status: 403 });
  }
  const query = gate.admin
    .from("hub_projects")
    .select("id, code, name, type, status, note, sv_user_id, cd_user_id, sort_no")
    .order("code").order("name").order("id");
  const { data, error } = await (manage ? query : query.neq("status", "종료"));
  if (error) return NextResponse.json({ error: "프로젝트 표를 읽지 못했습니다" }, { status: 500 });
  const ids = (data ?? []).flatMap((p) => [p.sv_user_id, p.cd_user_id]).filter(Boolean).map(String);
  const names = await nameMap(gate.admin, ids);
  const projects = (data ?? []).map((p) => ({
    ...p,
    weekend_approver_name: weekendApproval({ status: "requested", user_id: gate.user.id }, weekendProjectSv(p), names).approverName,
    sv_name: p.sv_user_id ? names.get(String(p.sv_user_id)) ?? "" : "",
    cd_name: p.cd_user_id ? names.get(String(p.cd_user_id)) ?? "" : ""
  }));
  const permissions = manage ? { canManage: await canManageLeaveProjects(gate.admin, gate.user) } : {};
  return NextResponse.json({ projects, types: TYPES, statuses: STATUS, ...permissions });
}

/** 로그인한 직원이 담당자 미지정 상태로 프로젝트를 추가한다. */
export async function POST(request: NextRequest) {
  const gate = await requireLeaveUser(request, "projects");
  if ("error" in gate) return gate.error;
  let b: Record<string, unknown>;
  try {
    b = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "요청 형식이 올바르지 않습니다." }, { status: 400 });
  }
  const year = String(b.year ?? "");
  const typeCode = String(b.typeCode ?? "");
  const name = String(b.name ?? "").trim().slice(0, 120);
  const status = String(b.status ?? "");
  if (!/^[0-9]{2}$/.test(year)) return NextResponse.json({ error: "연도를 골라 주세요." }, { status: 400 });
  if (!name) return NextResponse.json({ error: "프로젝트 이름을 적어 주세요." }, { status: 400 });
  if (!/^[BDRME]$/.test(typeCode)) return NextResponse.json({ error: "유형을 골라 주세요." }, { status: 400 });
  if (!STATUS.includes(status)) return NextResponse.json({ error: "상태를 골라 주세요." }, { status: 400 });
  const args = {
    p_prefix: `A${year}${typeCode}`,
    p_name: name,
    p_type: PROJECT_TYPES[typeCode as keyof typeof PROJECT_TYPES],
    p_status: status,
    p_note: String(b.note ?? "").slice(0, 300) || null,
    p_sv: null,
    p_cd: null
  };
  const created = (code: string) => {
    after(async () => {
      const send = () => sendProjectAddedMail(gate.admin, gate.user.id, { code, name, type: args.p_type });
      try {
        if (isLeaveMailPreview()) await collectLeaveMailTest(send);
        else await send();
      } catch (error) {
        console.error("프로젝트 추가 메일 발송 실패", error);
      }
    });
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
    const code = nextProjectCode(latest.data ? [latest.data.code] : [], year, typeCode);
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
  if (!await canManageLeaveProjects(gate.admin, gate.user)) {
    return { error: NextResponse.json({ error: "대표이사만 수정하거나 삭제할 수 있습니다." }, { status: 403 }) };
  }
  return gate;
}

export async function DELETE(request: NextRequest) {
  const gate = await requireProjectManager(request);
  if ("error" in gate) return gate.error;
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

/** 프로젝트 고치기: 이름·Status·SV·CD·비고 (대표). 코드는 id 로 찾으므로 겹쳐도 안전하다. */
export async function PATCH(request: NextRequest) {
  const gate = await requireProjectManager(request);
  if ("error" in gate) return gate.error;
  let b: Record<string, unknown>;
  try {
    b = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }
  if (!isUuid(b.id)) return NextResponse.json({ error: "id 형식" }, { status: 400 });
  const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
  if (b.name !== undefined) {
    const n = String(b.name).trim().slice(0, 120);
    if (!n) return NextResponse.json({ error: "프로젝트 이름이 비었습니다." }, { status: 400 });
    patch.name = n;
  }
  if (b.status !== undefined) {
    if (!STATUS.includes(String(b.status))) return NextResponse.json({ error: "Status 값" }, { status: 400 });
    patch.status = String(b.status);
  }
  if (b.type !== undefined) {
    if (!TYPES.includes(String(b.type))) return NextResponse.json({ error: "Type 값" }, { status: 400 });
    patch.type = String(b.type);
  }
  if (b.note !== undefined) patch.note = String(b.note).slice(0, 300) || null;
  if (b.svUserId !== undefined) patch.sv_user_id = b.svUserId === null || b.svUserId === "" ? null : isUuid(b.svUserId) ? b.svUserId : undefined;
  if (b.cdUserId !== undefined) patch.cd_user_id = b.cdUserId === null || b.cdUserId === "" ? null : isUuid(b.cdUserId) ? b.cdUserId : undefined;
  if (patch.sv_user_id === undefined && "sv_user_id" in patch) return NextResponse.json({ error: "SV 값" }, { status: 400 });
  if (patch.cd_user_id === undefined && "cd_user_id" in patch) return NextResponse.json({ error: "CD 값" }, { status: 400 });
  const { error } = await gate.admin.from("hub_projects").update(patch).eq("id", b.id);
  if (error) return NextResponse.json({ error: "저장하지 못했습니다" }, { status: 500 });
  return NextResponse.json({ ok: true });
}
