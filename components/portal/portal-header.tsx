"use client";

import Link from "next/link";
import Image from "next/image";
import { useEffect, useMemo, useState } from "react";
import { Network } from "lucide-react";
import { HubNotifications } from "@/components/portal/hub-notifications";
import { OrgPanel } from "@/components/org/org-panel";
import { PortalStatsTracker } from "@/components/portal/portal-stats-tracker";
import { UserMenu } from "@/components/portal/user-menu";
import { useOrgDirectory } from "@/lib/org/use-directory";
import { APP_TITLE } from "@/lib/portal/app-title";
import { supabase } from "@/lib/supabase/client";

export type PortalHeaderProps = {
  /** `이름 / 부서 / 권한` 한 줄 (이름과 권한을 여기서 뽑는다) */
  userInfoLine: string;
  onLogout: () => void;
  /** Hub page uses a non-link title; shells link back to `/hub` */
  hubTitleVariant?: "link" | "text";
  /** Logo and title link target (default `/hub`) */
  homeHref?: string;
  maxWidthClass?: string;
  zIndexClass?: string;
  /** 호출부 호환용. 설정은 이제 얼굴 펼침 메뉴 안에 있다. */
  showSettingsLink?: boolean;
  showHubNotifications?: boolean;
  role?: string;
};

const headerBar = "fixed top-0 left-0 right-0 z-50 w-full border-b border-slate-200 bg-white";

function LogoMark() {
  return (
    <Image src="/logo.png" alt="Apollon Logo" width={28} height={28} className="shrink-0" aria-hidden />
  );
}

/** 상단 B안: 오른쪽 = [조직도] [알림] [얼굴 + 이름 ▾]. 설정 · 로그아웃은 얼굴 펼침 안. */
export function PortalHeader({
  userInfoLine,
  onLogout,
  hubTitleVariant = "link",
  homeHref = "/hub",
  maxWidthClass = "max-w-7xl",
  zIndexClass = "z-50",
  showHubNotifications = true,
  role
}: PortalHeaderProps) {
  const [orgOpen, setOrgOpen] = useState(false);
  const [viewerId, setViewerId] = useState<string | null>(null);
  const [photoUrl, setPhotoUrl] = useState<string | null>(null);
  const [email, setEmail] = useState<string | null>(null);
  const { directory, loading, error } = useOrgDirectory(orgOpen);

  const parts = useMemo(() => userInfoLine.split(" / "), [userInfoLine]);
  const name = parts[0] && parts[0] !== "-" ? parts[0] : "";
  const roleLabel = role ?? (parts.length >= 3 ? parts[parts.length - 1] : "");
  const isSuper = roleLabel === "슈퍼관리자";

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const {
        data: { session }
      } = await supabase.auth.getSession();
      const id = session?.user?.id;
      if (!id || cancelled) return;
      setViewerId(id);
      setEmail(session?.user?.email ?? null);
      // 사진 칸이 아직 없으면 오류가 나므로 조용히 넘어간다.
      const { data, error: photoError } = await supabase.from("profiles").select("photo_url").eq("id", id).maybeSingle();
      if (!cancelled && !photoError) setPhotoUrl((data?.photo_url as string | null | undefined) ?? null);
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const title = (
    <span className="text-base font-bold uppercase tracking-wide text-gray-900 sm:text-[0.95rem]">{APP_TITLE}</span>
  );

  return (
    <header className={`${headerBar} ${zIndexClass}`}>
      <PortalStatsTracker />
      <div className={`mx-auto flex h-14 w-full ${maxWidthClass} items-center justify-between gap-4 px-4 sm:px-6`}>
        <div className="flex min-w-0 items-center gap-3">
          <Link href={homeHref} className="shrink-0" aria-label="허브로 이동">
            <LogoMark />
          </Link>
          {hubTitleVariant === "link" ? (
            <Link href={homeHref} className="hidden min-w-0 shrink truncate text-gray-900 hover:text-gray-700 sm:block">
              {title}
            </Link>
          ) : (
            <p className="hidden min-w-0 shrink truncate text-gray-900 sm:block">{title}</p>
          )}
        </div>

        <div className="flex min-w-0 shrink-0 items-center gap-2 sm:gap-3">
          <button
            type="button"
            onClick={() => setOrgOpen((prev) => !prev)}
            aria-label="조직도"
            title="조직도"
            aria-pressed={orgOpen}
            className={`flex h-9 w-9 items-center justify-center rounded-lg border text-gray-900 transition hover:bg-slate-50 ${
              orgOpen ? "border-apollon-400 bg-apollon-50" : "border-slate-300 hover:border-slate-400"
            }`}
          >
            <Network className="h-5 w-5" strokeWidth={1.75} />
          </button>

          {showHubNotifications ? <HubNotifications /> : null}

          <UserMenu name={name} email={email} photoUrl={photoUrl} isSuper={isSuper} onLogout={onLogout} />
        </div>
      </div>

      <OrgPanel
        open={orgOpen}
        onClose={() => setOrgOpen(false)}
        directory={directory}
        loading={loading}
        error={error}
        viewerId={viewerId}
      />
    </header>
  );
}
