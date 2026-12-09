"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Legend, LineChart, PALETTE } from "@/lib/online-pulse/charts";
import { SampleBanner, STATUS_STYLE, pulseJson, ratioText, usePulse } from "@/lib/online-pulse/client";
import type { PulseProjectDetail } from "@/lib/online-pulse/types";

const MAX = 5;

export default function ComparePage() {
  const { file, source, loading } = usePulse();
  const [picked, setPicked] = useState<string[]>([]);
  const [details, setDetails] = useState<Record<string, PulseProjectDetail | null>>({});

  // 처음에는 참고 프로젝트 + 수집 중 하나를 미리 고른다
  useEffect(() => {
    if (!file || picked.length > 0) return;
    const refs = file.projects.filter((p) => p.status === "참고").map((p) => p.id);
    const live = file.projects.filter((p) => p.status === "수집 중").map((p) => p.id);
    setPicked([...refs.slice(0, 3), ...live.slice(0, 1)].slice(0, MAX));
  }, [file, picked.length]);

  // 이미 요청한 프로젝트는 다시 요청하지 않고, 도착한 결과는 화면이 바뀌어도 버리지 않는다.
  const requested = useRef<Set<string>>(new Set());
  useEffect(() => {
    for (const id of picked) {
      if (requested.current.has(id)) continue;
      requested.current.add(id);
      void pulseJson<{ project?: PulseProjectDetail }>(`/api/online-pulse/projects/${encodeURIComponent(id)}`).then((r) => {
        setDetails((d) => ({ ...d, [id]: r.data.project ?? null }));
      });
    }
  }, [picked]);

  const rows = useMemo(
    () =>
      picked.map((id, i) => {
        const s = file?.projects.find((p) => p.id === id);
        const d = details[id];
        return { id, s, d, color: PALETTE[i % PALETTE.length] };
      }),
    [picked, details, file]
  );

  if (loading || !file) return <p className="text-sm text-slate-400">불러오는 중…</p>;

  const toggle = (id: string) =>
    setPicked((cur) => (cur.includes(id) ? cur.filter((x) => x !== id) : cur.length >= MAX ? cur : [...cur, id]));

  const drawn = rows.filter((r) => r.d?.loveCurve && r.d.loveCurve.length > 0);
  const pending = rows.some((r) => r.d === undefined);
  // 한 주만 크게 튀어도 나머지 선이 바닥에 붙지 않게: 위쪽은 잘라 위 끝에 표시하고 숫자로 적는다
  const allY = drawn.flatMap((r) => (r.d?.loveCurve ?? []).map((q) => q.percent)).sort((a, b) => a - b);
  const p90 = allY.length > 0 ? allY[Math.floor(allY.length * 0.9)] : 0;
  const yCap = allY.length > 0 && allY[allY.length - 1] > Math.max(p90 * 2, 300) ? Math.max(p90 * 1.5, 200) : undefined;
  const missing = rows.filter((r) => r.d !== undefined && !(r.d?.loveCurve && r.d.loveCurve.length > 0));

  return (
    <div className="mx-auto max-w-5xl space-y-4">
      <SampleBanner source={source} />
      <section className="rounded-xl border border-slate-200 bg-white p-4">
        <h2 className="text-sm font-bold text-slate-800">비교할 프로젝트 (최대 {MAX}개)</h2>
        <div className="mt-2 flex flex-wrap gap-2">
          {file.projects.map((p) => (
            <button
              key={p.id}
              onClick={() => toggle(p.id)}
              className={`rounded-full border px-3 py-1 text-xs ${picked.includes(p.id) ? "border-blue-400 bg-blue-50 font-bold text-blue-700" : "border-slate-300 text-slate-600 hover:bg-slate-50"}`}
            >
              {p.name} <span className={`ml-1 rounded px-1 ${STATUS_STYLE[p.status]}`}>{p.status}</span>
            </button>
          ))}
        </div>
      </section>

      <section className="rounded-xl border border-slate-200 bg-white p-4">
        <h2 className="text-sm font-bold text-slate-800">사랑 곡선 — 오픈 주를 0으로 맞춘 비교</h2>
        <p className="text-xs text-slate-500">오픈 뒤 3~5주 평균을 100%로 맞춘 모양입니다. 세로선은 오픈.</p>
        {pending && drawn.length === 0 ? (
          <p className="py-8 text-center text-sm text-slate-400">불러오는 중…</p>
        ) : (
          <LineChart
            series={drawn.map((r) => ({
              name: r.s?.name ?? r.id,
              color: r.color,
              points: (r.d?.loveCurve ?? []).map((q) => ({ x: q.weekFromOpen, y: q.percent }))
            }))}
            height={300}
            xLabel={(x) => `${Math.round(x)}주`}
            yFmt={(y) => `${Math.round(y)}%`}
            vline={{ x: 0, label: "오픈" }}
            yCap={yCap}
          />
        )}
        {yCap !== undefined ? (
          <p className="mt-1 text-xs text-slate-500">▲ 표시는 세로축 위 끝({Math.round(yCap)}%)을 넘는 주입니다. 선마다 가장 큰 값만 숫자로 적었고, 삼각형에 마우스를 올리면 그 주의 실제 값이 보입니다.</p>
        ) : null}
        <Legend items={drawn.map((r) => ({ name: r.s?.name ?? r.id, color: r.color }))} />
        {missing.length > 0 ? (
          <ul className="mt-3 space-y-1 text-xs text-slate-500">
            {missing.map((r) => (
              <li key={r.id}>
                · <b>{r.s?.name ?? r.id}</b>: 곡선을 그릴 수 없습니다 — {r.s?.ratioToBaseline.reason ?? "오픈일 또는 오픈 전후 데이터가 부족합니다"}
              </li>
            ))}
          </ul>
        ) : null}
      </section>

      <section className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
        <table className="w-full text-left text-sm">
          <thead className="bg-slate-800 text-xs text-white">
            <tr>{["프로젝트", "상태", "오픈일", "○배"].map((h) => <th key={h} className="px-3 py-2">{h}</th>)}</tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const rt = r.s ? ratioText(r.s) : { text: "—", provisional: false };
              return (
                <tr key={r.id} className="border-t border-slate-100">
                  <td className="px-3 py-2 font-bold"><span className="mr-2 inline-block h-2 w-3 rounded" style={{ background: r.color }} />{r.s?.name ?? r.id}</td>
                  <td className="px-3 py-2">{r.s ? <span className={`rounded px-2 py-0.5 text-xs ${STATUS_STYLE[r.s.status]}`}>{r.s.status}</span> : null}</td>
                  <td className="px-3 py-2 text-xs text-slate-600">{r.s?.openDate ?? "—"}</td>
                  <td className="px-3 py-2 font-bold text-blue-600">{rt.text}{rt.provisional ? <span className="ml-1 text-[10px] text-amber-700">잠정</span> : null}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </section>
    </div>
  );
}
