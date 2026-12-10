"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { LEAVE_TYPE_LABEL, type LeaveType } from "@/lib/leave/rules";
import { fmtDays } from "@/lib/leave/format";

import { CONGRATS_TABLE, congratsLabel } from "@/lib/leave/congrats";

type Req = {
  id: string; leave_type: LeaveType; start_on: string; end_on: string; days: number; status: string;
  annual_days: number | null; sick_days: number | null; sick_pay_ratio: number | null; reason: string | null;
};
type Weekend = {
  id: string; user_id: string; work_on: string; reason: string | null; project: string | null; status: string;
  sv_approved_at: string | null; leader_approved_at: string | null; hours: number | null; refresh_days: number | null; expires_on: string | null;
};

const WSTATUS: Record<string, string> = { requested: "승인 대기", approved: "승인됨 (근무 후 기록)", done: "기록 완료", rejected: "거절", cancelled: "취소" };
const input = "rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-blue-500";

async function api<T>(url: string, init?: RequestInit): Promise<{ ok: boolean; data: T }> {
  const res = await fetch(url, { credentials: "same-origin", ...init });
  return { ok: res.ok, data: (await res.json().catch(() => ({}))) as T };
}
const post = (url: string, body: unknown) => api<{ error?: string } & Record<string, unknown>>(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

export default function ApplyPage() {
  const [reqs, setReqs] = useState<Req[]>([]);
  const [mine, setMine] = useState<Weekend[]>([]);
  const [forApproval, setForApproval] = useState<Weekend[]>([]);
  const [msg, setMsg] = useState<string | null>(null);
  const [type, setType] = useState<LeaveType>("annual");
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [wOn, setWOn] = useState("");
  const [wReason, setWReason] = useState("");
  const [wProject, setWProject] = useState("");
  const [wSv, setWSv] = useState("");
  const [svList, setSvList] = useState<{ id: string; name: string; position: string }[]>([]);
  const [rec, setRec] = useState<Record<string, { hours: string; note: string }>>({});

  const [staff, setStaff] = useState<{ id: string; name: string; dept: string | null; position: string | null }[]>([]);
  const [forUser, setForUser] = useState(""); // 대신 신청 대상 (비우면 본인)
  const [cKind, setCKind] = useState<string>(CONGRATS_TABLE[0].kind);
  const [cEvent, setCEvent] = useState("");
  const [cStart, setCStart] = useState("");
  const [cDays, setCDays] = useState("");
  const [sType, setSType] = useState<LeaveType>("sick_other");
  const [sStart, setSStart] = useState("");
  const [sEnd, setSEnd] = useState("");
  const [sReason, setSReason] = useState("");

  const load = useCallback(async () => {
    const [a, b, c] = await Promise.all([api<{ requests: Req[] }>("/api/leave/requests"), api<{ mine: Weekend[]; forApproval: Weekend[]; svCandidates: { id: string; name: string; position: string }[] }>("/api/leave/weekend"), api<{ staff: typeof staff }>("/api/leave/staff")]);
    setStaff(c.data.staff ?? []);
    setReqs(a.data.requests ?? []);
    setMine(b.data.mine ?? []);
    setForApproval(b.data.forApproval ?? []);
    setSvList(b.data.svCandidates ?? []);
  }, []);
  useEffect(() => { void load(); }, [load]);

  async function submitLeave() {
    const r = await post("/api/leave/requests", { leaveType: type, startOn: start, endOn: type.startsWith("half") || type === "birthday_half" ? start : end || start });
    setMsg(r.ok ? `신청 완료 (${fmtDays(r.data.days as number)}일)${r.data.warnNegative ? " — 잔여연차가 모자라 마이너스가 됩니다 (대표에게 알림)" : ""}${r.data.notion === "failed" ? " · 노션 일정은 아직 못 만들었습니다" : ""}` : String(r.data.error ?? "실패"));
    if (r.ok) void load();
  }
  const done = (r: { ok: boolean; data: { error?: string } & Record<string, unknown> }, what: string) => {
    setMsg(r.ok ? `${what} 완료 (${r.data.startOn}${r.data.endOn !== r.data.startOn ? ` ~ ${r.data.endOn}` : ""}, ${fmtDays(r.data.days as number)}일)${r.data.notion === "failed" ? " · 노션 일정은 아직 못 만들었습니다" : ""}` : String(r.data.error ?? "실패"));
    if (r.ok) void load();
  };
  async function submitCongrats() {
    done(await post("/api/leave/requests", { leaveType: "congrats", congratsKind: cKind, eventOn: cEvent, startOn: cStart, wantDays: cDays ? Number(cDays) : undefined, forUserId: forUser || undefined }), "경조휴가 신청");
  }
  async function submitSick() {
    done(await post("/api/leave/requests", { leaveType: sType, startOn: sStart, endOn: sEnd || sStart, reason: sReason, forUserId: forUser || undefined }), "병가 등록");
  }
  async function act(id: string, action: string, extra: Record<string, unknown> = {}) {
    const r = await post(`/api/leave/weekend/${id}`, { action, ...extra });
    setMsg(r.ok ? "처리했습니다." : String(r.data.error ?? "실패"));
    void load();
  }

  return (
    <div className="space-y-4">
      <div className="flex items-baseline gap-3">
        <h1 className="text-xl font-bold text-slate-900">신청</h1>
        <Link href="/leave" className="text-xs text-blue-600 underline">← 연차대장</Link>
      </div>
      {msg ? <p className="rounded-lg bg-slate-100 px-3 py-2 text-sm text-slate-700">{msg}</p> : null}

      <section className="rounded-xl border border-slate-200 bg-white p-4">
        <h2 className="text-sm font-bold">연차 · 반차 (승인 없이 바로 확정)</h2>
        <div className="mt-3 flex flex-wrap items-end gap-2">
          <select className={input} value={type} onChange={(e) => setType(e.target.value as LeaveType)}>
            {(["annual", "half_am", "half_pm", "birthday_half"] as LeaveType[]).map((t) => <option key={t} value={t}>{LEAVE_TYPE_LABEL[t]}</option>)}
          </select>
          <input type="date" className={input} value={start} onChange={(e) => setStart(e.target.value)} />
          {!type.startsWith("half") && type !== "birthday_half" ? <><span className="text-xs text-slate-400">~</span><input type="date" className={input} value={end} onChange={(e) => setEnd(e.target.value)} /></> : null}
          <button onClick={() => void submitLeave()} disabled={!start} className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white disabled:bg-slate-300">신청</button>
        </div>
        <ul className="mt-3 divide-y divide-slate-100 text-sm">
          {reqs.map((r) => (
            <li key={r.id} className="flex items-center gap-3 py-2">
              <span className="w-24 text-xs">{LEAVE_TYPE_LABEL[r.leave_type]}</span>
              <span className="text-xs text-slate-600">{r.start_on}{r.end_on !== r.start_on ? ` ~ ${r.end_on}` : ""}</span>
              <b>{fmtDays(r.days)}일</b>
              {r.leave_type.startsWith("sick") ? <span className="text-xs text-slate-500">{r.annual_days === null ? "대표가 나누는 중" : `연차 ${fmtDays(r.annual_days)} + 병가 ${fmtDays(r.sick_days)} (급여 ${Math.round(Number(r.sick_pay_ratio ?? 0) * 100)}%)`}{r.reason ? ` · ${r.reason}` : ""}</span> : null}
              <span className="text-xs text-slate-400">{r.status === "cancelled" ? "취소됨" : ""}</span>
              {r.status === "confirmed" ? <button className="ml-auto text-xs text-rose-600 underline" onClick={() => void api(`/api/leave/requests?id=${r.id}`, { method: "DELETE" }).then(load)}>취소</button> : null}
            </li>
          ))}
        </ul>
      </section>

      <section className="rounded-xl border border-slate-200 bg-white p-4">
        <h2 className="text-sm font-bold">경조휴가 (본인 또는 동료가 대신 신청 · 승인 없이 바로 확정)</h2>
        <p className="mt-1 text-xs text-slate-500">경조사일부터 바로 이어서 씁니다. 중간 휴일도 일수에 포함, 1일짜리는 평일일 때만. 배우자 출산 10일은 평일만 세고 3회까지 나누어 쓸 수 있으며 출산일로부터 120일 안에 시작해야 합니다.</p>
        <div className="mt-3 flex flex-wrap items-end gap-2">
          <select className={input} value={forUser} onChange={(e) => setForUser(e.target.value)}>
            <option value="">본인</option>
            {staff.map((s) => <option key={s.id} value={s.id}>{s.name} 대신 신청</option>)}
          </select>
          <select className={input} value={cKind} onChange={(e) => setCKind(e.target.value)}>
            {CONGRATS_TABLE.map((r) => <option key={r.kind} value={r.kind}>{congratsLabel(r)}</option>)}
          </select>
          <label className="text-xs text-slate-500">{cKind === "birth_spouse" ? "출산일" : "경조사일"}<input type="date" className={`${input} ml-1`} value={cEvent} onChange={(e) => setCEvent(e.target.value)} /></label>
          {cKind === "birth_spouse" ? (
            <>
              <label className="text-xs text-slate-500">시작일<input type="date" className={`${input} ml-1`} value={cStart} onChange={(e) => setCStart(e.target.value)} /></label>
              <input className={`${input} w-24`} placeholder="이번 일수" value={cDays} onChange={(e) => setCDays(e.target.value)} />
            </>
          ) : null}
          <button onClick={() => void submitCongrats()} disabled={!cEvent} className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white disabled:bg-slate-300">신청</button>
        </div>
      </section>

      <section className="rounded-xl border border-slate-200 bg-white p-4">
        <h2 className="text-sm font-bold">병가 등록 (사유는 본인과 대표만 봅니다 · 연차/병가 나눔은 대표가 정합니다)</h2>
        <p className="mt-1 text-xs text-slate-500">감기·일반 질병은 연차를 씁니다. 업무 관련 병·부상 또는 수술·1주 이상 입원(진단서)은 병가로 신청하면 대표가 확인합니다.</p>
        <div className="mt-3 flex flex-wrap items-end gap-2">
          <select className={input} value={sType} onChange={(e) => setSType(e.target.value as LeaveType)}>
            <option value="sick_other">{LEAVE_TYPE_LABEL.sick_other}</option>
            <option value="sick_work">{LEAVE_TYPE_LABEL.sick_work}</option>
          </select>
          <input type="date" className={input} value={sStart} onChange={(e) => setSStart(e.target.value)} />
          <span className="text-xs text-slate-400">~</span>
          <input type="date" className={input} value={sEnd} onChange={(e) => setSEnd(e.target.value)} />
          <input className={`${input} min-w-[12rem] flex-1`} placeholder="사유 (예: 수술, 입원)" value={sReason} onChange={(e) => setSReason(e.target.value)} />
          <button onClick={() => void submitSick()} disabled={!sStart || !sReason} className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white disabled:bg-slate-300">등록</button>
        </div>
      </section>

      <section className="rounded-xl border border-slate-200 bg-white p-4">
        <h2 className="text-sm font-bold">주말근무 (SV + 조직장 둘 다 승인 → 근무 후 시간·내용 기록 → 리프레시 지급)</h2>
        <div className="mt-3 flex flex-wrap items-end gap-2">
          <input type="date" className={input} value={wOn} onChange={(e) => setWOn(e.target.value)} />
          <input className={`${input} w-40`} placeholder="프로젝트" value={wProject} onChange={(e) => setWProject(e.target.value)} />
          <select className={input} value={wSv} onChange={(e) => setWSv(e.target.value)}>
            <option value="">SV 선택 (임원·팀장)</option>
            {svList.map((c) => <option key={c.id} value={c.id}>{c.name} ({c.position})</option>)}
          </select>
          <input className={`${input} min-w-[12rem] flex-1`} placeholder="근무 사유" value={wReason} onChange={(e) => setWReason(e.target.value)} />
          <button disabled={!wOn || !wReason} onClick={() => void post("/api/leave/weekend", { workOn: wOn, reason: wReason, project: wProject, svId: wSv }).then((r) => { setMsg(r.ok ? "신청했습니다." : String(r.data.error ?? "실패")); void load(); })} className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white disabled:bg-slate-300">신청</button>
        </div>
        <ul className="mt-3 divide-y divide-slate-100 text-sm">
          {mine.map((w) => (
            <li key={w.id} className="py-2">
              <div className="flex flex-wrap items-center gap-3">
                <b>{w.work_on}</b>
                <span className="text-xs text-slate-600">{w.project ? `[${w.project}] ` : ""}{w.reason}</span>
                <span className="rounded bg-slate-100 px-2 py-0.5 text-xs">{WSTATUS[w.status] ?? w.status}</span>
                <span className="text-[11px] text-slate-400">SV {w.sv_approved_at ? "✓" : "—"} · 조직장 {w.leader_approved_at ? "✓" : "—"}</span>
                {w.status === "done" ? <span className="text-xs text-emerald-700">{w.hours}시간 → 리프레시 {fmtDays(w.refresh_days)}일 (소멸 {w.expires_on})</span> : null}
                {w.status === "requested" || w.status === "approved" ? <button className="ml-auto text-xs text-rose-600 underline" onClick={() => void act(w.id, "cancel")}>취소</button> : null}
              </div>
              {w.status === "approved" ? (
                <div className="mt-2 flex flex-wrap gap-2">
                  <input className={`${input} w-28`} placeholder="시간(휴식 제외)" value={rec[w.id]?.hours ?? ""} onChange={(e) => setRec({ ...rec, [w.id]: { hours: e.target.value, note: rec[w.id]?.note ?? "" } })} />
                  <input className={`${input} min-w-[14rem] flex-1`} placeholder="근무 내용" value={rec[w.id]?.note ?? ""} onChange={(e) => setRec({ ...rec, [w.id]: { hours: rec[w.id]?.hours ?? "", note: e.target.value } })} />
                  <button className="rounded-lg bg-blue-600 px-3 py-2 text-sm font-semibold text-white" onClick={() => void act(w.id, "complete", { hours: Number(rec[w.id]?.hours), note: rec[w.id]?.note })}>기록</button>
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      </section>

      {forApproval.length > 0 ? (
        <section className="rounded-xl border border-purple-200 bg-white p-4">
          <h2 className="text-sm font-bold text-purple-700">승인 대기 (대표)</h2>
          <ul className="mt-2 divide-y divide-slate-100 text-sm">
            {forApproval.map((w) => (
              <li key={w.id} className="flex flex-wrap items-center gap-3 py-2">
                <b>{w.work_on}</b>
                <span className="text-xs text-slate-600">{w.reason}</span>
                <span className="text-[11px] text-slate-400">SV {w.sv_approved_at ? "✓" : "—"} · 조직장 {w.leader_approved_at ? "✓" : "—"}</span>
                <span className="ml-auto flex gap-2">
                  {!w.sv_approved_at ? <button className="rounded bg-purple-600 px-2 py-1 text-xs text-white" onClick={() => void act(w.id, "approve_sv")}>SV 승인</button> : null}
                  {!w.leader_approved_at ? <button className="rounded bg-purple-600 px-2 py-1 text-xs text-white" onClick={() => void act(w.id, "approve_leader")}>조직장 승인</button> : null}
                  <button className="rounded border border-rose-300 px-2 py-1 text-xs text-rose-600" onClick={() => void act(w.id, "reject")}>거절</button>
                </span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}
