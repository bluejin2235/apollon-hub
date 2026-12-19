/** 오픈 전 미리보기 대상 (화면 표시용 기본값). 실제 접근 차단은 서버 lib/leave/access.ts 가 한다. */
export const LEAVE_DEFAULT_PREVIEW_EMAILS = ["tjlee@apollonworks.com"];

export function canAccessLeave(
  account: { email?: string | null } | null | undefined,
  deployment = process.env.LEAVE_CLIENT_VERCEL_ENV ?? "",
  allowedEmails = LEAVE_DEFAULT_PREVIEW_EMAILS
): boolean {
  if (!account) return false;
  if (deployment && deployment !== "production") return true;
  const email = account.email?.trim().toLowerCase();
  return !!email && allowedEmails.includes(email);
}

/**
 * 오픈(2026-12-19, 블루진 「직원들도 볼 수 있도록」): 로그인한 계정은 최종 개발 서버와 똑같이 연차대장을 본다.
 * 재직 여부는 서버(lib/leave/access.ts checkLeaveAccess)가 확인한다.
 * 대표 전용 화면·API 는 그대로 canAccessLeave(…, "production") · isLeavePreviewEmail 로 대표 메일만 허용한다.
 */
export function canOpenLeave(account: { email?: string | null } | null | undefined): boolean {
  return !!account;
}
