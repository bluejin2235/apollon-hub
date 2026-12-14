import { NextRequest, NextResponse } from "next/server";
import { requireLeaveCeo } from "@/lib/leave/access";
import { isMissingLeaveColumn } from "@/lib/leave/ledger-db";
import { nameMap } from "@/lib/leave/names";

export const runtime = "nodejs";

export async function GET(request: NextRequest) {
  const gate = await requireLeaveCeo(request);
  if ("error" in gate) return gate.error;
  const { data, error } = await gate.admin.from("leave_staff")
    .select("*").is("leave_date", null);
  if (error) return NextResponse.json({ error: "직원 목록을 불러오지 못했습니다." }, { status: 500 });
  const names = await nameMap(gate.admin, data.map((row) => String(row.user_id)));
  const staff = data.map((row) => ({
    id: String(row.user_id), name: names.get(String(row.user_id)) ?? "",
    dept: row.dept, position: row.position, gender: row.gender ?? null, partLeaderId: row.part_leader_id ?? null
  })).sort((a, b) => a.name.localeCompare(b.name, "ko"));
  return NextResponse.json({ staff, partLeaderAvailable: data.some((row) => Object.hasOwn(row, "part_leader_id")) }, { headers: { "Cache-Control": "private, no-store" } });
}

export async function PATCH(request: NextRequest) {
  const gate = await requireLeaveCeo(request);
  if ("error" in gate) return gate.error;
  const body = await request.json().catch(() => null);
  const id = body?.userId;
  const gender = body?.gender;
  const partLeader = body?.partLeaderId;
  const changesPartLeader = partLeader !== undefined;
  const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
  if (typeof id !== "string" || !uuid.test(id) || (changesPartLeader ? partLeader !== null && (typeof partLeader !== "string" || !uuid.test(partLeader) || partLeader.toLowerCase() === id.toLowerCase()) : gender !== "M" && gender !== "F")) {
    return NextResponse.json({ error: "직원과 저장할 값을 확인해 주세요." }, { status: 400 });
  }
  if (changesPartLeader && partLeader) {
    const { data, error } = await gate.admin.from("leave_staff").select("user_id")
      .eq("user_id", partLeader).is("leave_date", null).maybeSingle();
    if (error) return NextResponse.json({ error: "파트장을 확인하지 못했습니다." }, { status: 500 });
    if (!data) return NextResponse.json({ error: "재직 중인 직원을 파트장으로 선택해 주세요." }, { status: 400 });
  }
  const values = changesPartLeader ? { part_leader_id: partLeader } : { gender };
  const { data, error } = await gate.admin.from("leave_staff")
    .update({ ...values, updated_at: new Date().toISOString() })
    .eq("user_id", id).is("leave_date", null).select("user_id").maybeSingle();
  if (isMissingLeaveColumn(error, "part_leader_id")) return NextResponse.json({ error: "파트장 칸이 데이터베이스에 아직 준비되지 않았습니다." }, { status: 409 });
  if (error) return NextResponse.json({ error: "직원 정보를 저장하지 못했습니다." }, { status: 500 });
  if (!data) return NextResponse.json({ error: "재직 중인 직원을 찾지 못했습니다." }, { status: 404 });
  return NextResponse.json({ ok: true });
}
