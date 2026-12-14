"use client";

import "./leave-ui.css";
import "./leave-mobile.css";
import "./leave-layout.css";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { AnnualProvider, LeaveApplyButton, Shell, type NavKey } from "@/components/leave-annual/base";

/** 연차·반차 새 화면 공통 틀. 자료는 한 번 불러 모든 화면이 나눠 쓴다. 메일 미리보기(08)만 메뉴 없이 메일 창 모양. */
export default function AnnualLayout({ children }: { children: ReactNode }) {
  const path = usePathname() ?? "";
  const active: NavKey | null = path.endsWith("/rules") ? "rules" : path.endsWith("/new") ? "new" : path.endsWith("/history") ? "history" : path.endsWith("/inbox") ? "inbox" : path.endsWith("/mail") || path.endsWith("/mail-preview") ? null : "overview";
  const bare = path.endsWith("/mail") || path.endsWith("/mail-preview");
  const hasApplyButton = path === "/leave/annual" || path === "/leave/annual/history" || path === "/leave/annual/promotion";
  return (
    <>
      <link rel="stylesheet" href="https://cdn.jsdelivr.net/gh/orioncactus/pretendard@v1.3.9/dist/web/static/pretendard.css" />
      <AnnualProvider loadTeam={path === "/leave/annual"} loadHistory={active === "history"} loadApplication={active === "new"}>
        {(ctx) => (
          <div className="lv">
            <div className="flex w-full flex-1 flex-col">
              {active === "rules" ? (
                <Shell active={active} data={ctx.data} crumb="연차 규정">
                  {children}
                </Shell>
              ) : active === "inbox" ? (
                <Shell active={active} data={ctx.data} crumb={ctx.crumb}>
                  {children}
                </Shell>
              ) : ctx.error ? (
                <div className="card stack" style={{ margin: 16 }}>
                  <p role="alert">{ctx.error}</p>
                  <div><button type="button" className="btn alt" onClick={() => void ctx.reload()}>다시 불러오기</button></div>
                </div>
              ) : active === "history" ? (
                <Shell active={active} data={ctx.data} crumb={ctx.crumb}>
                  {ctx.data ? null : <p className="muted" role="status">불러오는 중</p>}
                  {children}
                </Shell>
              ) : !ctx.data ? (
                <div className="stack" style={{ margin: 40 }}>
                  <p className="muted" role="status">불러오는 중</p>
                  {hasApplyButton ? <div><LeaveApplyButton /></div> : null}
                </div>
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
