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

/** 태그 요청이 실패했을 때 이유를 한 문장으로 보여 준다 (서버 문장이 있으면 그대로, 없으면 상태 번호로). */
export function tagFailureReason(status: number, serverMessage?: string) {
  const reason = serverMessage
    ? serverMessage
    : status === 401 ? "로그인이 만료되었습니다. 다시 로그인해 주세요."
    : status === 403 ? "이 프로젝트의 태그를 관리할 권한이 없습니다."
    : status === 404 ? "프로젝트를 찾을 수 없습니다."
    : status === 409 ? "다른 사람이 먼저 바꾼 요청입니다. 새로고침 해 주세요."
    : status >= 500 ? "서버나 저장소에 일시적인 문제가 있습니다. 잠시 뒤 다시 시도해 주세요."
    : "알 수 없는 오류(" + status + ")";
  return "태그 요청을 불러오지 못했습니다. 이유: " + reason;
}

export const tagsApi =(id: string) => "/api/online-pulse/projects/" + encodeURIComponent(id) + "/tags";

export function useTagRequests(id: string, enabled: boolean, refresh = false) {
  const [result, setResult] = useState<{ tags: TagRequest[]; error: string }>();
  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    async function load() {
      try {
        const response = await pulseJson<{ tags: TagRequest[]; error?: string }>(tagsApi(id), { signal: controller.signal, cache: "no-store" });
        if (!controller.signal.aborted) {
          if (response.ok) setResult({ tags: response.data.tags, error: "" });
          else setResult({ tags: [], error: tagFailureReason(response.status, response.data.error) });
        }
      } catch {
        if (!controller.signal.aborted) setResult({ tags: [], error: "태그 요청을 불러오지 못했습니다. 이유: 네트워크 연결이 끊겼습니다. 새로고침 해 주세요." });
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
