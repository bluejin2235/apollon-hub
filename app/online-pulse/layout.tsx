"use client";

import "./pulse-ui.css";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { Shell } from "@/components/online-pulse-ui/base";
import { PortalAuthChecking } from "@/components/portal/portal-auth-checking";
import { PortalHeader } from "@/components/portal/portal-header";
import { signOutAndRedirectToLogin } from "@/lib/auth/logout";
import { useRequirePortalSession } from "@/lib/auth/use-require-portal-session";
import { formatPortalHeaderUserInfo } from "@/lib/portal/profile";
import { PulseProvider, SampleBanner, usePulse } from "@/lib/online-pulse/client";

function PulseShell({ children }: { children: ReactNode }) {
  const pathname = usePathname() ?? "";
  const { file, role, forbidden, source } = usePulse();
  return (
    <Shell pathname={pathname} role={role} today={file?.today}>
      {forbidden ? <p className="card">이 화면을 볼 권한이 없습니다.</p> : <>{file ? <SampleBanner source={source} /> : null}{children}</>}
    </Shell>
  );
}

export default function OnlinePulseLayout({ children }: { children: ReactNode }) {
  const { status, profile } = useRequirePortalSession();
  if (status === "checking") return <PortalAuthChecking />;
  return (
    <div className="pt-14">
      <link rel="stylesheet" href="https://cdn.jsdelivr.net/gh/orioncactus/pretendard@v1.3.9/dist/web/static/pretendard.css" />
      <PortalHeader
        userInfoLine={profile ? formatPortalHeaderUserInfo(profile) : "- / - / -"}
        onLogout={() => void signOutAndRedirectToLogin()}
        role={profile?.role}
      />
      <PulseProvider><PulseShell>{children}</PulseShell></PulseProvider>
    </div>
  );
}
