"use client";

import Link from "next/link";
import { useState, type ReactNode } from "react";
import { ChevronDown, ChevronRight, Menu } from "lucide-react";
import { MY_SETTINGS, settingsHref, settingsLabel, type SettingsKey } from "@/lib/settings/nav";

type NavLink = { key?: SettingsKey; label: string; href: string; external?: boolean };
type NavGroup = { title: string; links: NavLink[] };

const ADMIN_GROUPS: NavGroup[] = [
  {
    title: "회사",
    links: [
      { key: "members", label: "구성원 관리", href: settingsHref("members") },
      { key: "company", label: "회사 정보", href: settingsHref("company") },
      { key: "org", label: "조직도 관리", href: settingsHref("org") }
    ]
  },
  {
    title: "서비스",
    links: [
      { key: "services", label: "서비스 관리", href: settingsHref("services") },
      { key: "permissions", label: "서비스 권한", href: settingsHref("permissions") }
    ]
  },
  {
    title: "통계",
    links: [
      { key: "stats-access", label: "접속 통계", href: settingsHref("stats-access") },
      { key: "stats-usage", label: "사용 통계", href: settingsHref("stats-usage") }
    ]
  },
  { title: "LUNA", links: [{ key: "luna", label: "LUNA 관리", href: settingsHref("luna") }] },
  {
    title: "서비스별 관리 ›",
    // 측2 관리 링크는 측2(온라인 트래픽) 화면이 main 에 들어간 뒤에 더한다 (지금은 없는 주소라 뺌).
    links: [{ label: "위키 메뉴 관리", href: "/wiki/menus", external: true }]
  },
  { title: "기록", links: [{ key: "changelog", label: "관리자 변경 기록", href: settingsHref("changelog") }] }
];

const MY_GROUPS: NavGroup[] = [
  {
    title: "내 설정",
    links: MY_SETTINGS.map((item) => ({ key: item.key, label: item.label, href: settingsHref(item.key) }))
  }
];

type Props = { activeKey: SettingsKey; isSuper: boolean; children: ReactNode };

/** 설정 화면 틀: PC = 왼쪽 메뉴 + 오른쪽 화면, 휴대폰 = 맨 위 「메뉴 ▾」 한 줄 */
export function SettingsShell({ activeKey, isSuper, children }: Props) {
  const [mobileOpen, setMobileOpen] = useState(false);
  const showMine = MY_SETTINGS.some((item) => item.key === activeKey);
  const groups = isSuper && !showMine ? ADMIN_GROUPS : MY_GROUPS;

  const nav = (
    <nav aria-label="설정 메뉴" className="space-y-4">
      {groups.map((group) => (
        <div key={group.title}>
          <p className="px-3 pb-1 text-[11px] font-semibold text-slate-400">{group.title}</p>
          {group.links.map((link) => {
            const active = link.key === activeKey;
            return (
              <Link
                key={link.href}
                href={link.href}
                onClick={() => setMobileOpen(false)}
                aria-current={active ? "page" : undefined}
                className={`flex items-center justify-between rounded-lg px-3 py-2 text-sm ${
                  active ? "bg-apollon-50 font-semibold text-apollon-700" : "text-slate-700 hover:bg-slate-50"
                }`}
              >
                {link.label}
                {link.external ? <ChevronRight size={14} className="text-slate-400" /> : null}
              </Link>
            );
          })}
        </div>
      ))}
    </nav>
  );

  return (
    <div className="mx-auto w-full max-w-[1200px] pt-14">
      {/* 휴대폰: 맨 위 한 줄 */}
      <div className="border-b border-slate-200 bg-white md:hidden">
        <button
          type="button"
          onClick={() => setMobileOpen((prev) => !prev)}
          aria-expanded={mobileOpen}
          className="flex w-full items-center gap-2 px-4 py-3 text-left text-sm font-semibold text-slate-900"
        >
          <Menu size={16} />
          <span className="flex-1">{settingsLabel(activeKey)}</span>
          <ChevronDown size={16} className={`text-slate-500 transition ${mobileOpen ? "rotate-180" : ""}`} />
        </button>
        {mobileOpen ? <div className="border-t border-slate-100 px-2 py-3">{nav}</div> : null}
      </div>

      <div className="flex min-h-[calc(100vh-56px)]">
        <aside className="hidden w-[240px] shrink-0 border-r border-slate-200 bg-white px-3 py-6 md:block">{nav}</aside>
        <section className="min-w-0 flex-1 bg-slate-50/60 px-4 py-6 md:px-8 md:py-8">{children}</section>
      </div>
    </div>
  );
}
