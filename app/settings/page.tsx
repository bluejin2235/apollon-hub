"use client";

import { Suspense } from "react";
import { useSearchParams } from "next/navigation";
import { PortalAuthChecking } from "@/components/portal/portal-auth-checking";
import { PortalHeader } from "@/components/portal/portal-header";
import { LunaAdminApp } from "@/components/luna-admin/LunaAdminApp";
import { LunaSettingsTab } from "@/components/settings/luna-settings-tab";
import { MyLoansTab } from "@/components/settings/my-loans-tab";
import { MyLunaTab } from "@/components/settings/my-luna-tab";
import { NotificationsTab } from "@/components/settings/notifications-tab";
import { ServiceManagementTab } from "@/components/settings/service-management-tab";
import { ServicePermissionsTab } from "@/components/settings/service-permissions-tab";
import { StatisticsTab } from "@/components/settings/statistics-tab";
import { MembersScreen } from "@/components/settings-v2/members-screen";
import { MyInfoScreen } from "@/components/settings-v2/my-info-screen";
import { OrgAdminScreen } from "@/components/settings-v2/org-admin-screen";
import { SecurityScreen } from "@/components/settings-v2/security-screen";
import { SettingsShell } from "@/components/settings-v2/settings-shell";
import { ChangeLogScreen, CompanyScreen, IntegrationsScreen } from "@/components/settings-v2/small-screens";
import { ScreenTitle } from "@/components/settings-v2/ui";
import { signOutAndRedirectToLogin } from "@/lib/auth/logout";
import { useRequirePortalSession } from "@/lib/auth/use-require-portal-session";
import { formatPortalHeaderUserInfo } from "@/lib/portal/profile";
import { resolveSettingsKey, settingsLabel, type SettingsKey } from "@/lib/settings/nav";

export default function SettingsPage() {
  return (
    <Suspense fallback={<PortalAuthChecking />}>
      <SettingsPageInner />
    </Suspense>
  );
}

function SettingsPageInner() {
  const searchParams = useSearchParams();
  const { status, profile } = useRequirePortalSession({ profileSelect: "id, email, name, department, role" });

  if (status === "checking" || !profile) {
    return <PortalAuthChecking />;
  }

  const handleLogout = () => {
    void signOutAndRedirectToLogin();
  };
  const isSuper = profile.role === "슈퍼관리자";
  const userInfoLine = formatPortalHeaderUserInfo(profile);

  // LUNA 관리자 화면(옛 주소 ?menu=…)은 그대로 둔다.
  if (isSuper && searchParams.get("menu") && searchParams.get("tab") !== "luna") {
    return <LunaAdminApp userInfoLine={userInfoLine} onLogout={handleLogout} role={profile.role} />;
  }

  const legacyLuna = searchParams.get("tab") === "luna" || Boolean(searchParams.get("luna"));
  const key: SettingsKey = legacyLuna && isSuper ? "luna" : resolveSettingsKey(searchParams.get("tab"), isSuper);

  return (
    <main className="min-h-screen bg-white">
      <PortalHeader userInfoLine={userInfoLine} onLogout={handleLogout} role={profile.role} />
      <SettingsShell activeKey={key} isSuper={isSuper}>
        {renderScreen(key, { isSuper, userId: profile.id })}
      </SettingsShell>
    </main>
  );
}

function renderScreen(key: SettingsKey, ctx: { isSuper: boolean; userId: string }) {
  switch (key) {
    case "profile":
      return <MyInfoScreen />;
    case "myluna":
      return (
        <>
          <ScreenTitle>{settingsLabel(key)}</ScreenTitle>
          <MyLunaTab />
        </>
      );
    case "notifications":
      return (
        <>
          <ScreenTitle>{settingsLabel(key)}</ScreenTitle>
          <NotificationsTab />
        </>
      );
    case "security":
      return <SecurityScreen />;
    case "integrations":
      return <IntegrationsScreen isSuper={ctx.isSuper} />;
    case "loans":
      return (
        <>
          <ScreenTitle>{settingsLabel(key)}</ScreenTitle>
          <MyLoansTab userId={ctx.userId} />
        </>
      );
    case "members":
      return <MembersScreen selfId={ctx.userId} />;
    case "company":
      return <CompanyScreen />;
    case "org":
      return <OrgAdminScreen />;
    case "services":
      return (
        <>
          <ScreenTitle>{settingsLabel(key)}</ScreenTitle>
          <ServiceManagementTab canManage={ctx.isSuper} />
        </>
      );
    case "permissions":
      return (
        <>
          <ScreenTitle>{settingsLabel(key)}</ScreenTitle>
          <ServicePermissionsTab canManage={ctx.isSuper} />
        </>
      );
    case "stats-access":
    case "stats-usage":
      return (
        <>
          <ScreenTitle>{settingsLabel(key)}</ScreenTitle>
          <StatisticsTab key={key} canManage={ctx.isSuper} initialSub={key === "stats-usage" ? "usage" : "access"} />
        </>
      );
    case "luna":
      return (
        <>
          <ScreenTitle>LUNA 관리</ScreenTitle>
          <Suspense fallback={<p className="text-sm text-slate-500">불러오는 중…</p>}>
            <LunaSettingsTab />
          </Suspense>
        </>
      );
    case "changelog":
      return <ChangeLogScreen />;
  }
}
