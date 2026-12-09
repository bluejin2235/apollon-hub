"use client";

import { useEffect, useState } from "react";
import { SampleBanner, pulseJson, usePulse } from "@/lib/online-pulse/client";
import { CHANNEL_LABEL, type PulseOutboxItem, type PulseProjectSummary } from "@/lib/online-pulse/types";

type AdminData = {
  source: "live" | "sample";
  uploadedAt: string | null;
  generatedAt: string;
  projects: PulseProjectSummary[];
  outbox: (PulseOutboxItem & { logStatus?: string })[];
  requests: { id: string; kind: string; project_id: string; status: string; error: string | null; requested_by_name: string | null; requested_at: string; applied_at: string | null }[];
};

const KIND_LABEL: Record<string, string> = { "end-warn": "종료 14일 전", closed: "종료 안내", surge: "급상승", create_project: "프로젝트 만들기", change_end: "종료일 변경" };
const REQ_LABEL: Record<string, string> = { pending: "반영 대기", applied: "반영 완료", failed: "반영 실패" };

function Box({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="rounded-xl border border-slate-200 bg-white p-4">
      <h3 className="text-sm font-bold text-slate-800">{title}</h3>
      <div className="mt-2 overflow-x-auto">{children}</div>
    </section>
  );
}

export default function AdminPage() {
  const { role, loading } = usePulse();
  const [d, setD] = useState<AdminData | null>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    if (role !== "admin") return;
    void pulseJson<AdminData & { error?: string }>("/api/online-pulse/admin").then((r) => {
      if (r.ok) setD(r.data);
      else setErr(r.data.error ?? "불러오지 못했습니다.");
    });
  }, [role]);

  if (loading) return <p className="text-sm text-slate-400">불러오는 중…</p>;
  if (role !== "admin") return <p className="text-sm text-slate-500">관리 화면은 관리자만 볼 수 있습니다.</p>;
  if (err) return <p className="text-sm text-rose-600">{err}</p>;
  if (!d) return <p className="text-sm text-slate-400">불러오는 중…</p>;

  const live = d.projects.filter((p) => p.status === "수집 중" || p.status === "곧 종료" || p.status === "준비");
  const igUsers = live.filter((p) => p.channels.includes("instagram"));
  const fails = d.projects.filter((p) => p.lastFailedAt);

  return (
    <div className="mx-auto max-w-5xl space-y-4">
      <SampleBanner source={d.source} />
      <Box title="① 채널 연결 · 토큰">
        <table className="w-full text-left text-sm">
          <thead className="text-xs text-slate-500"><tr><th className="py-1">채널</th><th>쓰는 프로젝트</th><th>상태</th></tr></thead>
          <tbody>
            {(["instagram", "naver", "youtube"] as const).map((c) => {
              const used = live.filter((p) => p.channels.includes(c));
              const bad = used.filter((p) => p.lastFailedAt && (!p.lastCollectedAt || p.lastFailedAt > p.lastCollectedAt));
              return (
                <tr key={c} className="border-t border-slate-100">
                  <td className="py-2 font-semibold">{CHANNEL_LABEL[c]}</td>
                  <td className="text-xs text-slate-600">{used.map((p) => p.name).join(", ") || "—"}</td>
                  <td>{bad.length ? <span className="rounded bg-rose-100 px-2 py-0.5 text-xs text-rose-700">최근 실패 {bad.length}건 (토큰·한도 확인)</span> : <span className="rounded bg-emerald-100 px-2 py-0.5 text-xs text-emerald-700">정상</span>}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
        <p className="mt-2 text-[11px] text-slate-400">토큰 값은 이 화면에 나오지 않습니다 (회사 PC의 .env 에만 있음).</p>
      </Box>

      <Box title="② 인스타 칸 (계정당 최근 7일 고유 태그 30개)">
        <p className="text-sm text-slate-700">인스타를 쓰는 진행 프로젝트 {igUsers.length}개 · 태그 합계 {igUsers.reduce((a, p) => a + p.tagCount, 0)}개 (겹치는 태그는 한 칸). 정확한 남은 칸은 각 프로젝트 › 해시태그 탭에서 봅니다.</p>
      </Box>

      <Box title="③ 수집 기록 · 실패">
        {fails.length === 0 ? <p className="text-sm text-slate-500">최근 실패가 없습니다.</p> : (
          <table className="w-full text-left text-sm">
            <thead className="text-xs text-slate-500"><tr><th className="py-1">프로젝트</th><th>마지막 실패</th><th>마지막 성공</th></tr></thead>
            <tbody>{fails.map((p) => <tr key={p.id} className="border-t border-slate-100"><td className="py-2 font-semibold">{p.name}</td><td>{p.lastFailedAt}</td><td>{p.lastCollectedAt ?? "—"}</td></tr>)}</tbody>
          </table>
        )}
      </Box>

      <Box title="④ 사람 · 권한">
        <table className="w-full text-left text-sm">
          <thead className="text-xs text-slate-500"><tr><th className="py-1">역할</th><th>누가</th><th>할 수 있는 일</th></tr></thead>
          <tbody>
            <tr className="border-t border-slate-100"><td className="py-2 font-semibold">관리자</td><td className="text-xs">허브 「슈퍼관리자」 계정</td><td className="text-xs">만들기 · 종료일 변경 · 관리 메뉴</td></tr>
            <tr className="border-t border-slate-100"><td className="py-2 font-semibold">열람자</td><td className="text-xs">허브 「중간관리자 · 멤버」</td><td className="text-xs">보기 · 리포트 PNG</td></tr>
            <tr className="border-t border-slate-100"><td className="py-2 font-semibold text-slate-400">고객사</td><td className="text-xs text-slate-400">나중에</td><td className="text-xs text-slate-400">지정한 프로젝트만 보기 (아직 없음)</td></tr>
          </tbody>
        </table>
        <p className="mt-2 text-[11px] text-slate-400">역할은 허브 계정(profiles)에서 읽고, 모든 요청은 서버에서 다시 확인합니다. 프로젝트별 알림 메일 주소는 가려서만 보입니다.</p>
      </Box>

      <Box title="⑤ 알림 메일 · 변경 요청 기록">
        <table className="w-full text-left text-sm">
          <thead className="text-xs text-slate-500"><tr><th className="py-1">날짜</th><th>종류</th><th>프로젝트</th><th>받는 사람</th><th>상태</th></tr></thead>
          <tbody>
            {d.outbox.map((o) => (
              <tr key={o.key} className="border-t border-slate-100">
                <td className="py-2 text-xs">{o.createdAt}</td>
                <td className="text-xs">{KIND_LABEL[o.kind] ?? o.kind}</td>
                <td className="text-xs">{o.projectId}</td>
                <td className="text-xs text-slate-500">{o.to.join(", ")}</td>
                <td className="text-xs">{o.sent ? "보냄" : o.logStatus === "failed" ? "실패" : "대기"}</td>
              </tr>
            ))}
            {d.requests.map((r) => (
              <tr key={r.id} className="border-t border-slate-100 bg-slate-50">
                <td className="py-2 text-xs">{r.requested_at.slice(0, 10)}</td>
                <td className="text-xs">{KIND_LABEL[r.kind] ?? r.kind}</td>
                <td className="text-xs">{r.project_id}</td>
                <td className="text-xs text-slate-500">{r.requested_by_name ?? ""}</td>
                <td className="text-xs">{REQ_LABEL[r.status] ?? r.status}{r.error ? ` — ${r.error}` : ""}</td>
              </tr>
            ))}
            {d.outbox.length + d.requests.length === 0 ? <tr><td colSpan={5} className="py-4 text-center text-xs text-slate-400">기록이 없습니다.</td></tr> : null}
          </tbody>
        </table>
        <p className="mt-2 text-[11px] text-slate-400">1차 메일: 종료 14일 전 · 급상승. 주간 메일은 1차에 넣지 않습니다.</p>
      </Box>
      <p className="text-xs text-slate-400">화면 데이터 갱신 {d.uploadedAt ? d.uploadedAt.slice(0, 16).replace("T", " ") : "예시"}</p>
    </div>
  );
}
