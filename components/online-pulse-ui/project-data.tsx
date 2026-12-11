"use client";

import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";
import { ValueLegend } from "./base";
import { pulseJson } from "@/lib/online-pulse/client";
import type { PulseDataSource, PulseProjectDetail } from "@/lib/online-pulse/types";
import { tagName, type TagRequest } from "@/lib/online-pulse/tags";

export type Detail = { project: PulseProjectDetail; source: PulseDataSource; uploadedAt: string | null; canEdit: boolean };

export function ProjectData({ id, children, showLegend = true, loadingControls, refreshTag, report = false }: { id: string; showLegend?: boolean; loadingControls?: ReactNode; refreshTag?: string; report?: boolean; children: (detail: Detail) => ReactNode }) {
  const [data, setData] = useState<Detail>();
  const [error, setError] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    let timer: number | undefined;
    async function load() {
      try {
        const response = await pulseJson<Detail>("/api/online-pulse/projects/" + encodeURIComponent(id) + (report ? "?report" : ""), { signal: controller.signal, cache: "no-store" });
        if (controller.signal.aborted) return;
        if (response.ok) {
          setData(response.data);
          setError("");
          if (refreshTag && response.data.project.series?.some(({ term, points }) => tagName(term ?? "") === refreshTag && points.length)) return;
        } else {
          setError(response.status === 404 ? "프로젝트를 찾을 수 없습니다." : "프로젝트를 불러오지 못했습니다.");
          if (response.status < 500) return;
        }
      } catch {
        if (controller.signal.aborted) return;
        setError("프로젝트를 불러오지 못했습니다.");
      }
      if (refreshTag) timer = window.setTimeout(load, 15000);
    }
    void load();
    return () => {
      controller.abort();
      if (timer !== undefined) window.clearTimeout(timer);
    };
  }, [id, refreshTag, report]);
  return <>{showLegend && <ValueLegend />}{!data && loadingControls}{error ? <p role="status">{error} <Link className="text-link" href="/online-pulse/projects">목록으로</Link></p> : data ? children(data) : <p role="status">불러오는 중</p>}</>;
}

export const tagsApi = (id: string) => "/api/online-pulse/projects/" + encodeURIComponent(id) + "/tags";

export function useTagRequests(id: string, enabled: boolean, refresh = false) {
  const [result, setResult] = useState<{ tags: TagRequest[]; error: string }>();
  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    async function load() {
      try {
        const response = await pulseJson<{ tags: TagRequest[] }>(tagsApi(id), { signal: controller.signal, cache: "no-store" });
        if (!controller.signal.aborted) {
          if (response.ok) setResult({ tags: response.data.tags, error: "" });
          else setResult({ tags: [], error: "태그 요청을 불러오지 못했습니다." });
        }
      } catch {
        if (!controller.signal.aborted) setResult({ tags: [], error: "태그 요청을 불러오지 못했습니다." });
      }
    }
    void load();
    const timer = refresh ? window.setInterval(load, 15000) : undefined;
    return () => {
      controller.abort();
      if (timer !== undefined) window.clearInterval(timer);
    };
  }, [id, enabled, refresh]);
  return result;
}
