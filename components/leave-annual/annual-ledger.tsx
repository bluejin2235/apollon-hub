"use client";

import Link from "next/link";
import { useState } from "react";
import { LeaveApplyButton, Title, useAnnual, useCrumb } from "./base";
import { RulesLink } from "./ledger-ui";
import { OverviewView } from "./views";
import { SickLedger, WeekendLedger } from "./ledger-tabs";
import "./ledger-tabs.css";

type LedgerTab = "calendar" | "weekend" | "sick";

export function LedgerTabs({ tab, canSeeSick }: { tab: LedgerTab; canSeeSick: boolean }) {
  return (
    <nav className="ledger-view-tabs" aria-label="전사 연차대장 탭">
      <Link href="/leave/annual" aria-current={tab === "calendar" ? "page" : undefined}>전사 연차 달력</Link>
      <Link href="/leave/annual?tab=weekend" aria-current={tab === "weekend" ? "page" : undefined}>휴일근무 대장</Link>
      {canSeeSick ? <Link href="/leave/annual?tab=sick" aria-current={tab === "sick" ? "page" : undefined}>병가 대장</Link> : null}
    </nav>
  );
}

export function AnnualLedger({ tab, canSeeSick, kind }: { tab: LedgerTab; canSeeSick: boolean; kind: string }) {
  const { data, team, teamError, retryTeam } = useAnnual();
  useCrumb("전사 연차대장");
  const [ym, setYm] = useState<[number, number] | null>(null);
  if (!data) return null;
  const year = Number(data.asOf.slice(0, 4));
  const current = ym ?? [year, Number(data.asOf.slice(5, 7))];
  return (
    <div className="overview">
      <Title h="전사 연차대장" right={tab === "calendar" ? (
        <div className="actions ledger-controls">
          <LeaveApplyButton remaining={data.balance.remaining} />
          <RulesLink />
        </div>
      ) : undefined} />
      <LedgerTabs tab={tab} canSeeSick={canSeeSick} />
      {tab === "calendar" ? (
        <OverviewView key={kind} data={data} team={team} teamError={teamError} onRetryTeam={retryTeam}
          ym={current} onMonth={(y, m) => setYm([y, m])} initialKind={kind} />
      ) : tab === "weekend" ? (
        <WeekendLedger current={year} staff={[...(team?.everyone ?? []), ...(team?.formerStaff ?? [])]} />
      ) : canSeeSick ? <SickLedger today={data.asOf} /> : null}
    </div>
  );
}
