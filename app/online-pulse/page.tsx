"use client";

import Link from "next/link";
import { SampleBanner, STATUS_STYLE, daysLabel, ratioText, usePulse } from "@/lib/online-pulse/client";
import type { PulseProjectSummary } from "@/lib/online-pulse/types";

function Kpi({ label, value, sub, tone }: { label: string; value: string; sub?: string; tone?: string }) {
  return (
    <div className="rounded-xl border border-slate-200 bg-white px-4 py-3">
      <p className="text-xs text-slate-500">{label}</p>
      <p className={`mt-1 text-3xl font-bold ${tone ?? "text-blue-600"}`}>{value}</p>
      {sub ? <p className="mt-1 text-[11px] text-slate-400">{sub}</p> : null}
    </div>
  );
}

export default function OnlinePulseHome() {
  const { file, source, role, loading, error, uploadedAt } = usePulse();
  if (loading) return <p className="text-sm text-slate-400">불러오는 중…</p>;
  if (error || !file) return <p className="text-sm text-rose-600">{error ?? "데이터가 없습니다."}</p>;

  const ps = file.projects;
  const live = ps.filter((p) => p.status === "수집 중" || p.status === "곧 종료");
  const soon = ps.filter((p) => p.status === "곧 종료");
  const prep = ps.filter((p) => p.status === "준비");
  const ref = ps.filter((p) => p.status === "참고");
  const ended = ps.filter((p) => p.status === "종료");
  const errs = ps.filter((p) => p.status === "설정 오류");
  const failed = live.filter((p) => p.lastFailedAt && (!p.lastCollectedAt || p.lastFailedAt > p.lastCollectedAt));
  const ranked = [...live]
    .filter((p) => p.ratioToBaseline.value != null)
    .sort((a, b) => (b.ratioToBaseline.value ?? 0) - (a.ratioToBaseline.value ?? 0));
  const maxR = Math.max(...ranked.map((p) => p.ratioToBaseline.value ?? 0), 1);
  const lastOk = live.map((p) => p.lastCollectedAt).filter(Boolean).sort().pop();

  return (
    <div className="mx-auto max-w-5xl space-y-4">
      <SampleBanner source={source} />
      {failed.length > 0 ? (
        <div className="rounded-lg border border-rose-300 bg-rose-50 px-3 py-2 text-sm text-rose-800">
          ⚠ 수집 실패: {failed.map((p) => p.name).join(" · ")} —{" "}
          {role === "admin" ? (
            <Link href="/online-pulse/admin" className="font-semibold underline">관리 › 수집 기록에서 보기</Link>
          ) : (
            "관리자에게 알려 주세요"
          )}
        </div>
      ) : null}
      {errs.length > 0 ? (
        <div className="rounded-lg border border-rose-300 bg-rose-50 px-3 py-2 text-sm text-rose-800">
          설정 오류 {errs.length}건: {errs.map((p) => p.name).join(" · ")} (수집은 건너뜀)
        </div>
      ) : null}

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Kpi label="수집 중 프로젝트" value={String(live.length)} sub={`곧 종료 ${soon.length} 포함 · 준비 ${prep.length} · 종료 ${ended.length} · 참고 ${ref.length} 별도`} />
        <Kpi label="곧 종료 (14일 안)" value={String(soon.length)} tone="text-orange-600" sub={soon[0] ? `${soon[0].name} · ${daysLabel(soon[0])}` : undefined} />
        <Kpi label="가장 큰 ○배" value={file.card.topRatio != null ? `${file.card.topRatio}배` : "—"} sub="수집 중·곧 종료 · 오픈 전 대비" />
        <div className="flex items-center justify-end">
          {role === "admin" ? (
            <Link href="/online-pulse/projects?new=1" className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700">
              + 새 프로젝트
            </Link>
          ) : null}
        </div>
      </div>

      <div className="grid gap-4 md:grid-cols-5">
        <section className="rounded-xl border border-slate-200 bg-white p-4 md:col-span-3">
          <h3 className="text-sm font-bold text-slate-800">① 수집 중 · ○배 순위</h3>
          {live.length === 0 ? (
            <p className="mt-6 text-sm text-slate-500">
              수집 중인 프로젝트가 없습니다.{role === "admin" ? " 새 프로젝트를 만들면 시작일 새벽부터 수집합니다." : ""}
            </p>
          ) : (
            <ul className="mt-3 divide-y divide-slate-100">
              {(ranked.length ? ranked : live).map((p: PulseProjectSummary) => {
                const r = ratioText(p);
                return (
                  <li key={p.id}>
                    <Link href={`/online-pulse/projects/${encodeURIComponent(p.id)}`} className="flex items-center gap-3 py-2.5 text-sm hover:bg-slate-50">
                      <b className="w-28 shrink-0 truncate text-slate-800">{p.name}</b>
                      <span className={`rounded-md px-2 py-0.5 text-xs font-semibold ${STATUS_STYLE[p.status]}`}>{p.status}</span>
                      <span className="h-3 flex-1 rounded-full bg-slate-100">
                        <span
                          className="block h-3 rounded-full bg-blue-500"
                          style={{ width: `${Math.max(4, ((p.ratioToBaseline.value ?? 0) / maxR) * 100)}%` }}
                        />
                      </span>
                      <span className="w-24 shrink-0 text-right font-bold text-blue-600">
                        {r.text}
                        {r.provisional ? <span className="ml-1 rounded bg-amber-100 px-1 text-[10px] text-amber-700">잠정 {r.weeks}주</span> : null}
                      </span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
          <p className="mt-2 text-[11px] text-slate-400">
            ○배 = 오픈 전 12주 평균 대비 오픈 뒤 4주 평균 (네이버 데이터랩). 오픈 뒤 4주가 안 차면 「잠정」. 값이 없으면 이유를 적습니다.
          </p>
          {ref.length > 0 ? (
            <p className="mt-2 border-t border-dashed border-slate-200 pt-2 text-[11px] text-slate-500">
              참고(옛 작품 {ref.length}개)는 순위에 넣지 않습니다 → <Link href="/online-pulse/compare" className="font-semibold text-blue-600 underline">비교에서 보기</Link>
            </p>
          ) : null}
        </section>

        <section className="rounded-xl border border-slate-200 bg-white p-4 md:col-span-2">
          <h3 className="text-sm font-bold text-slate-800">② 곧 종료 · 시작 예정</h3>
          <ul className="mt-3 space-y-2 text-sm">
            {soon.map((p) => (
              <li key={p.id} className="flex items-center gap-2">
                <span className="rounded-md bg-orange-100 px-2 py-0.5 text-xs font-semibold text-orange-700">{daysLabel(p)}</span>
                <Link href={`/online-pulse/projects/${encodeURIComponent(p.id)}`} className="truncate hover:underline">{p.name}</Link>
                <span className="text-xs text-slate-400">종료 {p.collectEnd}</span>
              </li>
            ))}
            {prep.map((p) => (
              <li key={p.id} className="flex items-center gap-2">
                <span className="rounded-md bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-700">준비</span>
                <Link href={`/online-pulse/projects/${encodeURIComponent(p.id)}`} className="truncate hover:underline">{p.name}</Link>
                <span className="text-xs text-slate-400">수집 시작 {p.collectStart}</span>
              </li>
            ))}
            {soon.length + prep.length === 0 ? <li className="text-slate-400">지금 챙길 일정이 없습니다.</li> : null}
          </ul>
          <p className="mt-3 text-[11px] text-slate-400">종료 14일 전과 종료 다음 날 회사 메일이 갑니다.{role === "admin" ? " 연장은 프로젝트 › 설정 탭." : ""}</p>
        </section>
      </div>

      <p className="text-xs text-slate-400">
        마지막 수집 성공 {lastOk ?? "—"} · 화면 데이터 갱신 {uploadedAt ? uploadedAt.slice(0, 16).replace("T", " ") : "예시"} · 수집은 매일 새벽 1회
      </p>
    </div>
  );
}
