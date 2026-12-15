"use client";

import type { ReactNode } from "react";
import { PortalAuthChecking } from "@/components/portal/portal-auth-checking";
import { PortalHeader } from "@/components/portal/portal-header";
import { signOutAndRedirectToLogin } from "@/lib/auth/logout";
import { useRequirePortalSession } from "@/lib/auth/use-require-portal-session";
import { formatPortalHeaderUserInfo } from "@/lib/portal/profile";
import "./projects.css";

export default function ProjectsLayout({ children }: { children: ReactNode }) {
  const { status, profile } = useRequirePortalSession();
  if (status === "checking") return <PortalAuthChecking />;
  return (
    <div className="pm-portal">
      <link rel="stylesheet" href="https://cdn.jsdelivr.net/gh/orioncactus/pretendard@v1.3.9/dist/web/static/pretendard.css" />
      <PortalHeader
        userInfoLine={profile ? formatPortalHeaderUserInfo(profile) : "- / - / -"}
        onLogout={() => void signOutAndRedirectToLogin()}
        role={profile?.role}
      />
      <div className="pm-shell">
        <main>{children}</main>
      </div>
    </div>
  );
}
