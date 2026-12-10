"use client";

import { Suspense, useCallback, useEffect, useState } from "react";
import { SickHistory, type MySick } from "@/components/leave-annual/sick-views";
import { WeekendHistory, type MyWeekend } from "@/components/leave-annual/weekend-views";
import { useSearchParams } from "next/navigation";
import { useAnnual, useCrumb } from "@/components/leave-annual/base";
import { CancelDialog, HistoryView } from "@/components/leave-annual/views";
import type { MyLeave } from "@/lib/leave/annual";

function Inner() {
  const { data, reload } = useAnnual();
  const q = useSearchParams();
  const [tab, setTab] = useState<"future" | "past">(q.get("tab") === "past" ? "past" : "future");
  const [toast, setToast] = useState<string | null>(null);
  const [target, setTarget] = useState<MyLeave | null>(null);
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [sick, setSick] = useState<MySick[]>([]);
  const [uploading, setUploading] = useState<string | null>(null);
  const [sickMsg, setSickMsg] = useState<string | null>(null);
  const loadSick = useCallback(async () => {
    const res = await fetch("/api/leave/requests", { credentials: "same-origin" });
    const d = (await res.json().catch(() => ({}))) as { requests?: (MySick & { status: string })[] };
    setSick((d.requests ?? []).filter((r) => r.leave_type.startsWith("sick") && r.status === "confirmed").reverse());
  }, []);
  useEffect(() => {
    void loadSick();
  }, [loadSick]);
  async function uploadCert(id: string, file: File | undefined) {
    if (!file) return;
    setUploading(id);
    setSickMsg(null);
    const fd = new FormData();
    fd.append("file", file);
    const up = await fetch("/api/leave/sick-cert", { method: "POST", credentials: "same-origin", body: fd });
    const u = (await up.json().catch(() => ({}))) as { error?: string; path?: string };
    if (!up.ok || !u.path) {
      setUploading(null);
      return setSickMsg(u.error ?? "올리지 못했습니다");
    }
    const at = await fetch("/api/leave/sick-cert", { method: "PATCH", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id, path: u.path }) });
    const a = (await at.json().catch(() => ({}))) as { error?: string };
    setUploading(null);
    setSickMsg(at.ok ? "증명서를 올렸습니다. 대표가 확인한 뒤 상담을 거쳐 승인합니다." : a.error ?? "올리지 못했습니다");
    await loadSick();
  }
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
    if (!res.ok) setError(d.error ?? "취소하지 못했습니다");
    await loadWeekend();
  }
  useCrumb(sent ? "대표에게 요청 보냄" : target ? "취소 확인" : tab === "past" ? "지난 내역" : "미래 내역");
  if (!data) return null;

  async function cancel() {
    if (!target) return;
    setBusy(true);
    const res = await fetch(`/api/leave/requests?id=${target.id}`, { method: "DELETE", credentials: "same-origin" });
    const d = (await res.json().catch(() => ({}))) as { error?: string };
    setBusy(false);
    setTarget(null);
    if (!res.ok) return setError(d.error ?? "취소하지 못했습니다");
    setError(null);
    setToast("휴가가 취소되었습니다. 차감 일수를 잔여 연차로 돌려놓았습니다.");
    await reload();
  }
  async function request(m: MyLeave) {
    const res = await fetch("/api/leave/annual/change-request", { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: m.id }) });
    const d = (await res.json().catch(() => ({}))) as { error?: string };
    if (!res.ok) return setError(d.error ?? "요청하지 못했습니다");
    setError(null);
    await reload();
    setSent(m.id);
  }
  return (
    <>
      {error ? <p className="notice warn" style={{ marginBottom: 16 }}>{error}</p> : null}
      <HistoryView
        data={data}
        tab={tab}
        onTab={(t) => (setTab(t), setToast(null), setSent(null))}
        toast={toast}
        onCancel={setTarget}
        onRequest={(m) => void request(m)}
        sent={sent}
        onSentBack={() => setSent(null)}
      />
      {!sent && tab === "future" ? <SickHistory items={sick} today={data.asOf} onUpload={(id, f) => void uploadCert(id, f)} uploading={uploading} message={sickMsg} /> : null}
      {!sent && tab === "future" ? <WeekendHistory items={weekend} today={data.asOf} onCancel={(id) => void cancelWeekend(id)} /> : null}
      <CancelDialog target={target} busy={busy} onKeep={() => setTarget(null)} onConfirm={() => void cancel()} />
    </>
  );
}

/** 09 미래 내역 · 10 취소 확인(창) · 11 지난 내역 · 12 대표에게 요청 보냄 */
export default function AnnualHistoryPage() {
  return (
    <Suspense fallback={null}>
      <Inner />
    </Suspense>
  );
}
