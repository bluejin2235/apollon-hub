import { isActiveStaff, kstToday, validDepartureOrder } from "@/lib/leave/staff-status";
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
import { acceptableJobTitle } from "@/lib/org/job-titles";
import { computeIsLeader } from "@/lib/org/leader-server";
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
    const others = await svc
      .from("profiles")
      .select("id")
      .eq("role", "슈퍼관리자")
      .neq("status", "퇴사")
      .neq("id", actor.id);
    const otherIds = (others.data ?? []).map((row) => String(row.id));
    let remaining = otherIds.length;
    if (otherIds.length) {
      // 퇴사일이 지난 관리자는 남은 관리자로 세지 않는다
      const staff = await svc.from("leave_staff").select("user_id, leave_date").in("user_id", otherIds);
      if (staff.error) return jsonError("재직 정보를 확인하지 못했습니다. 잠시 뒤 다시 시도해 주세요.", 503);
      for (const row of staff.data ?? []) {
        if (!isActiveStaff({ leave_date: row.leave_date as string | null }, kstToday())) remaining -= 1;
      }
    }
    if (remaining <= 0) return jsonError("슈퍼관리자가 한 명도 남지 않게 바꿀 수 없습니다.", 400);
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
    // 직책은 대표 · 이사 · 팀장 · 매니져 중에서 고른다. 지금 저장된 값 그대로(목록 밖 옛 값)는 받는다.
    const storedTitle = await svc.from("profiles").select("job_title").eq("id", id).maybeSingle();
    const stored = storedTitle.error ? null : ((storedTitle.data?.job_title as string | null | undefined) ?? null);
    if (!acceptableJobTitle(title, stored)) return jsonError("직책은 대표 · 이사 · 팀장 · 매니져 중에서 골라 주세요.", 400);
    extUpdate.job_title = title;
    changed.push("직책");
  }
  // 리더는 직책이 곧 리더 (팀 소속+팀장=팀 리더, 파트 소속+이사·팀장=파트 리더). 체크 칸·화면이 보낸 값은 쓰지 않고 서버가 계산한다.
  if ("job_title" in body || "org_unit_id" in body) {
    const leader = await computeIsLeader(svc, id, {
      title: "job_title" in body ? (extUpdate.job_title as string | null) : undefined,
      unitId: "org_unit_id" in body ? (extUpdate.org_unit_id as string | null) : undefined
    });
    if (leader !== null) {
      extUpdate.is_unit_leader = leader;
      changed.push("리더");
    }
  }

  if (profileUpdate.status === "퇴사") {
    const staff = await svc.from("leave_staff").select("hire_date").eq("user_id", id).maybeSingle();
    if (staff.error) return jsonError("직원 정보를 확인하지 못했습니다. 잠시 뒤 다시 시도해 주세요.", 503);
    if (!staff.data || !staff.data.hire_date) return jsonError("입사일을 먼저 넣어 주세요.", 400);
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
    if (saved.error || !saved.data) {
      const reason = saved.error?.message ?? "";
      if (reason.includes("입사일")) return jsonError("입사일을 먼저 넣어 주세요. 입사일이 퇴사일보다 앞서야 합니다.", 400);
      return jsonError("퇴사일과 프로필을 저장하지 못했습니다.", 409);
    }
    changed.push("퇴사일");
  } else {
    // 부분 저장 금지: 쓰기 전에 휴대폰 값과 휴대폰 칸 준비 여부를 먼저 확인하고,
    // 프로필 칸은 한 번에(이름·역할·상태 + 직책·소속·팀 리더) 저장한다. 새 칸이 없으면 아무것도 저장하지 않는다.
    const wantsPhone = "phone" in body || "phone_public" in body;
    const phone = wantsPhone ? cleanPhone(body.phone) : null;
    if (wantsPhone) {
      if (phone === "invalid") return jsonError("휴대폰 번호는 숫자와 하이픈만, 20자 이하로 입력해 주세요.", 400);
      const probe = await svc.from("profile_contacts").select("user_id, phone, phone_public, updated_at").limit(1);
      if (probe.error) return jsonError("휴대폰 칸이 아직 준비되지 않았습니다. 아무것도 저장하지 않았습니다.", 409);
    }
    const merged = { ...profileUpdate, ...extUpdate };
    if (Object.keys(merged).length > 0) {
      const res = await svc.from("profiles").update(merged).eq("id", id);
      if (res.error) {
        return Object.keys(extUpdate).length > 0
          ? jsonError("새 칸(직책·소속·팀 리더)이 아직 준비되지 않았습니다. 아무것도 저장하지 않았습니다.", 409)
          : jsonError("저장에 실패했습니다.", 500);
      }
    }
    if (wantsPhone) {
      // 휴대폰 번호는 모두 공개가 기본이다 (2026-12-16 블루진). 슈퍼관리자가 phone_public:false 를 보낼 때만 숨기고, 번호를 비우면 공개도 끈다.
      const contact: Record<string, unknown> = { user_id: id, phone, updated_at: new Date().toISOString() };
      contact.phone_public = Boolean(phone) && body.phone_public !== false;
      const saved = await svc.from("profile_contacts").upsert(contact);
      if (saved.error) return jsonError("휴대폰을 저장하지 못했습니다. 다른 항목은 저장되었습니다.", 500);
      changed.push("휴대폰");
    }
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
  const staffRow = await svc.from("leave_staff").select("leave_date").eq("user_id", id).maybeSingle();
  if (staffRow.error) return jsonError("재직 정보를 확인하지 못했습니다. 잠시 뒤 다시 시도해 주세요.", 503);
  if (staffRow.data && !isActiveStaff({ leave_date: staffRow.data.leave_date as string | null }, kstToday())) {
    return jsonError("퇴사 처리된 구성원입니다.", 400);
  }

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
