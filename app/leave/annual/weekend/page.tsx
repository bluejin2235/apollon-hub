"use client";

import { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useAnnual, useCrumb } from "@/components/leave-annual/base";
import { WeekendDoneView, WeekendReportView, type MyWeekend } from "@/components/leave-annual/weekend-views";
import { refreshDaysForHours } from "@/lib/leave/calc";

const toMin = (t: string): number | null => (/^\d{2}:\d{2}$/.test(t) ? +t.slice(0, 2) * 60 + +t.slice(3, 5) : null);

function Inner() {
  const { data } = useAnnual();
  const id = useSearchParams().get("id") ?? "";
  const [row, setRow] = useState<MyWeekend | null | undefined>(undefined);
  const [start, setStart] = useState("09:00");
  const [end, setEnd] = useState("18:00");
  const [rest, setRest] = useState("60");
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<{ hours: number; refresh: number } | null>(null);
  useCrumb(done ? "휴일 근무 보고 완료" : "휴일 근무 보고");

  useEffect(() => {
    void (async () => {
      const res = await fetch("/api/leave/weekend", { credentials: "same-origin" });
      const d = (await res.json().catch(() => ({}))) as { mine?: MyWeekend[] };
      setRow((d.mine ?? []).find((w) => w.id === id) ?? null);
    })();
  }, [id]);

  if (!data || row === undefined) return null;
  if (!row) {
    return (
      <p className="card">
        보고할 휴일 근무를 찾지 못했습니다. <Link className="text-link" href="/leave/annual/history">내 내역으로</Link>
      </p>
    );
  }
  const s = toMin(start);
  const e = toMin(end);
  const r = Number(rest);
  const hours = s === null || e === null || !Number.isFinite(r) || r < 0 ? null : Math.round(Math.max(0, (e >= s ? e - s : e + 1440 - s) - r) / 6) / 10;

  async function send() {
    if (!row || hours === null) return;
    setSaving(true);
    setError(null);
    const res = await fetch(`/api/leave/weekend/${row.id}`, { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "complete", hours, note: note.trim() }) });
    const d = (await res.json().catch(() => ({}))) as { error?: string; refreshDays?: number };
    setSaving(false);
    if (!res.ok) return setError(d.error ?? "보고하지 못했습니다");
    setDone({ hours, refresh: Number(d.refreshDays ?? refreshDaysForHours(hours)) });
  }
  if (done) return <WeekendDoneView mode="report" date={row.work_on} project={row.project ?? ""} svcd="" reason={note.trim()} hours={done.hours} refresh={done.refresh} mail="off" />;
  return <WeekendReportView date={row.work_on} project={row.project ?? ""} start={start} onStart={setStart} end={end} onEnd={setEnd} rest={rest} onRest={setRest} note={note} onNote={setNote} hours={hours} refresh={hours === null ? 0 : refreshDaysForHours(hours)} saving={saving} error={error} onSend={() => void send()} />;
}

/** 06 휴일 근무 보고 (근무 다음 날까지). 내 내역의 「보고하기」로 들어온다. */
export default function WeekendReportPage() {
  return (
    <Suspense fallback={null}>
      <Inner />
    </Suspense>
  );
}
