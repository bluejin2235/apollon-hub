import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import { NextRequest, NextResponse } from "next/server";
import { getApiUser, getServiceSupabase } from "@/lib/auth/get-api-user";
import { isActiveStaff, kstToday } from "@/lib/leave/staff-status";
import type { OrgDirectory, OrgMember, OrgRole, OrgStatus, OrgUnit } from "@/lib/org/types";

export type OrgActor = { id: string; name: string; email: string; role: OrgRole };

export const ROLE_VALUES: OrgRole[] = ["슈퍼관리자", "중간관리자", "멤버"];
export const STATUS_VALUES: OrgStatus[] = ["근무", "휴직", "퇴사"];

export function jsonError(message: string, status: number) {
  return NextResponse.json({ error: message }, { status });
}

/** 로그인 확인 + 내 프로필(권한) 읽기. 실패하면 바로 돌려줄 응답을 준다. */
export async function requireActor(
  request: NextRequest,
  options: { superOnly?: boolean } = {}
): Promise<{ actor: OrgActor; svc: SupabaseClient } | NextResponse> {
  const user = await getApiUser(request);
  if (!user) return jsonError("로그인이 필요합니다.", 401);
  const svc = getServiceSupabase();
  if (!svc) return jsonError("서버 설정이 누락되었습니다.", 500);

  const { data, error } = await svc
    .from("profiles")
    .select("id, name, email, role, status")
    .eq("id", user.id)
    .maybeSingle();
  if (error || !data || data.status === "퇴사") return jsonError("프로필을 찾을 수 없습니다.", 403);
  // 퇴사일이 지난 사람도 막는다 (화면 접근은 미들웨어가, 토큰으로 오는 접근은 여기서)
  const staff = await svc.from("leave_staff").select("leave_date").eq("user_id", user.id).maybeSingle();
  if (staff.error) return jsonError("재직 정보를 확인하지 못했습니다. 잠시 뒤 다시 시도해 주세요.", 503);
  if (staff.data && !isActiveStaff({ leave_date: staff.data.leave_date as string | null }, kstToday())) {
    return jsonError("프로필을 찾을 수 없습니다.", 403);
  }

  const actor: OrgActor = {
    id: data.id as string,
    name: (data.name as string) ?? "",
    email: (data.email as string) ?? "",
    role: data.role as OrgRole
  };
  if (options.superOnly && actor.role !== "슈퍼관리자") {
    return jsonError("슈퍼관리자만 할 수 있습니다.", 403);
  }
  return { actor, svc };
}

/** 관리자 변경 기록. 표가 아직 없으면 조용히 넘어간다(기록 실패가 변경을 막지 않게). */
export async function logAdminChange(
  svc: SupabaseClient,
  actor: OrgActor,
  action: string,
  target: string,
  detail?: Record<string, unknown>
) {
  try {
    await svc.from("admin_change_log").insert({
      actor_id: actor.id,
      actor_name: actor.name,
      action,
      target,
      detail: detail ?? null
    });
  } catch (error) {
    console.warn("[org] admin_change_log insert skipped", error);
  }
}

const BASE_COLUMNS = "id, name, email, department, role, status";
const EXT_COLUMNS = `${BASE_COLUMNS}, job_title, photo_url, org_unit_id, is_unit_leader`;

type RawProfile = Record<string, unknown>;

function toMember(row: RawProfile, contact: { phone: string | null; phone_public: boolean } | undefined, viewer: OrgActor, adminView: boolean): OrgMember {
  const id = String(row.id);
  const canSeePhone = Boolean(contact?.phone) && (contact?.phone_public || id === viewer.id || (adminView && viewer.role === "슈퍼관리자"));
  return {
    id,
    name: String(row.name ?? ""),
    email: String(row.email ?? ""),
    department: String(row.department ?? ""),
    role: row.role as OrgRole,
    status: row.status as OrgStatus,
    job_title: (row.job_title as string | null | undefined) ?? null,
    photo_url: (row.photo_url as string | null | undefined) ?? null,
    org_unit_id: (row.org_unit_id as string | null | undefined) ?? null,
    is_unit_leader: Boolean(row.is_unit_leader),
    phone: canSeePhone ? (contact?.phone ?? null) : null,
    phone_public: Boolean(contact?.phone_public)
  };
}

/** 조직도 · 구성원 목록. 새 칸·표가 아직 없으면 있는 것만으로 돌려준다. */
export async function loadDirectory(svc: SupabaseClient, viewer: OrgActor, adminView = false): Promise<OrgDirectory> {
  let orgReady = true;

  let profiles: RawProfile[] = [];
  const ext = await svc.from("profiles").select(EXT_COLUMNS).order("created_at", { ascending: true });
  if (ext.error) {
    orgReady = false;
    const base = await svc.from("profiles").select(BASE_COLUMNS).order("created_at", { ascending: true });
    profiles = (base.data ?? []) as unknown as RawProfile[];
  } else {
    profiles = (ext.data ?? []) as unknown as RawProfile[];
  }

  let units: OrgUnit[] = [];
  const unitRes = await svc.from("org_units").select("id, parent_id, name, sort").order("sort", { ascending: true });
  if (unitRes.error) {
    orgReady = false;
  } else {
    units = (unitRes.data ?? []) as OrgUnit[];
  }

  const contacts = new Map<string, { phone: string | null; phone_public: boolean }>();
  const contactRes = await svc.from("profile_contacts").select("user_id, phone, phone_public");
  if (!contactRes.error) {
    for (const row of contactRes.data ?? []) {
      contacts.set(row.user_id as string, {
        phone: (row.phone as string | null) ?? null,
        phone_public: Boolean(row.phone_public)
      });
    }
  }

  let company = { name: "아폴론이머시브웍스", logo_url: null as string | null };
  const companyRes = await svc.from("company_info").select("name, logo_url").eq("id", 1).maybeSingle();
  if (!companyRes.error && companyRes.data) {
    company = {
      name: (companyRes.data.name as string) || company.name,
      logo_url: (companyRes.data.logo_url as string | null) ?? null
    };
  }

  // 연차대장 13번과 같은 칸: 퇴사일이 지난 사람은 조직도에서 뺀다.
  const gone = new Set<string>();
  const staffRes = await svc.from("leave_staff").select("user_id, leave_date");
  if (!staffRes.error) {
    const today = kstToday();
    for (const row of staffRes.data ?? []) {
      if (!isActiveStaff({ leave_date: (row.leave_date as string | null) ?? null }, today)) gone.add(String(row.user_id));
    }
  }
  const members = profiles.map((row) => ({ ...toMember(row, contacts.get(String(row.id)), viewer, adminView), departed: gone.has(String(row.id)) }));
  return { units, members, orgReady, company };
}

/** 전화번호 정리: 숫자·하이픈·+·공백만, 최대 20자. 비우면 null. */
export function cleanPhone(value: unknown): string | null | "invalid" {
  if (value === null || value === undefined) return null;
  const text = String(value).trim();
  if (!text) return null;
  if (text.length > 20 || !/^[0-9+\-\s()]+$/.test(text)) return "invalid";
  return text;
}

export function cleanText(value: unknown, max: number): string | null | "invalid" {
  if (value === null || value === undefined) return null;
  const text = String(value).trim();
  if (!text) return null;
  if (text.length > max) return "invalid";
  return text;
}

export function makeTemporaryPassword(length = 12): string {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$";
  const bytes = new Uint32Array(length);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (value) => chars[value % chars.length]).join("");
}
