"use client";

import Link from "next/link";
import { Suspense, useState } from "react";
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
      {!sent && tab === "future" ? (
        <div className="notice" style={{ marginTop: 16 }}>
          <div>
            <strong>병가·휴일 근무는 따로 봅니다</strong>
            <p>
              <Link className="text-link" href="/leave/annual/sick">병가 진행 상태</Link> · <Link className="text-link" href="/leave/annual/weekend-status">휴일 근무 진행 상태</Link>
            </p>
          </div>
        </div>
      ) : null}
      <div className="notice lg-history-links">
        <Link className="text-link" href="/leave/annual/years">지난 연도 보기</Link>
        {data.me.position === "대표" && (
          <Link className="text-link" href="/leave/annual/people">직원별 기록 보기</Link>
        )}
      </div>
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
