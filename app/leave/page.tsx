"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { LeaveApplyButton } from "@/components/leave-annual/base";
import type { LedgerResult, LotView } from "@/lib/leave/calc";
import { fmtDays } from "@/lib/leave/format";

type Ledger = LedgerResult & { asOf: string; sample: boolean };
const applyClass = "inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white [&>svg]:size-4 [&>svg]:shrink-0";

const STATUS_STYLE: Record<LotView["status"], string> = {
  사용가능: "bg-emerald-100 text-emerald-700",
  소진: "bg-slate-200 text-slate-600",
  소멸: "bg-rose-100 text-rose-700"
};

const dday = (asOf: string, exp: string | null): string => {
  if (!exp) return "기한 없음";
  const d = Math.round((Date.parse(`${exp}T00:00:00Z`) - Date.parse(`${asOf}T00:00:00Z`)) / 86400000);
  return d >= 0 ? `${exp} (D-${d})` : `${exp} (지남)`;
};

function LotTable({ title, lots, asOf }: { title: string; lots: LotView[]; asOf: string }) {
  return (
    <section className="rounded-xl border border-slate-200 bg-white p-4">
      <h2 className="text-sm font-bold text-slate-800">{title}</h2>
      <div className="mt-3 overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="text-xs text-slate-500">
            <tr>
              {["건", "받은 날", "받은", "쓴", "남은", "소멸 예정일", "상태"].map((h) => (
                <th key={h} className="whitespace-nowrap py-1.5 pr-3 font-semibold">{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {lots.map((l) => (
              <tr key={l.id} className="border-t border-slate-100">
                <td className="py-2 pr-3 font-medium text-slate-800">{l.label}</td>
                <td className="pr-3 text-xs text-slate-600">{l.grantedOn}</td>
                <td className="pr-3">{fmtDays(l.days)}</td>
                <td className="pr-3">{fmtDays(l.used)}</td>
                <td className="pr-3 font-bold text-blue-600">{l.status === "소멸" ? `0.00 (소멸 ${fmtDays(l.expired)})` : fmtDays(l.remaining)}</td>
                <td className="pr-3 text-xs text-slate-600">{dday(asOf, l.expiresOn)}</td>
                <td><span className={`rounded px-2 py-0.5 text-xs font-semibold ${STATUS_STYLE[l.status]}`}>{l.status}</span></td>
              </tr>
            ))}
            {lots.length === 0 ? <tr><td colSpan={7} className="py-4 text-center text-xs text-slate-400">기록이 없습니다.</td></tr> : null}
          </tbody>
        </table>
      </div>
    </section>
  );
}

export default function LeaveLedgerPage() {
  const [d, setD] = useState<Ledger | null>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    void fetch("/api/leave/ledger", { credentials: "same-origin" }).then(async (res) => {
      if (res.status === 403) return setErr("아직 공개 전입니다. (오픈 전에는 대표만 볼 수 있습니다)");
      if (!res.ok) return setErr("불러오지 못했습니다.");
      setD((await res.json()) as Ledger);
    });
  }, []);

  if (err) return <p className="rounded-xl border border-slate-200 bg-white p-6 text-center text-sm text-slate-600">{err}</p>;
  if (!d) return (
    <div className="space-y-3">
      <p className="text-sm text-slate-400">불러오는 중…</p>
      <LeaveApplyButton href="/leave/apply" className={applyClass} />
    </div>
  );

  const refresh = d.lots.filter((l) => l.kind === "refresh");
  const others = d.lots.filter((l) => l.kind !== "refresh");
  const refreshLeft = refresh.reduce((a, l) => a + l.remaining, 0);
  const soon = refresh.filter((l) => l.remaining > 0 && l.expiresOn && Date.parse(l.expiresOn) - Date.parse(d.asOf) <= 30 * 86400000);

  return (
    <div className="space-y-4">
      {d.sample ? (
        <div className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-800">예시(가짜) 데이터입니다. 숫자는 실제가 아닙니다.</div>
      ) : null}
      <div className="flex flex-wrap items-baseline gap-3">
        <h1 className="text-xl font-bold text-slate-900">연차대장</h1>
        <span className="rounded bg-purple-100 px-2 py-0.5 text-xs text-purple-700">오픈 전 · 대표만 보임</span>
        <Link href="/leave/annual" className="rounded-lg bg-violet-600 px-3 py-1.5 text-xs font-semibold text-white">연차·반차 (새 화면)</Link>
        <LeaveApplyButton href="/leave/apply" className={applyClass} remaining={d.totalRemaining} />
        <Link href="/leave/admin" className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700">대표 관리</Link>
        <Link href="/leave/projects" className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700">프로젝트 리스트</Link>
        <span className="ml-auto text-xs text-slate-500">기준일 {d.asOf}</span>
      </div>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <div className="rounded-xl border border-slate-200 bg-white px-4 py-3">
          <p className="text-xs text-slate-500">잔여연차</p>
          <p className={`mt-1 text-3xl font-bold ${d.totalRemaining < 0 ? "text-rose-600" : "text-blue-600"}`}>{fmtDays(d.totalRemaining)}일</p>
          {d.debt > 0 ? <p className="mt-1 text-[11px] text-rose-600">마이너스 {d.debt}일</p> : null}
        </div>
        <div className="rounded-xl border border-slate-200 bg-white px-4 py-3">
          <p className="text-xs text-slate-500">리프레시 남음</p>
          <p className="mt-1 text-3xl font-bold text-emerald-600">{refreshLeft}일</p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white px-4 py-3">
          <p className="text-xs text-slate-500">30일 안에 소멸</p>
          <p className="mt-1 text-3xl font-bold text-orange-600">{fmtDays(soon.reduce((a, l) => a + l.remaining, 0))}일</p>
          <p className="mt-1 text-[11px] text-slate-400">{soon.length}건</p>
        </div>
      </div>

      <LotTable
        title="리프레시 (건별)"
        lots={refresh}
        asOf={d.asOf}
      />
      <LotTable
        title="이월 · 올해 연차"
        lots={others}
        asOf={d.asOf}
      />

      <section className="rounded-xl border border-slate-200 bg-white p-4">
        <h2 className="text-sm font-bold text-slate-800">사용 내역 (어느 건에서 얼마 차감했는지)</h2>
        <ul className="mt-2 divide-y divide-slate-100 text-sm">
          {d.uses.map((u) => (
            <li key={u.id} className="flex flex-wrap items-center gap-2 py-2">
              <span className="w-24 text-xs text-slate-600">{u.date}</span>
              <b className="w-16">{fmtDays(u.days)}일</b>
              <span className="text-xs text-slate-500">
                {u.from.map((f) => `${d.lots.find((l) => l.id === f.lotId)?.label ?? f.lotId} ${fmtDays(f.days)}`).join(" + ") || "—"}
                {u.debt > 0 ? ` + 마이너스 ${u.debt}` : ""}
              </span>
            </li>
          ))}
          {d.uses.length === 0 ? <li className="py-3 text-xs text-slate-400">사용 내역이 없습니다.</li> : null}
        </ul>
      </section>
    </div>
  );
}
