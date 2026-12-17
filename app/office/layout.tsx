"use client";

import "@/components/office/office.css";
import type { ReactNode } from "react";
import { PortalAuthChecking } from "@/components/portal/portal-auth-checking";
import { PortalHeader } from "@/components/portal/portal-header";
import { signOutAndRedirectToLogin } from "@/lib/auth/logout";
import { useRequirePortalSession } from "@/lib/auth/use-require-portal-session";
import { formatPortalHeaderUserInfo } from "@/lib/portal/profile";

export default function OfficeLayout({ children }: { children: ReactNode }) {
  const { status, profile } = useRequirePortalSession();
  if (status === "checking") return <PortalAuthChecking />;
  return (
    <div className="pt-14 of-bleed">
      <PortalHeader
        userInfoLine={profile ? formatPortalHeaderUserInfo(profile) : "- / - / -"}
        onLogout={() => void signOutAndRedirectToLogin()}
        role={profile?.role}
      />
      {children}
    </div>
  );
}
