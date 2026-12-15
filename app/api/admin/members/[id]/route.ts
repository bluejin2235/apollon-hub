import { validDepartureOrder } from "@/lib/leave/staff-status";
import { validLeaveDate } from "@/lib/leave/edit";
import { NextRequest, NextResponse } from "next/server";
import {
  ROLE_VALUES,
  STATUS_VALUES,
  cleanPhone,
  cleanText,
  jsonError,
  logAdminChange,
  makeTemporaryPassword,
  requireActor
} from "@/lib/org/server";
import type { OrgRole, OrgStatus } from "@/lib/org/types";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

/** 구성원 고치기 (슈퍼관리자): 이름 · 직책 · 휴대폰 · 소속 팀 · 팀 리더 · 역할 · 상태 */
export async function PATCH(request: NextRequest, ctx: Ctx) {
  const auth = await requireActor(request, { superOnly: true });
  if (auth instanceof NextResponse) return auth;
  const { actor, svc } = auth;
  const { id } = await ctx.params;

  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  const profileUpdate: Record<string, unknown> = {};
  const leaveDate = typeof body.leave_date === "string" ? body.leave_date.trim() : "";
  if (body.status === "퇴사") {
    if (!leaveDate) return jsonError("퇴사 처리에는 퇴사일이 필요합니다", 400);
    if (!validLeaveDate(leaveDate)) return jsonError("퇴사일을 확인해 주세요.", 400);
    if ("department" in body) {
      const department = cleanText(body.department, 40);
      if (!department || department === "invalid") return jsonError("부서를 확인해 주세요.", 400);
      profileUpdate.department = department;
    }
  }
  const changed: string[] = [];

  if ("name" in body) {
    const name = cleanText(body.name, 40);
    if (!name || name === "invalid") return jsonError("이름을 1~40자로 입력해 주세요.", 400);
    profileUpdate.name = name;
    changed.push("이름");
  }
  if ("role" in body) {
    if (!ROLE_VALUES.includes(body.role as OrgRole)) return jsonError("역할 값이 올바르지 않습니다.", 400);
    profileUpdate.role = body.role;
    changed.push("역할");
  }
  if ("status" in body) {
    if (!STATUS_VALUES.includes(body.status as OrgStatus)) return jsonError("상태 값이 올바르지 않습니다.", 400);
    profileUpdate.status = body.status;
    changed.push("상태");
  }

  // 자기 자신을 슈퍼관리자에서 내리거나 퇴사시켜 관리자가 0명이 되는 것을 막는다.
  if (id === actor.id && (profileUpdate.role && profileUpdate.role !== "슈퍼관리자" || profileUpdate.status === "퇴사")) {
    const { count } = await svc
      .from("profiles")
      .select("id", { count: "exact", head: true })
      .eq("role", "슈퍼관리자")
      .neq("status", "퇴사")
      .neq("id", actor.id);
    if (!count) return jsonError("슈퍼관리자가 한 명도 남지 않게 바꿀 수 없습니다.", 400);
  }

  let teamName: string | null = null;
  const extUpdate: Record<string, unknown> = {};
  if ("org_unit_id" in body) {
    const unitId = body.org_unit_id ? String(body.org_unit_id) : null;
    if (unitId) {
      const unit = await svc.from("org_units").select("id, name").eq("id", unitId).maybeSingle();
      if (unit.error || !unit.data) return jsonError("선택한 소속을 찾을 수 없습니다.", 400);
      teamName = unit.data.name as string;
      profileUpdate.department = teamName; // 옛 「부서」 글자 칸도 팀 이름으로 맞춘다
    }
    extUpdate.org_unit_id = unitId;
    changed.push("소속");
  }
  if ("job_title" in body) {
    const title = cleanText(body.job_title, 40);
    if (title === "invalid") return jsonError("직책은 40자 이하로 입력해 주세요.", 400);
    extUpdate.job_title = title;
    changed.push("직책");
  }
  if ("is_unit_leader" in body) {
    extUpdate.is_unit_leader = body.is_unit_leader === true;
    changed.push("팀 리더");
  }

  if (profileUpdate.status === "퇴사") {
    const staff = await svc.from("leave_staff").select("hire_date").eq("user_id", id).maybeSingle();
    if (staff.error || !staff.data) return jsonError("퇴사일을 저장할 직원 정보를 확인해 주세요.", 409);
    if (!validDepartureOrder(staff.data.hire_date, leaveDate)) return jsonError("퇴사일은 입사일 이후여야 합니다.", 400);
    if ("phone" in body || "phone_public" in body) {
      const phone = cleanPhone(body.phone);
      if (phone === "invalid") return jsonError("휴대폰 번호를 확인해 주세요.", 400);
      profileUpdate.phone = phone;
      changed.push("휴대폰");
    }
    const saved = await svc.rpc("leave_member_departure_apply", {
      p_id: id, p_leave_date: leaveDate, p_profile: { ...profileUpdate, ...extUpdate }
    });
    if (saved.error || !saved.data) return jsonError("퇴사일과 프로필을 저장하지 못했습니다.", 409);
    changed.push("퇴사일");
  } else if (Object.keys(profileUpdate).length > 0) {
    const res = await svc.from("profiles").update(profileUpdate).eq("id", id);
    if (res.error) return jsonError("저장에 실패했습니다.", 500);
  }
  if (profileUpdate.status !== "퇴사" && Object.keys(extUpdate).length > 0) {
    const res = await svc.from("profiles").update(extUpdate).eq("id", id);
    if (res.error) return jsonError("새 칸(직책·소속·팀 리더)이 아직 준비되지 않았습니다.", 409);
  }

  if (profileUpdate.status !== "퇴사" && ("phone" in body || "phone_public" in body)) {
    const phone = cleanPhone(body.phone);
    if (phone === "invalid") return jsonError("휴대폰 번호는 숫자와 하이픈만, 20자 이하로 입력해 주세요.", 400);
    // 공개 여부는 본인 설정이다. 관리자가 번호만 고칠 때는 그대로 두고, 번호를 비우면 공개도 끈다.
    const contact: Record<string, unknown> = { user_id: id, phone, updated_at: new Date().toISOString() };
    if (!phone) contact.phone_public = false;
    const res = await svc.from("profile_contacts").upsert(contact);
    if (res.error) return jsonError("휴대폰 칸이 아직 준비되지 않았습니다.", 409);
    changed.push("휴대폰");
  }

  const target = await svc.from("profiles").select("name").eq("id", id).maybeSingle();
  await logAdminChange(svc, actor, "구성원 수정", String(target.data?.name ?? id), { 바뀐_항목: changed });
  return NextResponse.json({ ok: true });
}

/** 비밀번호 초기화 · 초대 다시 보내기: 임시 비밀번호를 새로 만들어 관리자 화면에만 보여 준다(메일은 보내지 않는다). */
export async function POST(request: NextRequest, ctx: Ctx) {
  const auth = await requireActor(request, { superOnly: true });
  if (auth instanceof NextResponse) return auth;
  const { actor, svc } = auth;
  const { id } = await ctx.params;
  const body = (await request.json().catch(() => ({}))) as { action?: string };
  if (body.action !== "reset-password" && body.action !== "resend-invite") {
    return jsonError("알 수 없는 요청입니다.", 400);
  }

  const target = await svc.from("profiles").select("name, status").eq("id", id).maybeSingle();
  if (target.error || !target.data) return jsonError("구성원을 찾을 수 없습니다.", 404);
  if (target.data.status === "퇴사") return jsonError("퇴사 처리된 구성원입니다.", 400);

  const temporaryPassword = makeTemporaryPassword();
  const res = await svc.auth.admin.updateUserById(id, { password: temporaryPassword });
  if (res.error) return jsonError("임시 비밀번호를 만들지 못했습니다.", 500);

  await logAdminChange(
    svc,
    actor,
    body.action === "reset-password" ? "비밀번호 초기화" : "초대 다시 보내기",
    String(target.data.name ?? id)
  );
  return NextResponse.json({ ok: true, temporaryPassword });
}
