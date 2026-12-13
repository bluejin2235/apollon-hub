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
