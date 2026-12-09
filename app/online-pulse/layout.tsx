"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { ReactNode } from "react";
import { BarChart3, FolderKanban, GitCompare, Home, Settings } from "lucide-react";
import { MOBILE_SUBNAV_PADDING, MobileSubNav, type SubNavItem } from "@/components/portal/MobileSubNav";
import { PortalAuthChecking } from "@/components/portal/portal-auth-checking";
import { PortalHeader } from "@/components/portal/portal-header";
import { signOutAndRedirectToLogin } from "@/lib/auth/logout";
import { useRequirePortalSession } from "@/lib/auth/use-require-portal-session";
import { formatPortalHeaderUserInfo } from "@/lib/portal/profile";
import { PulseProvider, usePulse } from "@/lib/online-pulse/client";

type NavItem = { href: string; label: string; icon: typeof Home; match: (p: string) => boolean; adminOnly?: boolean };

const NAV: NavItem[] = [
  { href: "/online-pulse", label: "홈", icon: Home, match: (p) => p === "/online-pulse" },
  { href: "/online-pulse/projects", label: "프로젝트", icon: FolderKanban, match: (p) => p.startsWith("/online-pulse/projects") },
  { href: "/online-pulse/compare", label: "비교", icon: GitCompare, match: (p) => p.startsWith("/online-pulse/compare") },
  { href: "/online-pulse/admin", label: "관리", icon: Settings, match: (p) => p.startsWith("/online-pulse/admin"), adminOnly: true }
];

function Shell({ children }: { children: ReactNode }) {
  const pathname = usePathname() ?? "";
  const { role, forbidden, loading } = usePulse();
  const items = NAV.filter((n) => !n.adminOnly || role === "admin");
  const subItems: SubNavItem[] = items.map((n) => {
    const Icon = n.icon;
    return { href: n.href, label: n.label, icon: <Icon aria-hidden />, isActive: ({ pathname: p }) => n.match(p) };
  });

  return (
    <>
      <aside className="sticky top-14 z-10 hidden h-[calc(100vh-3.5rem)] w-64 shrink-0 overflow-y-auto border-r border-slate-200 bg-slate-50 px-4 py-6 md:block">
        <p className="text-xs font-semibold uppercase tracking-wider text-apollon-600">Online Pulse</p>
        <h2 className="mt-1 flex items-center gap-2 text-lg font-bold text-slate-900">
          <BarChart3 className="h-5 w-5" aria-hidden /> 온라인 반응 (측2)
        </h2>
        <nav className="mt-8 flex flex-col gap-1">
          {items.map((n) => (
            <Link
              key={n.href}
              href={n.href}
              className={`rounded-xl px-3 py-2.5 text-sm font-medium transition ${
                n.match(pathname)
                  ? "bg-apollon-500/15 text-apollon-800 ring-1 ring-apollon-500/40"
                  : "text-slate-600 hover:bg-slate-200/80 hover:text-slate-900"
              }`}
            >
              {n.label}
              {n.adminOnly ? <span className="ml-1 rounded bg-purple-100 px-1.5 py-0.5 text-[10px] text-purple-700">관리자</span> : null}
            </Link>
          ))}
        </nav>
        {!loading && !forbidden ? (
          <p className="mt-8 text-xs text-slate-500">내 역할: {role === "admin" ? "관리자" : "열람자"}</p>
        ) : null}
      </aside>
      <div className="min-h-0 min-w-0 flex-1 overflow-y-auto px-4 pt-8 pb-8 sm:px-6 lg:px-8">
        {forbidden ? (
          <div className="mx-auto max-w-md rounded-xl border border-slate-200 bg-white p-6 text-center text-sm text-slate-600">
            이 화면을 볼 권한이 없습니다. (관리자·중간관리자·멤버만 볼 수 있습니다)
          </div>
        ) : (
          children
        )}
      </div>
      <MobileSubNav items={subItems} />
    </>
  );
}

export default function OnlinePulseLayout({ children }: { children: ReactNode }) {
  const { status, profile } = useRequirePortalSession();
  if (status === "checking") return <PortalAuthChecking />;
  const userInfoLine = profile ? formatPortalHeaderUserInfo(profile) : "- / - / -";
  return (
    <div className="min-h-screen">
      <PortalHeader
        userInfoLine={userInfoLine}
        onLogout={() => void signOutAndRedirectToLogin()}
        role={profile?.role}
      />
      <div className={`flex h-screen w-full pt-14 ${MOBILE_SUBNAV_PADDING}`}>
        <PulseProvider>
          <Shell>{children}</Shell>
        </PulseProvider>
      </div>
    </div>
  );
}
