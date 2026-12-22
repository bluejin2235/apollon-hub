import { isSuperAdminUser } from "@/lib/luna/auth";
import { isActiveStaff } from "./staff-status";
import { NextRequest, NextResponse } from "next/server";
import type { SupabaseClient, User } from "@supabase/supabase-js";
import { canAccessLeave, canOpenLeave, LEAVE_DEFAULT_PREVIEW_EMAILS } from "./preview";
import { getApiUser, getServiceSupabase } from "@/lib/auth/get-api-user";
import { getProfileRole, isWebsiteTesterRole } from "@/lib/auth/website-tester";
import { kstToday } from "./ledger-db";
import { isWeekendProjectSv } from "./weekend-approver";
import { isLeaveStaffId, SICK_LEDGER_READER } from "./rules";

/**
 * 오픈 전까지 연차대장은 대표(이택진)만 본다. 서버에서 로그인 메일로 검사한다 (화면 숨김만으로 끝내지 않음).
 * 오픈할 때는 이 목록 대신 역할·직원 기준으로 바꾼다. 환경 변수 LEAVE_PREVIEW_EMAILS(쉼표)로 덮어쓸 수 있다.
 */
const DEFAULT_PREVIEW = LEAVE_DEFAULT_PREVIEW_EMAILS;

export function leavePreviewEmails(): string[] {
  const env = process.env.LEAVE_PREVIEW_EMAILS;
  const list = env ? env.split(",") : DEFAULT_PREVIEW;
  return list.map((e) => e.trim().toLowerCase()).filter(Boolean);
}

export function isLeavePreviewEmail(email: string | null | undefined): boolean {
  return canAccessLeave({ email }, "production", leavePreviewEmails());
}

export function canAccessLeaveOnServer(user: User): boolean {
  // 오픈(12-19): 대표 메일 한정을 풀고 로그인 계정 모두 허용. 재직 여부는 checkLeaveAccess 가 본다.
  return !user.is_anonymous && canOpenLeave(user);
}

type LeaveScope = "weekend-ledger" | "ledger" | "ceo" | "projects" | "weekend-review";

export async function requireLeaveUser(
  request: NextRequest,
  scope?: LeaveScope
): Promise<{ user: User; admin: SupabaseClient } | { error: NextResponse }> {
  const ledger = scope === "ledger" || scope === "weekend-ledger";
  const user = await getApiUser(request);
  // 모든 연차대장 문은 로그인 계정만. 익명 로그인은 어느 scope 에서도 들이지 않는다 (12-19 코덱스 검토 2).
  if (!user || user.is_anonymous) {
    return { error: NextResponse.json({ error: ledger || scope === "projects" ? "로그인이 필요합니다." : "Unauthorized" }, { status: 401 }) };
  }
  const allowed = scope === "projects" || scope === "weekend-review" || (scope === "ceo" ? isLeavePreviewEmail(user.email) : canAccessLeaveOnServer(user));
  if (!allowed && !ledger) return { error: NextResponse.json({ error: "Forbidden" }, { status: 403 }) };
  const admin = getServiceSupabase();
  if (!admin) return { error: NextResponse.json({ error: ledger ? "조회 서비스에 연결하지 못했습니다." : "Server configuration error" }, { status: 500 }) };
  return checkLeaveAccess(admin, user, scope, allowed);
}

export async function checkLeaveAccess(admin: SupabaseClient, user: User, scope: LeaveScope | undefined, allowed: boolean) {
  const [employee, profile] = await Promise.all([
    admin.from("leave_staff").select("hire_date, leave_date").eq("user_id", user.id).maybeSingle(),
    admin.from("profiles").select("status").eq("id", user.id).maybeSingle()
  ]);
  // 직원 표(leave_staff)나 프로필 행이 없으면 재직으로 보지 않는다 (12-19 코덱스 검토 1).
  if (employee.error || profile.error || !employee.data || !profile.data) {
    return { error: NextResponse.json({ error: "재직 여부를 확인해 주세요." }, { status: 403 }) };
  }
  const employment = { ...employee.data, status: profile.data.status };
  if (!isActiveStaff(employment, kstToday())) {
    return { error: NextResponse.json({ error: "재직 여부를 확인해 주세요." }, { status: 403 }) };
  }
  if (scope === "projects" && (!employee.data?.hire_date || !(await isProjectStaff(admin, user.id)))) {
    return { error: NextResponse.json({ error: "프로젝트에 접근할 권한이 없습니다." }, { status: 403 }) };
  }
  if (scope === "weekend-review" && (user.is_anonymous || !(await isLeaveCeo(admin, user)) && !(await isWeekendProjectSv(admin, user.id)))) {
    return { error: NextResponse.json({ error: "메시지함을 사용할 권한이 없습니다." }, { status: 403 }) };
  }
  if (!allowed && !(scope === "weekend-ledger" && await isLeaveSuperAdmin(admin, user)) && !(await isSickLedgerReader(admin, user))) {
    return { error: NextResponse.json({ error: "볼 수 있는 권한이 없습니다." }, { status: 403 }) };
  }
  return { user, admin };
}

/** 기존 조회 대상과 재직 직원에게 본인 내역 조회를 허용한다. */
export async function requireOwnLeaveHistoryUser(request: NextRequest, ledger = false) {
  const gate = await requireLeaveUser(request, ledger ? "ledger" : undefined);
  if ("error" in gate && gate.error.status === 403) return requireLeaveUser(request, "projects");
  return gate;
}

async function isProjectStaff(admin: SupabaseClient, userId: string): Promise<boolean> {
  const role = await getProfileRole(admin, userId);
  return !!role && !isWebsiteTesterRole(role);
}

/** 직원 기초 자료의 이름 연결과 인사 정보가 일치하는 계정만 허용한다. */
export async function isYangJinyoung(admin: SupabaseClient, user: User): Promise<boolean> {
  const reader = SICK_LEDGER_READER;
  const { data: staff, error } = await admin.from("leave_staff").select("user_id")
    .eq("dept", reader.dept).eq("position", reader.position).eq("hire_date", reader.hireDate).maybeSingle();
  if (error || staff?.user_id !== user.id) return false;
  const { data: profile, error: profileError } = await admin.from("profiles").select("id").eq("name", reader.name).maybeSingle();
  return !profileError && profile?.id === user.id;
}

export const isSickLedgerReader = isYangJinyoung;

export async function canReadSickLedger(admin: SupabaseClient, user: User): Promise<boolean> {
  return await isLeaveCeo(admin, user) || await isSickLedgerReader(admin, user);
}

/** 허용된 대표 메일과 직원 표의 대표 직급을 함께 확인한다. */
export async function isLeaveCeo(admin: SupabaseClient, user: User): Promise<boolean> {
  if (user.is_anonymous || !isLeavePreviewEmail(user.email)) return false;
  // 직원 표에서 직책이 「대표」로 확인될 때만 대표다. 표에 없거나 조회가 실패하면 대표가 아니다 (코덱스 검수 1).
  const { data, error } = await admin.from("leave_staff").select("position").eq("user_id", user.id).maybeSingle();
  return !error && !!data && data.position === "대표";
}

export async function isLeaveSuperAdmin(admin: SupabaseClient, user: User) {
  return !user.is_anonymous && isLeaveStaffId(user.id) && await isSuperAdminUser(admin, user);
}

export async function canManageLeaveProjects(admin: SupabaseClient, user: User): Promise<boolean> {
  return isLeaveCeo(admin, user);
}

/** 대표 전용 API 문. 일반 문(requireLeaveUser)을 통과한 뒤 대표인지 한 번 더 본다. */
export async function requireLeaveCeo(
  request: NextRequest
): Promise<{ user: User; admin: SupabaseClient } | { error: NextResponse }> {
  const gate = await requireLeaveUser(request, "ceo");
  if ("error" in gate) return gate;
  if (!(await isLeaveCeo(gate.admin, gate.user))) return { error: NextResponse.json({ error: "Forbidden" }, { status: 403 }) };
  return gate;
}
