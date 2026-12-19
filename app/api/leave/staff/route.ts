import { departedProfileIds, isActiveStaff } from "@/lib/leave/staff-status";
import { isLeaveStaffId } from "@/lib/leave/rules";
import { NextRequest, NextResponse } from "next/server";
import { requireLeaveUser } from "@/lib/leave/access";
import { nameMap } from "@/lib/leave/names";

export const runtime = "nodejs";

/** 직원 목록 (이름·소속·직급) — 대신 신청 때 고르는 용도. 연차 숫자·사유는 주지 않는다. */
export async function GET(request: NextRequest) {
  const gate = await requireLeaveUser(request);
  if ("error" in gate) return gate.error;
  const { data } = await gate.admin.from("leave_staff").select("user_id, dept, position, hire_date, leave_date");
  const active = (data ?? []).filter((s) => isActiveStaff(s) && isLeaveStaffId(s.user_id));
  const ids = active.map((s) => String(s.user_id));
  const [names, inactive] = await Promise.all([nameMap(gate.admin, ids), departedProfileIds(gate.admin, ids)]);
  const staff = active.filter((s) => !inactive.has(String(s.user_id)))
    .map((s) => ({ id: String(s.user_id), name: names.get(String(s.user_id)) ?? "", dept: s.dept ?? null, position: s.position ?? null }))
    .sort((a, b) => a.name.localeCompare(b.name, "ko"));
  return NextResponse.json({ staff });
}
