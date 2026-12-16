"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { ChevronDown, ChevronRight, LogOut } from "lucide-react";
import { Avatar } from "@/components/org/avatar";
import { ADMIN_FIRST, ADMIN_OTHERS, MY_SETTINGS, settingsHref } from "@/lib/settings/nav";

type Props = {
  name: string;
  photoUrl: string | null;
  isSuper: boolean;
  onLogout: () => void;
};

/** 상단 오른쪽 「얼굴 ▾」 — 누르면 그 자리에서 설정 메뉴가 아래로 펼쳐지고, 로그아웃은 맨 아래 */
export function UserMenu({ name, photoUrl, isSuper, onLogout }: Props) {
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

  const rowClass =
    "flex items-center justify-between gap-3 rounded-lg px-3 py-2 text-sm text-slate-800 hover:bg-slate-50";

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
          className="absolute right-0 top-[calc(100%+8px)] z-[80] max-h-[calc(100vh-88px)] w-[min(300px,calc(100vw-24px))] overflow-y-auto rounded-2xl border border-slate-200 bg-white p-2 shadow-xl"
        >
          <p className="px-3 pb-1 pt-2 text-[11px] font-semibold text-slate-400">내 설정</p>
          {MY_SETTINGS.map((item) => (
            <Link key={item.key} href={settingsHref(item.key)} onClick={() => setOpen(false)} className={rowClass} role="menuitem">
              <span>{item.label}</span>
              {item.hint ? <span className="text-[11px] text-slate-400">{item.hint}</span> : null}
            </Link>
          ))}

          {isSuper ? (
            <>
              <div className="my-2 border-t border-slate-100" />
              <p className="px-3 pb-1 pt-1 text-[11px] font-semibold text-slate-400">관리 (슈퍼관리자만)</p>
              <Link
                href={settingsHref(ADMIN_FIRST.key)}
                onClick={() => setOpen(false)}
                className={`${rowClass} bg-apollon-50 font-semibold text-apollon-700`}
                role="menuitem"
              >
                <span>{ADMIN_FIRST.label}</span>
                <span className="text-[11px] font-normal text-slate-400">{ADMIN_FIRST.hint}</span>
              </Link>
              <button
                type="button"
                onClick={() => setOthersOpen((prev) => !prev)}
                aria-expanded={othersOpen}
                className={`${rowClass} w-full`}
              >
                <span>그 밖의 관리 {ADMIN_OTHERS.length}개</span>
                <span className="flex items-center gap-1 text-[11px] text-slate-400">
                  눌러서 펼침
                  <ChevronRight size={12} className={`transition ${othersOpen ? "rotate-90" : ""}`} />
                </span>
              </button>
              {othersOpen
                ? ADMIN_OTHERS.map((item) => (
                    <Link
                      key={item.key}
                      href={settingsHref(item.key)}
                      onClick={() => setOpen(false)}
                      className={`${rowClass} pl-6`}
                      role="menuitem"
                    >
                      <span>{item.label}</span>
                    </Link>
                  ))
                : null}
            </>
          ) : null}

          <div className="my-2 border-t border-slate-100" />
          <button
            type="button"
            onClick={() => {
              setOpen(false);
              onLogout();
            }}
            className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium text-rose-600 hover:bg-rose-50"
            role="menuitem"
          >
            <LogOut size={16} />
            로그아웃
          </button>
        </div>
      ) : null}
    </div>
  );
}
