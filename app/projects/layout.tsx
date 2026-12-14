"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { MobileSubNav } from "@/components/portal/MobileSubNav";
import { PortalAuthChecking } from "@/components/portal/portal-auth-checking";
import { PortalHeader } from "@/components/portal/portal-header";
import { signOutAndRedirectToLogin } from "@/lib/auth/logout";
import { useRequirePortalSession } from "@/lib/auth/use-require-portal-session";
import { formatPortalHeaderUserInfo } from "@/lib/portal/profile";
import { Icon } from "./project-ui";
import "./projects.css";

const menu = { href: "/projects", label: "프로젝트 리스트", icon: <Icon name="list" /> };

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
      <MobileSubNav items={[menu]} />
      <div className="pm-shell">
        <aside className="pm-side">
          <div className="pm-brand">
            <Icon name="tag" />
            <h2>프로젝트 관리</h2>
          </div>
          <nav className="pm-nav" aria-label="프로젝트 관리">
            <Link href={menu.href} aria-current="page">{menu.icon}{menu.label}</Link>
          </nav>
        </aside>
        <main>{children}</main>
      </div>
    </div>
  );
}
