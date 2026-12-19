"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { ChevronDown } from "lucide-react";
import { Avatar } from "@/components/org/avatar";
import { ADMIN_FIRST, ADMIN_OTHERS, MY_SETTINGS, settingsHref, type SettingsKey } from "@/lib/settings/nav";

type Props = {
  name: string;
  email?: string | null;
  photoUrl: string | null;
  isSuper: boolean;
  onLogout: () => void;
};

type IconName = SettingsKey | "others" | "chevron" | "logout";

/** 프로필 메뉴 A안 아이콘 (Tabler 선 모양, 22팀 확정 부품 그대로) */
const ICON_PATHS: Partial<Record<IconName, ReactNode>> = {
  profile: (
    <>
      <circle cx="12" cy="7" r="4" />
      <path d="M6 21v-2a4 4 0 0 1 4-4h4a4 4 0 0 1 4 4v2" />
    </>
  ),
  myluna: <path d="M12 3c.132 0 .263 0 .393 0a7.5 7.5 0 0 0 7.92 12.446a9 9 0 1 1-8.313-12.454z" />,
  notifications: (
    <>
      <path d="M10 5a2 2 0 1 1 4 0a7 7 0 0 1 4 6v3a4 4 0 0 0 2 3h-16a4 4 0 0 0 2-3v-3a7 7 0 0 1 4-6" />
      <path d="M9 17v1a3 3 0 0 0 6 0v-1" />
    </>
  ),
  security: (
    <>
      <path d="M11.46 20.846a12 12 0 0 1-7.96-14.846a12 12 0 0 0 8.5-3a12 12 0 0 0 8.5 3a12 12 0 0 1-.09 7.06" />
      <path d="M15 19l2 2l4-4" />
    </>
  ),
  integrations: (
    <>
      <path d="M9 15l6-6" />
      <path d="M11 6l.463-.536a5 5 0 0 1 7.071 7.072l-.534.464" />
      <path d="M13 18l-.397.534a5.068 5.068 0 0 1-7.127 0a4.972 4.972 0 0 1 0-7.071l.524-.463" />
    </>
  ),
  loans: (
    <>
      <path d="M14 3v4a1 1 0 0 0 1 1h4" />
      <path d="M17 21h-10a2 2 0 0 1-2-2v-14a2 2 0 0 1 2-2h7l5 5v11a2 2 0 0 1-2 2" />
      <path d="M9 9h1M9 13h6M9 17h6" />
    </>
  ),
  members: (
    <>
      <circle cx="9" cy="7" r="4" />
      <path d="M3 21v-2a4 4 0 0 1 4-4h4a4 4 0 0 1 4 4v2" />
      <path d="M16 3.13a4 4 0 0 1 0 7.75" />
      <path d="M21 21v-2a4 4 0 0 0-3-3.85" />
    </>
  ),
  others: (
    <>
      <rect x="4" y="4" width="6" height="6" rx="1" />
      <rect x="14" y="4" width="6" height="6" rx="1" />
      <rect x="4" y="14" width="6" height="6" rx="1" />
      <rect x="14" y="14" width="6" height="6" rx="1" />
    </>
  ),
  chevron: <path d="M9 6l6 6l-6 6" />,
  logout: (
    <>
      <path d="M14 8v-2a2 2 0 0 0-2-2h-7a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h7a2 2 0 0 0 2-2v-2" />
      <path d="M9 12h12l-3-3" />
      <path d="M18 15l3-3" />
    </>
  )
};

function MenuIcon({ name, className = "" }: { name: IconName; className?: string }) {
  return (
    <svg
      aria-hidden="true"
      width="19"
      height="19"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={`flex-none ${className}`}
    >
      {ICON_PATHS[name]}
    </svg>
  );
}

/** 내 설정 6개를 3개씩 묶는다 (내 정보·나의 루나·알림 설정 / 보안·연동·내 대출 현황) */
const MY_GROUPS = [MY_SETTINGS.slice(0, 3), MY_SETTINGS.slice(3)];

// 확정 그림 그대로 36px 줄 (줄 사이 간격이 없어 누르는 영역을 넓히면 옆 줄과 겹치므로 넓히지 않는다).
// 전역 휴대폰 규칙(버튼 최소 44px)은 메뉴 줄에만 끈다.
const ROW =
  "relative flex !min-h-0 items-center gap-[11px] rounded-[9px] px-2.5 text-sm outline-none focus-visible:ring-2 focus-visible:ring-apollon-400";

/**
 * 상단 오른쪽 「얼굴 ▾」 — 프로필 메뉴 A안 (12-17 블루진 확정).
 * 흰 카드 · 사진·이름·이메일 · 선 아이콘 줄 · 3개씩 묶음 + 구분선 · 빨간 로그아웃.
 * 관리 묶음은 슈퍼관리자만 (권한은 예전 메뉴 그대로).
 */
export function UserMenu({ name, email, photoUrl, isSuper, onLogout }: Props) {
  const rootRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [othersOpen, setOthersOpen] = useState(false);

  useEffect(() => {
    if (!open) return;
    const onDown = (event: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const rowClass = `${ROW} h-9 text-gray-800 hover:bg-[#f3f4f6]`;
  const divider = <div className="mx-0.5 my-1 h-px shrink-0 bg-[#eceef1]" />;
  const close = () => setOpen(false);

  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label="내 메뉴"
        className="flex h-9 items-center gap-1.5 rounded-full border border-slate-300 bg-white py-0.5 pl-0.5 pr-2 hover:border-slate-400 hover:bg-slate-50 sm:pr-3"
      >
        <Avatar name={name} photoUrl={photoUrl} sizeClass="h-8 w-8" textClass="text-xs" />
        <span className="hidden max-w-[7rem] truncate text-sm font-medium text-slate-900 sm:inline">{name || "-"}</span>
        <ChevronDown size={14} className={`text-slate-500 transition ${open ? "rotate-180" : ""}`} />
      </button>

      {open ? (
        <div
          role="menu"
          className={`absolute right-0 top-[calc(100%+8px)] z-[80] flex max-h-[calc(100vh-88px)] w-[min(264px,calc(100vw-24px))] flex-col overflow-y-auto rounded-2xl bg-white p-2 text-gray-800 shadow-[0_10px_30px_rgba(15,23,42,.18),0_0_0_1px_rgba(15,23,42,.06)] ${
            isSuper ? "" : "min-h-[min(400px,calc(100vh-88px))]"
          }`}
        >
          <div className="flex shrink-0 items-center gap-[11px] px-2 pb-[11px] pt-2">
            <div className="flex-none rounded-full shadow-[0_0_0_1px_#e5e7eb]">
              <Avatar name={name} photoUrl={photoUrl} sizeClass="h-10 w-10" textClass="text-base" />
            </div>
            <div className="min-w-0">
              <p className="truncate text-[15px] font-bold leading-tight text-gray-900">{name || "-"}</p>
              {email ? <p className="truncate text-[12.5px] leading-snug text-gray-500">{email}</p> : null}
            </div>
          </div>
          <div className="mx-0.5 mb-1 h-px shrink-0 bg-[#eceef1]" />

          {MY_GROUPS.map((group, index) => (
            <div key={index} className="flex shrink-0 flex-col">
              {index > 0 ? divider : null}
              {group.map((item) => (
                <Link key={item.key} href={settingsHref(item.key)} onClick={close} className={rowClass} role="menuitem">
                  <MenuIcon name={item.key} />
                  <span>{item.label}</span>
                </Link>
              ))}
            </div>
          ))}
          {divider}

          {isSuper ? (
            <>
              <p className="shrink-0 px-2.5 pb-[3px] pt-1.5 text-[11.5px] font-bold text-[#667085]">관리 (슈퍼관리자만)</p>
              <Link
                href={settingsHref(ADMIN_FIRST.key)}
                onClick={close}
                className={`${ROW} h-9 shrink-0 bg-[#eceef2] font-bold text-gray-800 hover:bg-[#e4e7ec]`}
                role="menuitem"
              >
                <MenuIcon name={ADMIN_FIRST.key} />
                <span>{ADMIN_FIRST.label}</span>
              </Link>
              <button
                type="button"
                onClick={() => setOthersOpen((prev) => !prev)}
                aria-expanded={othersOpen}
                className={`${rowClass} w-full shrink-0 text-left`}
              >
                <MenuIcon name="others" />
                <span>그 밖의 관리 {ADMIN_OTHERS.length}개</span>
                <MenuIcon name="chevron" className={`ml-auto text-gray-400 transition ${othersOpen ? "rotate-90" : ""}`} />
              </button>
              {othersOpen
                ? ADMIN_OTHERS.map((item) => (
                    <Link
                      key={item.key}
                      href={settingsHref(item.key)}
                      onClick={close}
                      className={`${rowClass} shrink-0 pl-10`}
                      role="menuitem"
                    >
                      <span>{item.label}</span>
                    </Link>
                  ))
                : null}
              {divider}
            </>
          ) : null}

          <button
            type="button"
            onClick={() => {
              setOpen(false);
              onLogout();
            }}
            className={`${ROW} h-[38px] w-full shrink-0 font-medium text-[#c2183a] hover:bg-rose-50 ${isSuper ? "" : "mt-auto"}`}
            role="menuitem"
          >
            <MenuIcon name="logout" />
            <span>로그아웃</span>
          </button>
        </div>
      ) : null}
    </div>
  );
}
