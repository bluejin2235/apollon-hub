"use client";

import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import type {
  PulseDataSource,
  PulseProjectsFile,
  PulseProjectSummary,
  PulseRole,
  PulseStatus
} from "./types";

export type PulseCtx = {
  loading: boolean;
  error: string | null;
  forbidden: boolean;
  role: PulseRole;
  source: PulseDataSource;
  uploadedAt: string | null;
  file: PulseProjectsFile | null;
  reload: () => void;
};

const Ctx = createContext<PulseCtx | null>(null);

export async function pulseJson<T>(url: string, init?: RequestInit): Promise<{ ok: boolean; status: number; data: T }> {
  const res = await fetch(url, { credentials: "same-origin", ...init });
  let data: unknown = {};
  try {
    data = await res.json();
  } catch {
    /* 본문 없음 */
  }
  return { ok: res.ok, status: res.status, data: data as T };
}

export function PulseProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<Omit<PulseCtx, "reload">>({
    loading: true,
    error: null,
    forbidden: false,
    role: "viewer",
    source: "sample",
    uploadedAt: null,
    file: null
  });
  const [tick, setTick] = useState(0);
  const reload = useCallback(() => setTick((t) => t + 1), []);

  useEffect(() => {
    let alive = true;
    void (async () => {
      try {
        const r = await pulseJson<PulseProjectsFile & { role: PulseRole; source: PulseDataSource; uploadedAt: string | null; error?: string }>("/api/online-pulse/projects?baselineWords");
        if (!alive) return;
        if (r.status === 403 || r.status === 401) {
          setState((s) => ({ ...s, loading: false, forbidden: true }));
          return;
        }
        if (!r.ok) {
          setState((s) => ({ ...s, loading: false, error: r.data.error ?? "불러오지 못했습니다." }));
          return;
        }
        setState({
          loading: false,
          error: null,
          forbidden: false,
          role: r.data.role,
          source: r.data.source,
          uploadedAt: r.data.uploadedAt,
          file: r.data
        });
      } catch {
        if (alive) setState((s) => ({ ...s, loading: false, error: "네트워크 오류" }));
      }
    })();
    return () => {
      alive = false;
    };
  }, [tick]);

  return <Ctx.Provider value={{ ...state, reload }}>{children}</Ctx.Provider>;
}

export function usePulse(): PulseCtx {
  const v = useContext(Ctx);
  if (!v) throw new Error("PulseProvider 밖에서 usePulse 를 썼습니다.");
  return v;
}

/* ---- 표시 도우미 ---- */

export const STATUS_STYLE: Record<PulseStatus, string> = {
  "수집 중": "bg-emerald-100 text-emerald-700",
  "곧 종료": "bg-orange-100 text-orange-700",
  준비: "bg-amber-100 text-amber-700",
  종료: "bg-slate-200 text-slate-600",
  참고: "bg-purple-100 text-purple-700",
  "설정 오류": "bg-rose-100 text-rose-700"
};

export function ratioText(p: PulseProjectSummary): { text: string; provisional: boolean; weeks?: number } {
  const v = p.ratioToBaseline?.value;
  if (v == null) return { text: "값 없음", provisional: false };
  const w = p.ratioToBaseline.postWeeksUsed;
  return { text: `${v}배`, provisional: p.status !== "참고" && w != null && w < 4, weeks: w };
}

export function fmtDate(s: string | null | undefined): string {
  return s ? s : "—";
}

export function daysLabel(p: PulseProjectSummary): string {
  if (p.daysLeft == null) return "";
  if (p.status === "준비") return `시작 전`;
  return p.daysLeft >= 0 ? `D-${p.daysLeft}` : "";
}

export function SampleBanner({ source }: { source: PulseDataSource }) {
  if (source === "live") return null;
  return (
    <div className="mb-4 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-800">
      아직 회사 PC가 올린 데이터가 없어 <b>예시(가짜) 데이터</b>를 보여 줍니다. 숫자는 실제가 아닙니다.
    </div>
  );
}
