"use client";

import { Suspense, useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";

export type SubNavItem = {
  href: string;
  label: string;
  icon: ReactNode;
  /** When set, overrides default path/query matching for this item. */
  isActive?: (ctx: { pathname: string; searchParams: URLSearchParams }) => boolean;
};

type Props = {
  items: SubNavItem[];
  onNavigate?: () => void;
};

/** 하단 탭에 한 번에 보이는 최대 개수 (넘치면 「더보기」) */
const MAX_TABS = 5;

/** Content padding to clear fixed MobileSubNav */
export const MOBILE_SUBNAV_PADDING =
  "pb-[calc(52px+env(safe-area-inset-bottom,0px))] md:pb-0";

function parseHref(href: string): { pathname: string; searchParams: URLSearchParams } {
  const q = href.indexOf("?");
  if (q < 0) {
    return { pathname: href, searchParams: new URLSearchParams() };
  }
  return {
    pathname: href.slice(0, q) || "/",
    searchParams: new URLSearchParams(href.slice(q + 1))
  };
}

function pathMatches(currentPath: string, itemPath: string): boolean {
  if (currentPath === itemPath) return true;
  if (itemPath !== "/" && currentPath.startsWith(`${itemPath}/`)) return true;
  return false;
}

function queryMatches(
  current: URLSearchParams,
  required: URLSearchParams
): boolean {
  for (const [key, value] of required.entries()) {
    if (current.get(key) !== value) return false;
  }
  return true;
}

function withDefaultTab(pathname: string, search: URLSearchParams): URLSearchParams {
  const next = new URLSearchParams(search);
  if ((pathname === "/agents" || pathname.startsWith("/agents/")) && !next.has("tab")) {
    next.set("tab", "dashboard");
  }
  return next;
}

/** Longest matching href wins (path + query). */
export function resolveActiveSubNavHref(
  pathname: string,
  search: string,
  items: SubNavItem[]
): string | null {
  const rawSearch = new URLSearchParams(
    search.startsWith("?") ? search.slice(1) : search
  );
  const currentSearch = withDefaultTab(pathname, rawSearch);

  let best: { href: string; score: number } | null = null;

  for (const item of items) {
    const { pathname: itemPath, searchParams: itemQuery } = parseHref(item.href);

    const matched = item.isActive
      ? item.isActive({ pathname, searchParams: currentSearch })
      : pathMatches(pathname, itemPath) && queryMatches(currentSearch, itemQuery);

    if (!matched) continue;

    const score = itemPath.length * 1000 + item.href.length;
    if (!best || score > best.score) {
      best = { href: item.href, score };
    }
  }

  return best?.href ?? null;
}

function MobileSubNavInner({ items, onNavigate }: Props) {
  const pathname = usePathname() ?? "/";
  const searchParams = useSearchParams();
  const [isMobile, setIsMobile] = useState(false);
  const navRef = useRef<HTMLElement>(null);
  const [moreOpen, setMoreOpen] = useState(false);
  const moreId = useId();

  // 「더보기」 목록: 주소가 바뀌거나, 바깥을 누르거나, Esc 를 누르면 닫는다.
  useEffect(() => { setMoreOpen(false); }, [pathname, searchParams]);
  useEffect(() => {
    if (!moreOpen) return;
    const onDown = (event: PointerEvent) => { if (!navRef.current?.contains(event.target as Node)) setMoreOpen(false); };
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") setMoreOpen(false); };
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("pointerdown", onDown); document.removeEventListener("keydown", onKey); };
  }, [moreOpen]);

  useEffect(() => {
    const mq = window.matchMedia("(max-width: 767px)");
    const on = () => setIsMobile(mq.matches);
    on();
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, []);

  useEffect(() => {
    if (!isMobile || !items.length) {
      document.documentElement.style.setProperty("--mobile-subnav-h", "0px");
      return;
    }
    const el = navRef.current;
    if (!el) return;
    const update = () => {
      document.documentElement.style.setProperty(
        "--mobile-subnav-h",
        `${Math.round(el.getBoundingClientRect().height)}px`
      );
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => {
      ro.disconnect();
      document.documentElement.style.setProperty("--mobile-subnav-h", "0px");
    };
  }, [isMobile, items.length]);

  const search = searchParams?.toString() ?? "";
  const activeHref = useMemo(
    () => resolveActiveSubNavHref(pathname, search, items),
    [pathname, search, items]
  );

  if (!isMobile) return null;
  if (!items.length) return null;

  // 하단 탭은 5개까지 (허브 공통 토큰 표 §7, 2. UI 디자인 12-23). 넘치면 앞 4개 + 「더보기」에서 나머지를 고른다.
  const overflow = items.length > MAX_TABS;
  const shown = overflow ? items.slice(0, MAX_TABS - 1) : items;
  const extra = overflow ? items.slice(MAX_TABS - 1) : [];
  const extraActive = extra.some((item) => item.href === activeHref);

  return (
    <nav
      ref={navRef}
      className="fixed bottom-0 left-0 right-0 z-40 border-t border-[#E4E2DA] bg-white md:hidden"
      style={{
        height: "calc(52px + env(safe-area-inset-bottom, 0px))",
        paddingBottom: "env(safe-area-inset-bottom, 0px)"
      }}
      aria-label="서비스 메뉴"
    >
      {moreOpen && extra.length ? (
        <ul
          id={moreId}
          className="absolute bottom-full right-2 mb-2 min-w-[168px] overflow-hidden rounded-[8px] border border-[#E4E2DA] bg-white py-1"
          style={{ boxShadow: "0 8px 24px rgba(32,32,43,.12)" }}
        >
          {extra.map((item) => {
            const active = activeHref === item.href;
            return (
              <li key={item.href}>
                <Link
                  href={item.href}
                  onNavigate={() => { setMoreOpen(false); onNavigate?.(); }}
                  aria-current={active ? "page" : undefined}
                  className="flex min-h-[44px] items-center gap-2 px-4 text-[14px]"
                  style={{ color: active ? "#534AB7" : "#20202B", fontWeight: active ? 600 : 400 }}
                >
                  <span className="flex h-4 w-4 items-center justify-center [&>svg]:h-4 [&>svg]:w-4" aria-hidden="true">{item.icon}</span>
                  {item.label}
                </Link>
              </li>
            );
          })}
        </ul>
      ) : null}
      <div className="flex h-[52px] w-full">
        {shown.map((item) => {
          const active = activeHref === item.href;
          return (
            <Link
              key={item.href}
              href={item.href}
              onNavigate={onNavigate}
              aria-current={active ? "page" : undefined}
              className="flex h-full min-w-0 flex-1 flex-col items-center justify-center gap-0.5"
              style={{
                color: active ? "#534AB7" : "#6B6A64",
                fontSize: 12,
                fontWeight: active ? 600 : 400
              }}
            >
              <span className="flex h-4 w-4 items-center justify-center [&>svg]:h-4 [&>svg]:w-4">
                {item.icon}
              </span>
              <span className="max-w-full truncate px-0.5">{item.label}</span>
            </Link>
          );
        })}
        {overflow ? (
          <button
            type="button"
            aria-expanded={moreOpen}
            aria-controls={moreId}
            onClick={() => setMoreOpen((open) => !open)}
            className="flex h-full min-w-0 flex-1 flex-col items-center justify-center gap-0.5 border-0 bg-transparent"
            style={{ color: extraActive || moreOpen ? "#534AB7" : "#6B6A64", fontSize: 12, fontWeight: extraActive ? 600 : 400 }}
          >
            <svg aria-hidden="true" viewBox="0 0 24 24" width="16" height="16" fill="currentColor"><circle cx="5" cy="12" r="1.8" /><circle cx="12" cy="12" r="1.8" /><circle cx="19" cy="12" r="1.8" /></svg>
            <span className="max-w-full truncate px-0.5">더보기</span>
          </button>
        ) : null}
      </div>
    </nav>
  );
}

export function MobileSubNav({ items, onNavigate }: Props) {
  return (
    <Suspense fallback={null}>
      <MobileSubNavInner items={items} onNavigate={onNavigate} />
    </Suspense>
  );
}
