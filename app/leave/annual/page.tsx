"use client";

import { useState } from "react";
import { useAnnual, useCrumb } from "@/components/leave-annual/base";
import { OverviewView } from "@/components/leave-annual/views";

/** 01 전사 연차대장 */
export default function AnnualOverviewPage() {
  const { data } = useAnnual();
  useCrumb("전사 연차대장");
  const [ym, setYm] = useState<[number, number] | null>(null);
  if (!data) return null;
  const cur: [number, number] = ym ?? [+data.asOf.slice(0, 4), +data.asOf.slice(5, 7)];
  return <OverviewView data={data} ym={cur} onMonth={(y, m) => setYm([y, m])} />;
}
