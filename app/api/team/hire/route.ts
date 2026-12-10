import { NextRequest, NextResponse } from "next/server";
import type { SupabaseClient, User } from "@supabase/supabase-js";
import { getApiUser, getServiceSupabase } from "@/lib/auth/get-api-user";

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
  const { data } = await gate.admin.from("leave_staff").select("user_id, hire_date, leave_date");
  return NextResponse.json({ hires: data ?? [] });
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
