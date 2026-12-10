"use client";

import { useEffect, useState, type ReactNode } from "react";
import { Missing, SampleBadge } from "./base";
import { pulseJson } from "@/lib/online-pulse/client";
import type { PulseDataSource, PulseOutboxItem, PulseProjectSummary } from "@/lib/online-pulse/types";

export type AdminSnapshot = {
  source: PulseDataSource;
  uploadedAt: string | null;
  projects: PulseProjectSummary[];
  outbox: (PulseOutboxItem & { logStatus?: string })[];
  requests: { id: string; kind: string; project_id: string; status: string; error: string | null; requested_by_name: string | null; requested_at: string }[];
  requestsUnavailable?: boolean;
};

export function AdminData({ children }: { children: (data?: AdminSnapshot) => ReactNode }) {
  const [result, setResult] = useState<{ data?: AdminSnapshot }>();
  useEffect(() => {
    const controller = new AbortController();
    void pulseJson<AdminSnapshot>("/api/online-pulse/admin", { signal: controller.signal })
      .then((response) => {
        if (!controller.signal.aborted) setResult(response.ok ? { data: response.data } : {});
      })
      .catch(() => { if (!controller.signal.aborted) setResult({}); });
    return () => controller.abort();
  }, []);
  if (!result) return <p role="status">불러오는 중</p>;
  return <>
    {result.data?.source === "sample" && <div className="pulse-wrap"><SampleBadge source="sample" /></div>}
    {!result.data && <p role="status">관리 자료를 불러오지 못했습니다. <Missing /></p>}
    {children(result.data)}
  </>;
}
