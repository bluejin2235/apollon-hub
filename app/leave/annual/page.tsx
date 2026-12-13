"use client";

import { Suspense, useState } from "react";
import { useSearchParams } from "next/navigation";
import { useAnnual, useCrumb } from "@/components/leave-annual/base";
import { OverviewView } from "@/components/leave-annual/views";

function Overview() {
  const { data, team, teamError, retryTeam } = useAnnual();
  const initialKind = useSearchParams().get("kind") === "congrats" ? "congrats" : "";
  useCrumb("전사 연차대장");
  const [ym, setYm] = useState<[number, number] | null>(null);
  if (!data) return null;
  const current = ym ?? [Number(data.asOf.slice(0, 4)), Number(data.asOf.slice(5, 7))];
  return <OverviewView key={initialKind} data={data} team={team} teamError={teamError} onRetryTeam={retryTeam} ym={current} onMonth={(year, month) => setYm([year, month])} initialKind={initialKind} />;
}

export default function AnnualOverviewPage() {
  return <Suspense fallback={null}><Overview /></Suspense>;
}
