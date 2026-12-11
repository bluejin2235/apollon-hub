"use client";

import "./leave-ui.css";
import "./leave-mobile.css";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { AnnualProvider, Shell, type NavKey } from "@/components/leave-annual/base";

/** 연차·반차 새 화면 공통 틀. 자료는 한 번 불러 모든 화면이 나눠 쓴다. 메일 미리보기(08)만 메뉴 없이 메일 창 모양. */
export default function AnnualLayout({ children }: { children: ReactNode }) {
  const path = usePathname() ?? "";
  const active: NavKey | null = path.endsWith("/new") ? "new" : path.endsWith("/history") ? "history" : path.endsWith("/years") ? "years" : path.endsWith("/people") ? "people" : path.endsWith("/inbox") ? "inbox" : path.endsWith("/mail") || path.endsWith("/mail-preview") ? null : "overview";
  const bare = path.endsWith("/mail") || path.endsWith("/mail-preview");
  return (
    <>
      <link rel="stylesheet" href="https://cdn.jsdelivr.net/gh/orioncactus/pretendard@v1.3.9/dist/web/static/pretendard.css" />
      <AnnualProvider loadTeam={path === "/leave/annual"}>
        {(ctx) => (
          <div className="lv">
            <div className="flex w-full flex-1 flex-col">
              {ctx.error ? (
                <p className="card" style={{ margin: 40 }}>{ctx.error}</p>
              ) : !ctx.data ? (
                <p className="muted" style={{ margin: 40 }}>불러오는 중</p>
              ) : bare ? (
                children
              ) : (
                <Shell active={active} data={ctx.data} crumb={ctx.crumb}>
                  {children}
                </Shell>
              )}
            </div>
          </div>
        )}
      </AnnualProvider>
    </>
  );
}
