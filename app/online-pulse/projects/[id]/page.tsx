"use client";

import Link from "next/link";
import { use, useEffect, useMemo, useRef, useState } from "react";
import { Legend, LineChart, PALETTE } from "@/lib/online-pulse/charts";
import { STATUS_STYLE, SampleBanner, pulseJson, ratioText, usePulse } from "@/lib/online-pulse/client";
import { CHANNEL_LABEL, type PulseProjectDetail } from "@/lib/online-pulse/types";

const TABS = ["요약", "추이", "게시물", "해시태그", "채널", "언어", "리포트", "설정"] as const;
type Tab = (typeof TABS)[number];

const dayNum = (d: string) => Math.floor(new Date(`${d}T00:00:00Z`).getTime() / 86400000);
const dayStr = (n: number) => new Date(n * 86400000).toISOString().slice(0, 10).slice(2);

const METRIC_LABEL: Record<string, string> = {
  weekly_index_last: "네이버 검색 관심 지수 (주간)",
  ig_posts_merged: "인스타 (인기 게시물 최대 50건 표본)",
  yt_posts: "유튜브 (상위 50개 영상 기준)"
};

function Box({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="rounded-xl border border-slate-200 bg-white p-4">
      <h3 className="text-sm font-bold text-slate-800">{title}</h3>
      <div className="mt-2">{children}</div>
    </section>
  );
}

/** 브라우저에서 리포트 PNG 만들기 (서버 없음): 캔버스에 직접 그려 내려받기 */
function makeReportPng(p: PulseProjectDetail, ratio: string) {
  const W = 1200;
  const H = 630;
  const c = document.createElement("canvas");
  c.width = W;
  c.height = H;
  const g = c.getContext("2d");
  if (!g) return;
  g.fillStyle = "#ffffff";
  g.fillRect(0, 0, W, H);
  g.fillStyle = "#1e3a8a";
  g.fillRect(0, 0, W, 90);
  g.fillStyle = "#fff";
  g.font = "bold 34px sans-serif";
  g.fillText(`${p.name} · 온라인 반응 리포트`, 40, 58);
  g.fillStyle = "#0f172a";
  g.font = "bold 90px sans-serif";
  g.fillText(ratio, 40, 230);
  g.font = "26px sans-serif";
  g.fillStyle = "#475569";
  g.fillText("오픈 전 12주 평균 대비 오픈 뒤 평균 (네이버 검색 관심)", 40, 275);
  g.font = "22px sans-serif";
  g.fillText(`상태 ${p.status} · 오픈 ${p.openDate ?? "—"} · 수집 ${p.collectStart ?? "—"} ~ ${p.collectEnd ?? "—"}`, 40, 330);
  g.fillText(`채널 ${p.channels.map((x) => CHANNEL_LABEL[x]).join(" · ") || "—"}`, 40, 365);
  const s = (p.series ?? []).find((x) => x.channel === "naver") ?? (p.series ?? [])[0];
  if (s && s.points.length > 1) {
    const x0 = 40, y0 = 400, w = W - 80, h = 170;
    const ys = s.points.map((q) => q.value);
    const max = Math.max(...ys, 1);
    g.strokeStyle = "#e2e8f0";
    g.strokeRect(x0, y0, w, h);
    g.strokeStyle = "#2563eb";
    g.lineWidth = 3;
    g.beginPath();
    s.points.forEach((q, i) => {
      const x = x0 + (i / (s.points.length - 1)) * w;
      const y = y0 + h - (q.value / max) * (h - 10);
      if (i === 0) g.moveTo(x, y);
      else g.lineTo(x, y);
    });
    g.stroke();
  }
  g.fillStyle = "#94a3b8";
  g.font = "16px sans-serif";
  g.fillText("아폴론이머시브웍스 · 허브 온라인 반응(측2) · 게시물 본문·작성자는 저장하지 않습니다", 40, 612);
  const a = document.createElement("a");
  a.download = `${p.id}_온라인반응.png`;
  a.href = c.toDataURL("image/png");
  a.click();
}

export default function ProjectDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { role, source } = usePulse();
  const [p, setP] = useState<PulseProjectDetail | null>(null);
  const [state, setState] = useState<"loading" | "missing" | "error" | "ok">("loading");
  const [tab, setTab] = useState<Tab>("요약");
  const [newEnd, setNewEnd] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const alive = useRef(true);

  useEffect(() => {
    alive.current = true;
    void pulseJson<{ project?: PulseProjectDetail }>(`/api/online-pulse/projects/${encodeURIComponent(id)}`).then((r) => {
      if (!alive.current) return;
      if (r.status === 404) setState("missing");
      else if (!r.ok || !r.data.project) setState("error");
      else {
        setP(r.data.project);
        setState("ok");
      }
    });
    return () => {
      alive.current = false;
    };
  }, [id]);

  const tabs = TABS.filter((t) => t !== "설정" || (role === "admin" && p && !p.readOnly && p.status !== "참고"));

  const series = useMemo(() => {
    if (!p?.series) return [];
    return p.series.map((s, i) => ({
      name: `${CHANNEL_LABEL[s.channel as keyof typeof CHANNEL_LABEL] ?? s.channel} · ${METRIC_LABEL[s.metric] ?? s.metric}`,
      color: PALETTE[i % PALETTE.length],
      points: s.points.map((q) => ({ x: dayNum(q.date), y: q.value }))
    }));
  }, [p]);

  if (state === "loading") return <p className="text-sm text-slate-400">불러오는 중…</p>;
  if (state === "missing") return <p className="text-sm text-slate-500">없는 프로젝트입니다. <Link href="/online-pulse/projects" className="underline">목록으로</Link></p>;
  if (state === "error" || !p) return <p className="text-sm text-rose-600">불러오지 못했습니다.</p>;

  const r = ratioText(p);
  const open = p.openDate ? dayNum(p.openDate) : undefined;

  async function changeEnd() {
    if (!p) return;
    setMsg(null);
    const res = await pulseJson<{ error?: string }>("/api/online-pulse/requests", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ kind: "change_end", projectId: p.id, collectEnd: newEnd })
    });
    setMsg(res.ok ? "요청을 저장했습니다. 회사 PC가 다음 수집 때 반영합니다 (반영 대기)." : res.data.error ?? "저장하지 못했습니다.");
  }

  return (
    <div className="mx-auto max-w-5xl space-y-4">
      <SampleBanner source={source} />
      <div className="flex flex-wrap items-center gap-3">
        <Link href="/online-pulse/projects" className="text-xs text-slate-500 hover:underline">← 프로젝트</Link>
        <h1 className="text-xl font-bold text-slate-900">{p.name}</h1>
        <span className={`rounded-md px-2 py-0.5 text-xs font-semibold ${STATUS_STYLE[p.status]}`}>{p.status}</span>
        {p.readOnly ? <span className="text-xs text-purple-600">읽기 전용 (옛 작품)</span> : null}
        <span className="ml-auto text-xs text-slate-500">
          오픈 {p.openDate ?? "—"} · 수집 {p.collectStart ?? "—"} ~ {p.collectEnd ?? "—"}
        </span>
      </div>

      <nav className="flex flex-wrap gap-1 border-b border-slate-200">
        {tabs.map((t) => (
          <button key={t} onClick={() => setTab(t)} className={`px-3 py-2 text-sm ${tab === t ? "border-b-2 border-blue-600 font-bold text-blue-700" : "text-slate-500 hover:text-slate-800"}`}>
            {t}
          </button>
        ))}
      </nav>

      {tab === "요약" ? (
        <div className="grid gap-4 md:grid-cols-3">
          <Box title="○배 (오픈 전 대비)">
            <p className="text-4xl font-bold text-blue-600">{r.text}</p>
            {r.provisional ? <p className="mt-1 text-xs text-amber-700">잠정 — 오픈 뒤 {r.weeks}주만 반영 (4주가 차면 확정)</p> : null}
            {p.ratioToBaseline.value == null && p.ratioToBaseline.reason ? <p className="mt-1 text-xs text-slate-500">{p.ratioToBaseline.reason}</p> : null}
          </Box>
          <Box title="수집 상태">
            <ul className="space-y-1 text-sm text-slate-700">
              <li>마지막 수집 성공: {p.lastCollectedAt ?? "—"}</li>
              <li>마지막 실패: {p.lastFailedAt ?? "없음"}</li>
              {p.daysLeft != null && p.daysLeft >= 0 && p.status !== "준비" ? <li>종료까지 D-{p.daysLeft}</li> : null}
            </ul>
          </Box>
          <Box title="채널 · 태그">
            <p className="text-sm text-slate-700">{p.channels.map((c) => CHANNEL_LABEL[c]).join(" · ") || "—"}</p>
            <p className="mt-1 text-xs text-slate-500">태그 {p.tagCount}개 · 관리자 {p.admins.join(", ") || "—"}</p>
          </Box>
          <div className="md:col-span-3">
            <Box title="추이">
              <LineChart series={series} xLabel={dayStr} vline={open != null ? { x: open, label: "오픈" } : undefined} />
              <Legend items={series} />
            </Box>
          </div>
          {p.notes?.length ? (
            <div className="md:col-span-3 rounded-lg bg-slate-50 p-3 text-xs text-slate-500">{p.notes.map((n) => <p key={n}>· {n}</p>)}</div>
          ) : null}
        </div>
      ) : null}

      {tab === "추이" ? (
        <Box title="채널별 추이">
          {series.length === 0 ? <p className="text-sm text-slate-400">추이 데이터가 없습니다.</p> : (
            <>
              <LineChart series={series} height={280} xLabel={dayStr} vline={open != null ? { x: open, label: "오픈" } : undefined} />
              <Legend items={series} />
              <p className="mt-2 text-xs text-slate-400">인스타는 「인기 게시물 최대 50건 표본」, 유튜브는 「상위 50개 영상 기준」(전체 수가 아님)이며, 같은 태그·같은 주기끼리만 비교합니다. 이어진 날짜가 아닌 점은 수집이 빠진 날입니다.</p>
            </>
          )}
        </Box>
      ) : null}

      {tab === "게시물" ? (
        <Box title="급상승 게시물 (유튜브만)">
          {p.hotPosts?.length ? (
            <ul className="divide-y divide-slate-100 text-sm">
              {p.hotPosts.map((h) => (
                <li key={h.videoId} className="flex items-center gap-3 py-2">
                  <span className="rounded bg-red-100 px-2 py-0.5 text-xs text-red-700">유튜브</span>
                  <span className="text-slate-700">{h.publishedAt ?? "—"}</span>
                  <b className="ml-auto text-slate-900">{h.views != null ? `조회 ${h.views.toLocaleString()}` : "조회 —"}</b>
                  {h.url ? <a href={h.url} target="_blank" rel="noreferrer" className="text-xs text-blue-600 underline">열기</a> : null}
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-slate-500">보여 줄 게시물이 없습니다. 인스타는 공식 API 약속에 따라 게시물 목록·본문·링크를 저장하지 않습니다.</p>
          )}
        </Box>
      ) : null}

      {tab === "해시태그" ? (
        <div className="grid gap-4 md:grid-cols-2">
          <Box title="기준선 태그 (오픈 전부터)">
            <p className="flex flex-wrap gap-2 text-sm">{(p.baselineTags ?? []).map((t) => <span key={t} className="rounded-full bg-blue-50 px-3 py-1 text-blue-700">#{t}</span>)}{!p.baselineTags?.length ? <span className="text-slate-400">없음</span> : null}</p>
          </Box>
          <Box title="작품 태그 (오픈 뒤)">
            <p className="flex flex-wrap gap-2 text-sm">{(p.workTags ?? []).map((t) => <span key={t} className="rounded-full bg-emerald-50 px-3 py-1 text-emerald-700">#{t}</span>)}{!p.workTags?.length ? <span className="text-slate-400">없음</span> : null}</p>
          </Box>
          {p.instagramSlots ? (
            <div className="md:col-span-2">
              <Box title="인스타 조회 칸 (계정당 최근 7일 고유 태그 30개)">
                <p className="text-sm text-slate-700">쓴 칸 {p.instagramSlots.used} / {p.instagramSlots.limit} · 남은 칸 <b>{p.instagramSlots.left}</b></p>
              </Box>
            </div>
          ) : null}
        </div>
      ) : null}

      {tab === "채널" ? (
        <Box title="채널별 상태">
          <table className="w-full text-sm">
            <tbody>
              {(["instagram", "naver", "youtube"] as const).map((c) => (
                <tr key={c} className="border-t border-slate-100">
                  <td className="py-2 font-semibold">{CHANNEL_LABEL[c]}</td>
                  <td className="py-2 text-slate-600">{p.channels.includes(c) ? "사용 중" : "쓰지 않음"}</td>
                  <td className="py-2 text-xs text-slate-500">
                    {c === "youtube" && p.youtubeSearchToday ? `오늘 검색 ${p.youtubeSearchToday.used}/${p.youtubeSearchToday.limit}` : ""}
                    {(p.recentFailures ?? []).filter((f) => f.channel === c).map((f) => f.status).join(", ")}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="mt-2 text-xs text-slate-400">틱톡 · X 는 1차에서 제외했습니다.</p>
        </Box>
      ) : null}

      {tab === "언어" ? (
        <Box title="나라 · 언어">
          <p className="text-2xl font-bold text-slate-400">알 수 없음</p>
          <p className="mt-2 text-sm text-slate-600">{p.language?.note ?? "인스타 공식 API가 나라·언어·위치를 주지 않아 알 수 없습니다."}</p>
        </Box>
      ) : null}

      {tab === "리포트" ? (
        <Box title="리포트 이미지 (PNG)">
          <p className="text-sm text-slate-600">지금 화면의 숫자로 이 브라우저에서 바로 그립니다. 서버로 보내지 않습니다.</p>
          <button onClick={() => makeReportPng(p, r.text)} className="mt-3 rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700">PNG 내려받기</button>
          {p.monthlyReport ? (
            <p className="mt-3 text-xs text-slate-500">월 리포트 계산 {p.monthlyReport.version ?? ""} · 기준 단어 {p.monthlyReport.baselineWord ?? "—"}</p>
          ) : null}
          {p.referenceNote ? <p className="mt-2 text-xs text-purple-700">{p.referenceNote}</p> : null}
        </Box>
      ) : null}

      {tab === "설정" && role === "admin" ? (
        <Box title="수집 끝 날짜 바꾸기 (연장·단축)">
          <div className="flex flex-wrap items-center gap-2">
            <input type="date" value={newEnd} onChange={(e) => setNewEnd(e.target.value)} className="rounded-lg border border-slate-300 px-3 py-2 text-sm" />
            <button onClick={() => void changeEnd()} disabled={!newEnd} className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white disabled:bg-slate-300">요청 저장</button>
          </div>
          <p className="mt-2 text-xs text-slate-500">지금 끝 날짜 {p.collectEnd ?? "—"}. 요청은 회사 PC가 다음 수집 때 반영합니다.</p>
          {msg ? <p className="mt-2 rounded bg-slate-50 px-3 py-2 text-xs text-slate-700">{msg}</p> : null}
        </Box>
      ) : null}
    </div>
  );
}
