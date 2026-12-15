import { NextRequest, NextResponse } from "next/server";
import type { SupabaseClient, User } from "@supabase/supabase-js";
import { getApiUser, getServiceSupabase } from "@/lib/auth/get-api-user";
import { getProfileRole, isWebsiteTesterRole } from "@/lib/auth/website-tester";
import type { PulseRole } from "./types";
import { createHash, timingSafeEqual } from "crypto";

const sha = (v: string) => createHash("sha256").update(v).digest();

export type PulseGate = {
  user: User;
  admin: SupabaseClient;
  role: PulseRole;
  displayName: string;
};

/**
 * 측2 권한 (서버에서만 판정):
 * - 슈퍼관리자 → 관리자 (만들기·종료일 변경·관리 메뉴)
 * - 중간관리자 · 멤버 → 열람자 (보기만)
 * - 홈페이지테스터 · 그 밖 → 접근 불가
 */
export function pulseRoleFromProfileRole(role: string | null | undefined): PulseRole | null {
  const r = String(role ?? "").trim();
  if (r === "슈퍼관리자") return "admin";
  if (r === "중간관리자" || r === "멤버") return "viewer";
  return null;
}

export async function requirePulseUser(
  request: NextRequest,
  opts: { adminOnly?: boolean } = {}
): Promise<PulseGate | { error: NextResponse }> {
  const user = await getApiUser(request);
  if (!user) return { error: NextResponse.json({ error: "허브 인증이 필요합니다." }, { status: 401 }) };
  const admin = getServiceSupabase();
  if (!admin) return { error: NextResponse.json({ error: "서버 연결 설정을 확인해 주세요." }, { status: 500 }) };

  const profileRole = await getProfileRole(admin, user.id);
  if (isWebsiteTesterRole(profileRole)) {
    return { error: NextResponse.json({ error: "측정 자료를 볼 권한이 없습니다." }, { status: 403 }) };
  }
  const role = pulseRoleFromProfileRole(profileRole);
  if (!role) return { error: NextResponse.json({ error: "Forbidden" }, { status: 403 }) };
  if (opts.adminOnly && role !== "admin") {
    return { error: NextResponse.json({ error: "관리자만 할 수 있습니다." }, { status: 403 }) };
  }
  const { data } = await admin.from("profiles").select("name").eq("id", user.id).maybeSingle();
  return { user, admin, role, displayName: String(data?.name ?? "") };
}

export function isIngestToken(request: NextRequest): boolean {
  const expected = process.env.ONLINE_PULSE_INGEST_TOKEN;
  if (!expected || expected.length < 24) return false;
  const header = request.headers.get("authorization") ?? "";
  const got = header.startsWith("Bearer ") ? header.slice(7).trim() : "";
  return timingSafeEqual(sha(got), sha(expected));
}

/** 회사 PC 수집기 전용 — Bearer ONLINE_PULSE_INGEST_TOKEN (상수 시간 비교) */
export function requireIngestToken(request: NextRequest): { error: NextResponse } | { admin: SupabaseClient } {
  const expected = process.env.ONLINE_PULSE_INGEST_TOKEN;
  if (!expected || expected.length < 24) {
    return { error: NextResponse.json({ error: "ingest token not configured" }, { status: 503 }) };
  }
  const header = request.headers.get("authorization") ?? "";
  const got = header.startsWith("Bearer ") ? header.slice(7).trim() : "";
  if (!timingSafeEqual(sha(got), sha(expected))) {
    return { error: NextResponse.json({ error: "Unauthorized" }, { status: 401 }) };
  }
  const admin = getServiceSupabase();
  if (!admin) return { error: NextResponse.json({ error: "Server configuration error" }, { status: 500 }) };
  return { admin };
}
