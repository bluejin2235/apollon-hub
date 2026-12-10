"use client";

// 병가 진행 상태 (시안 05_병가/04_내_내역_병가_상태): 독립 페이지. 내 내역에서 링크로 온다.
import { Suspense, useCallback, useEffect, useState } from "react";
import { useAnnual, useCrumb } from "@/components/leave-annual/base";
import { SickHistory, type MySick } from "@/components/leave-annual/sick-views";

function Inner() {
  const { data } = useAnnual();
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
  useCrumb("내 내역 · 병가");
  if (!data) return null;
  return (
    <>
      <div className="title">
        <div>
          <h1>내 내역</h1>
          <p className="muted">{data.me.name} · {data.me.dept} {data.me.position}</p>
        </div>
      </div>
      <SickHistory items={sick} today={data.asOf} onUpload={(id, f) => void uploadCert(id, f)} uploading={uploading} message={sickMsg} />
    </>
  );
}

export default function SickStatusPage() {
  return (
    <Suspense fallback={null}>
      <Inner />
    </Suspense>
  );
}
