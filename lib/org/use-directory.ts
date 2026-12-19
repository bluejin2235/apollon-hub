"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { supabase } from "@/lib/supabase/client";
import type { OrgDirectory } from "@/lib/org/types";

export async function authedFetch(input: string, init: RequestInit = {}): Promise<Response> {
  const {
    data: { session }
  } = await supabase.auth.getSession();
  const headers = new Headers(init.headers);
  if (session?.access_token) headers.set("Authorization", `Bearer ${session.access_token}`);
  return fetch(input, { ...init, headers });
}

/** 서버가 준 오류 문장을 그대로 꺼낸다. */
export async function readApiError(res: Response, fallback: string): Promise<string> {
  try {
    const json = (await res.json()) as { error?: string };
    return json.error || fallback;
  } catch {
    return fallback;
  }
}

type DirectoryState = {
  directory: OrgDirectory | null;
  loading: boolean;
  error: string;
  /** keep: true 이면 기존 화면을 지우지 않고 새 값으로 바꿔 끼운다 (저장 뒤 열려 있는 창이 사라지지 않게) */
  reload: (options?: { keep?: boolean }) => Promise<void>;
};

/** 조직도 · 구성원 자료. enabled 가 true 가 될 때 한 번 불러오고, reload 로 다시 부른다. */
export function useOrgDirectory(enabled: boolean, options: { admin?: boolean } = {}): DirectoryState {
  const admin = Boolean(options.admin);
  const [directory, setDirectory] = useState<OrgDirectory | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const latest = useRef(0);

  const reload = useCallback(async (options?: { keep?: boolean }) => {
    const ticket = ++latest.current; // 늦게 도착한 옛 응답이 새 결과를 덮지 않게
    setLoading(true);
    setError("");
    if (!options?.keep) setDirectory(null); // 이전 결과(숨긴 번호 · 퇴사자)가 남아 보이지 않게
    try {
      const res = await authedFetch(admin ? "/api/org/directory?admin=1" : "/api/org/directory");
      if (ticket !== latest.current) return;
      if (!res.ok) {
        setError(await readApiError(res, "조직도를 불러오지 못했습니다."));
        return;
      }
      const json = (await res.json()) as OrgDirectory;
      if (ticket === latest.current) setDirectory(json);
    } catch {
      if (ticket === latest.current) setError("조직도를 불러오지 못했습니다.");
    } finally {
      if (ticket === latest.current) setLoading(false);
    }
  }, [admin]);

  useEffect(() => {
    // 열 때마다 다시 불러온다 (숨긴 번호 · 퇴사자가 남아 보이지 않게)
    if (enabled && !loading) {
      void reload();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled]);

  return { directory, loading, error, reload };
}
