"use client";

import { ReactNode } from "react";
import { usePathname } from "next/navigation";
import Link from "next/link";
import { PortalAuthChecking } from "@/components/portal/portal-auth-checking";
import { PortalHeader } from "@/components/portal/portal-header";
import { signOutAndRedirectToLogin } from "@/lib/auth/logout";
import { useRequirePortalSession } from "@/lib/auth/use-require-portal-session";
import { formatPortalHeaderUserInfo } from "@/lib/portal/profile";
import { canAccessLeave } from "@/lib/leave/preview";

export default function LeaveLayout({ children }: { children: ReactNode }) {
  const { status, profile } = useRequirePortalSession();
  const pathname = usePathname();
  if (status === "checking") return <PortalAuthChecking />;
  const userInfoLine = profile ? formatPortalHeaderUserInfo(profile) : "- / - / -";
  // 연차대장 화면은 자체 공통 틀을 사용한다.
  const projects = pathname === "/leave/projects";
  const wide = projects || (pathname ?? "").startsWith("/leave/annual");
  const Frame = projects ? "div" : "main";
  const guardedLedger = pathname === "/leave/annual" || pathname === "/leave/annual/sick";
  const representativePage = pathname === "/leave/admin" || pathname === "/leave/annual/inbox";
  const leaveAccess = representativePage ? canAccessLeave(profile, "production") : canAccessLeave(profile);
  return (
    <div className={projects ? "project-portal min-h-screen bg-slate-50" : "min-h-screen bg-slate-50"}>
      <PortalHeader userInfoLine={userInfoLine} onLogout={() => void signOutAndRedirectToLogin()} role={profile?.role} />
      <Frame className={wide ? "pt-14" : "mx-auto max-w-5xl px-4 pb-16 pt-20 sm:px-6"}>
        {/* 오픈 전 미리보기: 대상이 아니면 화면 자체를 보이지 않는다 (데이터는 서버 API 가 따로 막는다) */}
        {profile && !projects && !guardedLedger && pathname !== "/leave/annual/rules" && !leaveAccess ? (
          <div className="space-y-2">
            <p className="text-sm text-slate-500">{representativePage ? "대표만 볼 수 있는 화면입니다." : "연차대장은 준비 중입니다."}</p>
            <Link className="text-sm underline" href="/leave/annual/rules">연차 규정</Link>
          </div>
        ) : (
          children
        )}
      </Frame>
    </div>
  );
}
