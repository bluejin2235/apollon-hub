import { NextRequest, NextResponse } from "next/server";
import type { SupabaseClient, User } from "@supabase/supabase-js";
import { LEAVE_DEFAULT_PREVIEW_EMAILS } from "./preview";
import { getApiUser, getServiceSupabase } from "@/lib/auth/get-api-user";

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
  return !!email && leavePreviewEmails().includes(email.trim().toLowerCase());
}

export async function requireLeaveUser(
  request: NextRequest
): Promise<{ user: User; admin: SupabaseClient } | { error: NextResponse }> {
  const user = await getApiUser(request);
  if (!user) return { error: NextResponse.json({ error: "Unauthorized" }, { status: 401 }) };
  if (!isLeavePreviewEmail(user.email)) return { error: NextResponse.json({ error: "Forbidden" }, { status: 403 }) };
  const admin = getServiceSupabase();
  if (!admin) return { error: NextResponse.json({ error: "Server configuration error" }, { status: 500 }) };
  return { user, admin };
}

/** 대표인지: 직급이 「대표」이거나 기본 미리보기 메일(이택진). 서버 API 에서만 쓴다. */
export async function isLeaveCeo(admin: SupabaseClient, user: User): Promise<boolean> {
  const { data } = await admin.from("leave_staff").select("position").eq("user_id", user.id).maybeSingle();
  if (data) return data.position === "대표"; // 직원 표에 있으면 직책이 기준 (직책이 바뀌면 권한도 바뀜)
  return !!user.email && LEAVE_DEFAULT_PREVIEW_EMAILS.includes(user.email.trim().toLowerCase()); // 표가 아직 없을 때만 기본 대표 메일
}

/** 대표 전용 API 문. 일반 문(requireLeaveUser)을 통과한 뒤 대표인지 한 번 더 본다. */
export async function requireLeaveCeo(
  request: NextRequest
): Promise<{ user: User; admin: SupabaseClient } | { error: NextResponse }> {
  const gate = await requireLeaveUser(request);
  if ("error" in gate) return gate;
  if (!(await isLeaveCeo(gate.admin, gate.user))) return { error: NextResponse.json({ error: "Forbidden" }, { status: 403 }) };
  return gate;
}
