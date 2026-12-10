"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";

type Project = {
  id: string; code: string; name: string; type: string; status: string; note: string | null;
  sv_user_id: string | null; cd_user_id: string | null; sv_name: string; cd_name: string;
};
type Staff = { id: string; name: string; dept: string | null; position: string | null };

const input = "rounded-lg border border-slate-300 px-2 py-1.5 text-sm outline-none focus:border-blue-500";
const STATUS_STYLE: Record<string, string> = {
  상시: "bg-slate-100 text-slate-600", 진행중: "bg-emerald-100 text-emerald-700", 종료: "bg-slate-200 text-slate-500", 예정: "bg-amber-100 text-amber-700"
};

async function call(url: string, method?: string, body?: unknown) {
  const res = await fetch(url, {
    method, credentials: "same-origin",
    headers: body ? { "Content-Type": "application/json" } : undefined, body: body ? JSON.stringify(body) : undefined
  });
  return { ok: res.ok, status: res.status, data: (await res.json().catch(() => ({}))) as Record<string, unknown> };
}

export default function LeaveProjectsPage() {
  const [projects, setProjects] = useState<Project[]>([]);
  const [types, setTypes] = useState<string[]>([]);
  const [statuses, setStatuses] = useState<string[]>([]);
  const [staff, setStaff] = useState<Staff[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [fStatus, setFStatus] = useState("");
  const [fType, setFType] = useState("");
  const [q, setQ] = useState("");
  const [add, setAdd] = useState({ code: "", name: "", type: "", status: "진행중" });

  const load = useCallback(async () => {
    const [p, s] = await Promise.all([call("/api/leave/projects"), call("/api/leave/staff")]);
    if (p.status === 403 || p.status === 401) return setErr("아직 공개 전입니다. (오픈 전에는 대표만 볼 수 있습니다)");
    if (!p.ok) return setErr(String(p.data.error ?? "불러오지 못했습니다."));
    setProjects((p.data.projects as Project[]) ?? []);
    setTypes((p.data.types as string[]) ?? []);
    setStatuses((p.data.statuses as string[]) ?? []);
    setStaff((s.data.staff as Staff[]) ?? []);
  }, []);
  useEffect(() => { void load(); }, [load]);

  // SV 후보 = 임원·팀장 (직원_승인자.md 기준). CD 는 전 직원 중에서 고른다.
  const svCandidates = useMemo(() => staff.filter((s) => ["대표", "이사", "팀장"].includes(s.position ?? "")), [staff]);
  const shown = projects.filter((p) => (!fStatus || p.status === fStatus) && (!fType || p.type === fType) && (!q || `${p.code} ${p.name}`.toLowerCase().includes(q.toLowerCase())));

  async function patch(id: string, body: Record<string, unknown>) {
    const r = await call("/api/leave/projects", "PATCH", { id, ...body });
    setMsg(r.ok ? "저장했습니다." : String(r.data.error ?? "저장하지 못했습니다."));
    if (r.ok) void load();
  }
  async function addProject() {
    const r = await call("/api/leave/projects", "POST", add);
    setMsg(r.ok ? "프로젝트를 추가했습니다." : String(r.data.error ?? "저장하지 못했습니다."));
    if (r.ok) { setAdd({ code: "", name: "", type: "", status: "진행중" }); void load(); }
  }

  if (err) return <p className="rounded-xl border border-slate-200 bg-white p-6 text-center text-sm text-slate-600">{err}</p>;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-baseline gap-3">
        <h1 className="text-xl font-bold text-slate-900">프로젝트 리스트</h1>
        <span className="rounded bg-purple-100 px-2 py-0.5 text-xs text-purple-700">오픈 전 · 대표만 보임</span>
        <Link href="/leave" className="text-xs text-slate-500 underline">연차대장으로</Link>
        <span className="ml-auto text-xs text-slate-500">{shown.length} / {projects.length}건</span>
      </div>
      <p className="text-xs text-slate-500">휴일 근무 신청은 이 목록에서 프로젝트를 고르고, 그 프로젝트의 SV · CD 로 승인 경로가 정해집니다. SV · CD 가 비어 있으면 대표가 대신 승인합니다.</p>
      {msg ? <p className="rounded-lg bg-blue-50 px-3 py-2 text-xs text-blue-700">{msg}</p> : null}

      <div className="flex flex-wrap gap-2">
        <input className={input} placeholder="코드·이름 찾기" value={q} onChange={(e) => setQ(e.target.value)} />
        <select className={input} value={fType} onChange={(e) => setFType(e.target.value)}>
          <option value="">Type 전체</option>
          {types.map((t) => <option key={t} value={t}>{t}</option>)}
        </select>
        <select className={input} value={fStatus} onChange={(e) => setFStatus(e.target.value)}>
          <option value="">Status 전체</option>
          {statuses.map((s) => <option key={s} value={s}>{s}</option>)}
        </select>
      </div>

      <section className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
        <table className="w-full text-left text-sm">
          <thead className="bg-slate-50 text-xs text-slate-500">
            <tr>{["코드", "프로젝트명", "Type", "Status", "SV", "CD", "비고"].map((h) => <th key={h} className="whitespace-nowrap px-3 py-2 font-semibold">{h}</th>)}</tr>
          </thead>
          <tbody>
            {shown.map((p) => (
              <tr key={p.id} className="border-t border-slate-100 align-top">
                <td className="whitespace-nowrap px-3 py-2 font-mono text-xs font-bold text-slate-700">{p.code}</td>
                <td className="px-3 py-2 text-slate-800">{p.name}</td>
                <td className="whitespace-nowrap px-3 py-2 text-xs text-slate-600">{p.type}</td>
                <td className="px-3 py-2">
                  <select className={`rounded px-2 py-1 text-xs font-semibold ${STATUS_STYLE[p.status] ?? ""}`} value={p.status} onChange={(e) => void patch(p.id, { status: e.target.value })}>
                    {statuses.map((s) => <option key={s} value={s}>{s}</option>)}
                  </select>
                </td>
                <td className="px-3 py-2">
                  <select className={input} value={p.sv_user_id ?? ""} onChange={(e) => void patch(p.id, { svUserId: e.target.value || null })}>
                    <option value="">비어 있음 (대표가 대신)</option>
                    {svCandidates.map((s) => <option key={s.id} value={s.id}>{s.name} {s.position}</option>)}
                  </select>
                </td>
                <td className="px-3 py-2">
                  <select className={input} value={p.cd_user_id ?? ""} onChange={(e) => void patch(p.id, { cdUserId: e.target.value || null })}>
                    <option value="">비어 있음 (대표가 대신)</option>
                    {staff.map((s) => <option key={s.id} value={s.id}>{s.name} {s.position}</option>)}
                  </select>
                </td>
                <td className="px-3 py-2 text-xs text-slate-500">{p.note}</td>
              </tr>
            ))}
            {shown.length === 0 ? <tr><td colSpan={7} className="py-6 text-center text-xs text-slate-400">조건에 맞는 프로젝트가 없습니다.</td></tr> : null}
          </tbody>
        </table>
      </section>

      <section className="rounded-xl border border-slate-200 bg-white p-4">
        <h2 className="text-sm font-bold text-slate-800">프로젝트 추가</h2>
        <div className="mt-2 flex flex-wrap gap-2">
          <input className={`${input} w-28 font-mono`} placeholder="코드 6자리" maxLength={6} value={add.code} onChange={(e) => setAdd({ ...add, code: e.target.value.toUpperCase() })} />
          <input className={`${input} w-72`} placeholder="프로젝트 이름" value={add.name} onChange={(e) => setAdd({ ...add, name: e.target.value })} />
          <select className={input} value={add.type} onChange={(e) => setAdd({ ...add, type: e.target.value })}>
            <option value="">Type 고르기</option>
            {types.map((t) => <option key={t} value={t}>{t}</option>)}
          </select>
          <select className={input} value={add.status} onChange={(e) => setAdd({ ...add, status: e.target.value })}>
            {statuses.map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
          <button type="button" onClick={() => void addProject()} className="rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white">추가</button>
        </div>
      </section>
    </div>
  );
}
