"use client";

// 휴일 근무 진행 상태 (시안 06_휴일근무/06_내_내역_휴일근무_상태): 독립 페이지. 내 내역에서 링크로 온다.
import { Suspense, useCallback, useEffect, useState } from "react";
import { useAnnual, useCrumb } from "@/components/leave-annual/base";
import { WeekendHistory, type MyWeekend } from "@/components/leave-annual/weekend-views";

function Inner() {
  const { data } = useAnnual();
  const [msg, setMsg] = useState<string | null>(null);
  const [weekend, setWeekend] = useState<MyWeekend[]>([]);
  const loadWeekend = useCallback(async () => {
    const res = await fetch("/api/leave/weekend", { credentials: "same-origin" });
    const d = (await res.json().catch(() => ({}))) as { mine?: MyWeekend[] };
    setWeekend((d.mine ?? []).slice().reverse());
  }, []);
  useEffect(() => {
    void loadWeekend();
  }, [loadWeekend]);
  async function cancelWeekend(id: string) {
    const res = await fetch(`/api/leave/weekend/${id}`, { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "cancel" }) });
    const d = (await res.json().catch(() => ({}))) as { error?: string };
    if (!res.ok) setMsg(d.error ?? "취소하지 못했습니다");
    await loadWeekend();
  }
  useCrumb("내 내역 · 휴일 근무");
  if (!data) return null;
  return (
    <>
      <div className="title">
        <div>
          <h1>내 내역</h1>
          <p className="muted">{data.me.name} · {data.me.dept} {data.me.position}</p>
        </div>
      </div>
      {msg ? <p className="notice warn">{msg}</p> : null}
      <WeekendHistory items={weekend} today={data.asOf} onCancel={(id) => void cancelWeekend(id)} />
    </>
  );
}

export default function WeekendStatusPage() {
  return (
    <Suspense fallback={null}>
      <Inner />
    </Suspense>
  );
}
