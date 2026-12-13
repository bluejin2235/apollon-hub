import { NextRequest, NextResponse } from "next/server";
import { requireLeaveCeo } from "@/lib/leave/access";
import { nameMap } from "@/lib/leave/names";

export const runtime = "nodejs";

export async function GET(request: NextRequest) {
  const gate = await requireLeaveCeo(request);
  if ("error" in gate) return gate.error;
  const { data, error } = await gate.admin.from("leave_staff")
    .select("user_id, dept, position, gender").is("leave_date", null);
  if (error) return NextResponse.json({ error: "직원 목록을 불러오지 못했습니다." }, { status: 500 });
  const names = await nameMap(gate.admin, data.map((row) => String(row.user_id)));
  const staff = data.map((row) => ({
    id: String(row.user_id), name: names.get(String(row.user_id)) ?? "",
    dept: row.dept, position: row.position, gender: row.gender
  })).sort((a, b) => a.name.localeCompare(b.name, "ko"));
  return NextResponse.json({ staff }, { headers: { "Cache-Control": "private, no-store" } });
}

export async function PATCH(request: NextRequest) {
  const gate = await requireLeaveCeo(request);
  if ("error" in gate) return gate.error;
  const body = await request.json().catch(() => null);
  const id = body?.userId;
  const gender = body?.gender;
  if (typeof id !== "string" || !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id) || (gender !== "M" && gender !== "F")) {
    return NextResponse.json({ error: "직원과 성별을 선택해 주세요." }, { status: 400 });
  }
  const { data, error } = await gate.admin.from("leave_staff")
    .update({ gender, updated_at: new Date().toISOString() })
    .eq("user_id", id).is("leave_date", null).select("user_id").maybeSingle();
  if (error) return NextResponse.json({ error: "성별을 저장하지 못했습니다." }, { status: 500 });
  if (!data) return NextResponse.json({ error: "재직 중인 직원을 찾지 못했습니다." }, { status: 404 });
  return NextResponse.json({ ok: true });
}
