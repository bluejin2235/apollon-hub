import { NextRequest, NextResponse } from "next/server";
import type { SupabaseClient, User } from "@supabase/supabase-js";
import { getApiUser, getServiceSupabase } from "@/lib/auth/get-api-user";

import { ensureAutoBirthday } from "@/lib/leave/birthday-auto";
import { validLeaveDate } from "@/lib/leave/edit";
import { kstToday } from "@/lib/leave/ledger-db";

export const runtime = "nodejs";
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** 슈퍼관리자만. 입사일·퇴사일은 연차대장의 직원 표(leave_staff) 한 곳에만 저장한다 (설정 > 팀원 관리 화면에서 입력). */
async function requireSuperAdmin(request: NextRequest): Promise<{ user: User; admin: SupabaseClient } | { error: NextResponse }> {
  const user = await getApiUser(request);
  if (!user) return { error: NextResponse.json({ error: "Unauthorized" }, { status: 401 }) };
  const admin = getServiceSupabase();
  if (!admin) return { error: NextResponse.json({ error: "Server configuration error" }, { status: 500 }) };
  const { data } = await admin.from("profiles").select("role").eq("id", user.id).maybeSingle();
  if (data?.role !== "슈퍼관리자") return { error: NextResponse.json({ error: "Forbidden" }, { status: 403 }) };
  return { user, admin };
}

/** 팀원별 입사일·퇴사일 목록 */
export async function GET(request: NextRequest) {
  const gate = await requireSuperAdmin(request);
  if ("error" in gate) return gate.error;
  const { data } = await gate.admin.from("leave_staff").select("user_id, hire_date, leave_date, birthday_month, birthday_day, birth_date, employee_no");
  return NextResponse.json({ hires: data ?? [] });
}

/** 생년월일(양력)·사번 저장. 생일(월·일)은 생년월일에서 맞춰 넣는다. 월·일만 보내는 옛 방식도 받는다. 생일 반차 규칙이 이 값을 쓴다. */
export async function PATCH(request: NextRequest) {
  const gate = await requireSuperAdmin(request);
  if ("error" in gate) return gate.error;
  let b: Record<string, unknown>;
  try {
    b = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }
  const userId = String(b.userId ?? "");
  if (b.birthDate !== undefined || b.employeeNo !== undefined) {
    if (!/^[0-9a-f-]{36}$/i.test(userId)) return NextResponse.json({ error: "직원 값" }, { status: 400 });
    const birth = b.birthDate ? String(b.birthDate) : null;
    if (birth !== null && !validLeaveDate(birth)) return NextResponse.json({ error: "생년월일 형식(예: 1990-04-01)" }, { status: 400 });
    const emp = b.employeeNo ? String(b.employeeNo).trim().slice(0, 20) : null;
    const { data: ex } = await gate.admin.from("leave_staff").select("user_id").eq("user_id", userId).maybeSingle();
    if (!ex) return NextResponse.json({ error: "입사일을 먼저 저장해 주세요." }, { status: 400 });
    const { error: e2 } = await gate.admin
      .from("leave_staff")
      .update({
        ...(b.birthDate !== undefined ? { birth_date: birth, birthday_month: birth ? +birth.slice(5, 7) : null, birthday_day: birth ? +birth.slice(8, 10) : null } : {}),
        ...(b.employeeNo !== undefined ? { employee_no: emp } : {}),
        updated_at: new Date().toISOString()
      })
      .eq("user_id", userId);
    if (e2) return NextResponse.json({ error: "저장하지 못했습니다" }, { status: 500 });
    if (birth) await ensureAutoBirthday(gate.admin, userId, kstToday()).catch(() => console.error("생일 반차 지연 등록 실패"));
    return NextResponse.json({ ok: true });
  }
  const month = b.month === null || b.month === "" ? null : Number(b.month);
  const day = b.day === null || b.day === "" ? null : Number(b.day);
  if (!/^[0-9a-f-]{36}$/i.test(userId)) return NextResponse.json({ error: "직원 값" }, { status: 400 });
  if ((month === null) !== (day === null)) return NextResponse.json({ error: "월과 일을 함께 입력해 주세요." }, { status: 400 });
  if (month !== null && day !== null) {
    if (!Number.isInteger(month) || !Number.isInteger(day) || month < 1 || month > 12 || day < 1 || day > new Date(Date.UTC(2024, month, 0)).getUTCDate()) {
      return NextResponse.json({ error: "생일 월·일이 올바르지 않습니다." }, { status: 400 });
    }
  }
  const { data: existing } = await gate.admin.from("leave_staff").select("*").eq("user_id", userId).maybeSingle();
  if (!existing) return NextResponse.json({ error: "입사일을 먼저 저장해 주세요." }, { status: 400 });
  const { error } = await gate.admin.from("leave_staff").update({ birthday_month: month, birthday_day: day, ...(month === null && existing.birth_date ? { birth_date: null } : {}), updated_at: new Date().toISOString() }).eq("user_id", userId);
  if (error) return NextResponse.json({ error: "저장하지 못했습니다" }, { status: 500 });
  if (month !== null) await ensureAutoBirthday(gate.admin, userId, kstToday()).catch(() => console.error("생일 반차 지연 등록 실패"));
  return NextResponse.json({ ok: true });
}

/** 입사일(+퇴사일) 저장. 빈 퇴사일은 재직. 표에 없던 직원은 새로 만든다. */
export async function PUT(request: NextRequest) {
  const gate = await requireSuperAdmin(request);
  if ("error" in gate) return gate.error;
  let b: Record<string, unknown>;
  try {
    b = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }
  const userId = String(b.userId ?? "");
  const hireDate = String(b.hireDate ?? "");
  const leaveDate = b.leaveDate ? String(b.leaveDate) : null;
  if (!/^[0-9a-f-]{36}$/i.test(userId)) return NextResponse.json({ error: "직원 값" }, { status: 400 });
  if (!DATE_RE.test(hireDate) || Number.isNaN(Date.parse(hireDate))) return NextResponse.json({ error: "입사일 형식(예: 2024-04-11)" }, { status: 400 });
  if (leaveDate !== null && (!DATE_RE.test(leaveDate) || Number.isNaN(Date.parse(leaveDate)))) return NextResponse.json({ error: "퇴사일 형식" }, { status: 400 });
  if (leaveDate !== null && leaveDate < hireDate) return NextResponse.json({ error: "퇴사일이 입사일보다 빠릅니다." }, { status: 400 });

  const { data: prof } = await gate.admin.from("profiles").select("id, department").eq("id", userId).maybeSingle();
  if (!prof) return NextResponse.json({ error: "계정을 찾지 못했습니다." }, { status: 404 });
  const { data: existing } = await gate.admin.from("leave_staff").select("user_id").eq("user_id", userId).maybeSingle();
  const { error } = existing
    ? await gate.admin.from("leave_staff").update({ hire_date: hireDate, leave_date: leaveDate, updated_at: new Date().toISOString() }).eq("user_id", userId)
    : await gate.admin.from("leave_staff").insert({ user_id: userId, hire_date: hireDate, leave_date: leaveDate, dept: prof.department ?? null });
  if (error) return NextResponse.json({ error: "저장하지 못했습니다" }, { status: 500 });
  return NextResponse.json({ ok: true });
}
