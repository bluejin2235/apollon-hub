import { createHash, timingSafeEqual } from "crypto";
import { NextRequest, NextResponse } from "next/server";
import type { SupabaseClient, User } from "@supabase/supabase-js";
import { getApiUser, getServiceSupabase } from "@/lib/auth/get-api-user";

/** 「사무실」은 대표 계정만 본다 (블루진 2026-12-17). 서버에서 로그인 메일 + 직원표 직책 「대표」로 검사한다 (화면 숨김만으로 끝내지 않음). */
const DEFAULT_VIEWERS = ["tjlee@apollonworks.com"];

export function officeViewerEmails(): string[] {
  const env = process.env.OFFICE_VIEWER_EMAILS;
  return (env ? env.split(",") : DEFAULT_VIEWERS).map((e) => e.trim().toLowerCase()).filter(Boolean);
}

export async function isOfficeViewer(admin: SupabaseClient, user: User): Promise<boolean> {
  if (user.is_anonymous) return false;
  const email = user.email?.trim().toLowerCase();
  if (!email || !officeViewerEmails().includes(email)) return false;
  // 직원표에서 직책이 「대표」로 확인될 때만. 표에 없거나 조회가 실패하면 아님.
  const { data, error } = await admin.from("leave_staff").select("position").eq("user_id", user.id).maybeSingle();
  return !error && data?.position === "대표";
}

export async function requireOfficeViewer(
  request: NextRequest
): Promise<{ user: User; admin: SupabaseClient } | { error: NextResponse }> {
  const user = await getApiUser(request);
  if (!user) return { error: NextResponse.json({ error: "로그인이 필요합니다." }, { status: 401 }) };
  const admin = getServiceSupabase();
  if (!admin) return { error: NextResponse.json({ error: "서버 연결 설정을 확인해 주세요." }, { status: 500 }) };
  if (!(await isOfficeViewer(admin, user))) return { error: NextResponse.json({ error: "Forbidden" }, { status: 403 }) };
  return { user, admin };
}

const sha = (v: string) => createHash("sha256").update(v).digest();

/** 회사 PC 프로그램 전용: Authorization: Bearer OFFICE_INGEST_TOKEN (상수 시간 비교, 24자 미만이면 거부) */
export function requireOfficeIngestToken(request: NextRequest): { error: NextResponse } | { admin: SupabaseClient } {
  const expected = process.env.OFFICE_INGEST_TOKEN;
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
