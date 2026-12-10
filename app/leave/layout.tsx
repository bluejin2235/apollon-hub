"use client";

import { ReactNode } from "react";
import { usePathname } from "next/navigation";
import { PortalAuthChecking } from "@/components/portal/portal-auth-checking";
import { PortalHeader } from "@/components/portal/portal-header";
import { signOutAndRedirectToLogin } from "@/lib/auth/logout";
import { useRequirePortalSession } from "@/lib/auth/use-require-portal-session";
import { formatPortalHeaderUserInfo } from "@/lib/portal/profile";
import { LEAVE_DEFAULT_PREVIEW_EMAILS } from "@/lib/leave/preview";

export default function LeaveLayout({ children }: { children: ReactNode }) {
  const { status, profile } = useRequirePortalSession();
  const pathname = usePathname();
  if (status === "checking") return <PortalAuthChecking />;
  const userInfoLine = profile ? formatPortalHeaderUserInfo(profile) : "- / - / -";
  // 연차·반차 새 화면(/leave/annual)은 왼쪽 메뉴가 있는 넓은 화면이라 폭 제한 없이 머리글 바로 아래부터 채운다
  const wide = (pathname ?? "").startsWith("/leave/annual");
  return (
    <div className="min-h-screen bg-slate-50">
      <PortalHeader userInfoLine={userInfoLine} onLogout={() => void signOutAndRedirectToLogin()} role={profile?.role} />
      <main className={wide ? "pt-14" : "mx-auto max-w-5xl px-4 pb-16 pt-20 sm:px-6"}>
        {/* 오픈 전 미리보기: 대상이 아니면 화면 자체를 보이지 않는다 (데이터는 서버 API 가 따로 막는다) */}
        {profile && !LEAVE_DEFAULT_PREVIEW_EMAILS.includes(String(profile.email ?? "").trim().toLowerCase()) ? (
          <p className="text-sm text-slate-500">연차대장은 준비 중입니다.</p>
        ) : (
          children
        )}
      </main>
    </div>
  );
}
