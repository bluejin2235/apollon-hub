"use client";

import { useEffect, useRef, useState } from "react";
import type { OfficeSnapshot } from "./types";

export type OfficeLoad =
  | { status: "loading" }
  | { status: "forbidden" }
  | { status: "missing" }
  | { status: "error" }
  | { status: "ok"; snapshot: OfficeSnapshot; receivedAt: number; first: boolean };

const POLL_MS = 1500;

/** 1.5초마다 방 상태를 읽는다. 화면이 숨겨져 있으면 쉬고, 내용이 안 바뀌었으면 다시 그리지 않는다. */
export function useOfficeState(): OfficeLoad {
  const [load, setLoad] = useState<OfficeLoad>({ status: "loading" });
  const firstRef = useRef(true);
  const lastBody = useRef<string>("");

  useEffect(() => {
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const tick = async () => {
      if (stopped) return;
      if (typeof document !== "undefined" && document.hidden) {
        timer = setTimeout(tick, POLL_MS);
        return;
      }
      try {
        const res = await fetch("/api/office/state", { cache: "no-store", credentials: "same-origin" });
        if (stopped) return;
        if (res.status === 401 || res.status === 403) {
          setLoad({ status: "forbidden" });
          return; // 권한이 없으면 더 묻지 않는다
        }
        if (res.status === 503) {
          setLoad({ status: "missing" });
        } else if (!res.ok) {
          setLoad((prev) => (prev.status === "ok" ? prev : { status: "error" }));
        } else {
          const text = await res.text();
          const snapshot = JSON.parse(text) as OfficeSnapshot;
          const sig = JSON.stringify({ r: snapshot.rooms, l: snapshot.lastReportAt });
          if (sig !== lastBody.current) {
            lastBody.current = sig;
            const first = firstRef.current;
            firstRef.current = false;
            setLoad({ status: "ok", snapshot, receivedAt: Date.now(), first });
          }
        }
      } catch {
        setLoad((prev) => (prev.status === "ok" ? prev : { status: "error" }));
      }
      if (!stopped) timer = setTimeout(tick, POLL_MS);
    };

    void tick();
    const onVisible = () => { if (!document.hidden) { if (timer) clearTimeout(timer); void tick(); } };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      stopped = true;
      if (timer) clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, []);

  return load;
}

/** 허브 첫 화면의 「사무실」 카드를 보여줄지 (대표 계정만 true, 서버 판정) */
export function useOfficeAccess(enabled: boolean): boolean {
  const [allowed, setAllowed] = useState(false);
  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    fetch("/api/office/access", { cache: "no-store", credentials: "same-origin" })
      .then((res) => (res.ok ? res.json() : { allowed: false }))
      .then((body: { allowed?: boolean }) => { if (!cancelled) setAllowed(body.allowed === true); })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [enabled]);
  return allowed;
}

export function relativeTime(iso: string | null, now: number): string {
  if (!iso) return "기록 없음";
  const diff = now - Date.parse(iso);
  if (!Number.isFinite(diff)) return "기록 없음";
  const min = Math.floor(diff / 60000);
  if (min < 1) return "방금";
  if (min < 60) return `${min}분 전`;
  const hour = Math.floor(min / 60);
  if (hour < 24) return `${hour}시간 전`;
  return hour < 48 ? "어제" : `${Math.floor(hour / 24)}일 전`;
}
