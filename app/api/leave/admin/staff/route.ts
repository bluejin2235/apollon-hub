import { validLeaveDate } from "@/lib/leave/edit";
import { isLeaveStaffId } from "@/lib/leave/rules";
import { departedProfileIds, isActiveStaff, activeStaffFilter, kstToday, validDepartureOrder } from "@/lib/leave/staff-status";
import { NextRequest, NextResponse } from "next/server";
import { requireLeaveCeo } from "@/lib/leave/access";
import { isMissingLeaveColumn } from "@/lib/leave/ledger-db";
import { nameMap } from "@/lib/leave/names";

export const runtime = "nodejs";

export async function GET(request: NextRequest) {
  const gate = await requireLeaveCeo(request);
  if ("error" in gate) return gate.error;
  const columns = "user_id, dept, position, hire_date, leave_date, gender";
  const result = await gate.admin.from("leave_staff").select("user_id, dept, position, hire_date, leave_date, gender, part_leader_id");
  const partLeaderAvailable = !isMissingLeaveColumn(result.error, "part_leader_id");
  const { data, error } = partLeaderAvailable ? result : await gate.admin.from("leave_staff").select(columns);
  if (error) return NextResponse.json({ error: "직원 목록을 불러오지 못했습니다." }, { status: 500 });
  const rows = data.filter((row) => isLeaveStaffId(row.user_id));
  const names = await nameMap(gate.admin, rows.map((row) => String(row.user_id)));
  const departed = await departedProfileIds(gate.admin, rows.map(row => row.user_id));
  const today = kstToday();
  const staff = rows.map((row) => ({
    id: String(row.user_id), name: names.get(String(row.user_id)) ?? "",
    hireDate: row.hire_date, leaveDate: row.leave_date, departed: departed.has(row.user_id),
    active: !departed.has(row.user_id) && isActiveStaff(row, today),
    dept: row.dept, position: row.position, gender: row.gender ?? null, partLeaderId: "part_leader_id" in row ? row.part_leader_id ?? null : null
  })).sort((a, b) => a.name.localeCompare(b.name, "ko"));
  return NextResponse.json({ staff, partLeaderAvailable }, { headers: { "Cache-Control": "private, no-store" } });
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
  if (typeof id !== "string" || !uuid.test(id) || !isLeaveStaffId(id.toLowerCase())) {
    return NextResponse.json({ error: "직원을 확인해 주세요." }, { status: 400 });
  }
  const departed = (await departedProfileIds(gate.admin, [id])).has(id.toLowerCase());
  if (body.leaveDate !== undefined) {
    const date = body.leaveDate;
    if (departed && !date) return NextResponse.json({ error: "퇴사 상태에서는 퇴사일이 필요합니다." }, { status: 400 });
    if (date !== null && (typeof date !== "string" || !validLeaveDate(date))) {
      return NextResponse.json({ error: "올바른 퇴사일을 입력해 주세요." }, { status: 400 });
    }
    const { data: person, error } = await gate.admin.from("leave_staff").select("hire_date").eq("user_id", id).maybeSingle();
    if (error || !person) return NextResponse.json({ error: "직원을 확인하지 못했습니다." }, { status: error ? 500 : 404 });
    if (date && !validDepartureOrder(person.hire_date, date)) {
      return NextResponse.json({ error: "입사일 이후의 퇴사일을 입력해 주세요." }, { status: 400 });
    }
    const update = gate.admin.from("leave_staff").update({ leave_date: date, updated_at: new Date().toISOString() }).eq("user_id", id);
    const saved = await (date ? update.eq("hire_date", person.hire_date) : update).select("user_id").maybeSingle();
    if (saved.error || !saved.data) return NextResponse.json({ error: "퇴사일을 저장하지 못했습니다. 직원 정보를 다시 확인해 주세요." }, { status: 409 });
    return NextResponse.json({ ok: true, active: !departed && isActiveStaff({ ...person, leave_date: date }) });
  }
  if (departed) return NextResponse.json({ error: "퇴사한 직원입니다." }, { status: 400 });
  if (changesPartLeader ? partLeader !== null && (typeof partLeader !== "string" || !uuid.test(partLeader) || !isLeaveStaffId(partLeader.toLowerCase()) || partLeader.toLowerCase() === id.toLowerCase()) : gender !== "M" && gender !== "F") {
    return NextResponse.json({ error: "직원과 저장할 값을 확인해 주세요." }, { status: 400 });
  }
  if (changesPartLeader && partLeader) {
    const { data, error } = await gate.admin.from("leave_staff").select("user_id")
      .eq("user_id", partLeader).or(activeStaffFilter()).maybeSingle();
    if (error) return NextResponse.json({ error: "파트장을 확인하지 못했습니다." }, { status: 500 });
    if (!data || (await departedProfileIds(gate.admin, [partLeader])).has(partLeader.toLowerCase())) return NextResponse.json({ error: "재직 중인 직원을 파트장으로 선택해 주세요." }, { status: 400 });
  }
  const values = changesPartLeader ? { part_leader_id: partLeader } : { gender };
  const { data, error } = await gate.admin.from("leave_staff")
    .update({ ...values, updated_at: new Date().toISOString() })
    .eq("user_id", id).or(activeStaffFilter()).select("user_id").maybeSingle();
  if (isMissingLeaveColumn(error, "part_leader_id")) return NextResponse.json({ error: "파트장 칸이 데이터베이스에 아직 준비되지 않았습니다." }, { status: 409 });
  if (error) return NextResponse.json({ error: "직원 정보를 저장하지 못했습니다." }, { status: 500 });
  if (!data) return NextResponse.json({ error: "재직 중인 직원을 찾지 못했습니다." }, { status: 404 });
  return NextResponse.json({ ok: true });
}
