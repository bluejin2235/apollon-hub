import { NextRequest, NextResponse } from "next/server";
import { requireLeaveCeo, requireLeaveUser } from "@/lib/leave/access";
import { nameMap } from "@/lib/leave/names";

export const runtime = "nodejs";

const STATUS = ["상시", "진행중", "종료", "예정"];
const TYPES = ["상용_B2B", "비상용_사업개발 및 제안", "비상용_R&D", "비상용_마케팅/홍보", "비상용_기타"];
const CODE_RE = /^[A-Z0-9]{6}$/;
const isUuid = (v: unknown): v is string => typeof v === "string" && /^[0-9a-f-]{36}$/i.test(v);

/** 프로젝트 리스트 (코드 · 이름 · Type · Status · SV · CD). 휴일 근무 신청 때 이 목록에서 고른다. */
export async function GET(request: NextRequest) {
  const gate = await requireLeaveUser(request);
  if ("error" in gate) return gate.error;
  const { data, error } = await gate.admin
    .from("hub_projects")
    .select("id, code, name, type, status, note, sv_user_id, cd_user_id, sort_no")
    .order("sort_no", { ascending: true });
  if (error) return NextResponse.json({ error: "프로젝트 표를 읽지 못했습니다" }, { status: 500 });
  const ids = (data ?? []).flatMap((p) => [p.sv_user_id, p.cd_user_id]).filter(Boolean).map(String);
  const names = await nameMap(gate.admin, ids);
  const projects = (data ?? []).map((p) => ({
    ...p,
    sv_name: p.sv_user_id ? names.get(String(p.sv_user_id)) ?? "" : "",
    cd_name: p.cd_user_id ? names.get(String(p.cd_user_id)) ?? "" : ""
  }));
  return NextResponse.json({ projects, types: TYPES, statuses: STATUS });
}

/** 프로젝트 추가 (대표) */
export async function POST(request: NextRequest) {
  const gate = await requireLeaveCeo(request);
  if ("error" in gate) return gate.error;
  let b: Record<string, unknown>;
  try {
    b = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }
  const code = String(b.code ?? "").trim().toUpperCase();
  const name = String(b.name ?? "").trim().slice(0, 120);
  const type = String(b.type ?? "");
  const status = String(b.status ?? "");
  if (!CODE_RE.test(code)) return NextResponse.json({ error: "코드는 6자리(예: A27B01)입니다." }, { status: 400 });
  if (!name) return NextResponse.json({ error: "프로젝트 이름을 적어 주세요." }, { status: 400 });
  if (!TYPES.includes(type)) return NextResponse.json({ error: "Type 을 골라 주세요." }, { status: 400 });
  if (!STATUS.includes(status)) return NextResponse.json({ error: "Status 를 골라 주세요." }, { status: 400 });
  const { data: last } = await gate.admin.from("hub_projects").select("sort_no").order("sort_no", { ascending: false }).limit(1);
  const sortNo = Number(last?.[0]?.sort_no ?? 0) + 1;
  const { error } = await gate.admin.from("hub_projects").insert({
    code, name, type, status, note: String(b.note ?? "").slice(0, 300) || null,
    sv_user_id: isUuid(b.svUserId) ? b.svUserId : null, cd_user_id: isUuid(b.cdUserId) ? b.cdUserId : null, sort_no: sortNo
  });
  if (error) return NextResponse.json({ error: "저장하지 못했습니다" }, { status: 500 });
  return NextResponse.json({ ok: true });
}

/** 프로젝트 고치기: 이름·Status·SV·CD·비고 (대표). 코드는 id 로 찾으므로 겹쳐도 안전하다. */
export async function PATCH(request: NextRequest) {
  const gate = await requireLeaveCeo(request);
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
