"use client";

import { sickProgress } from "@/lib/leave/sick-progress";
import { useSubmitLock } from "@/hooks/use-submit-lock";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { LEAVE_TYPE_LABEL, type LeaveType } from "@/lib/leave/rules";
import { ProcessCard } from "@/components/leave-annual/process-card";
import { projectLabel } from "@/components/leave-annual/project-codes";
import { fmtDays } from "@/lib/leave/format";

import { CONGRATS_TABLE, congratsLabel } from "@/lib/leave/congrats";

type Req = {
  id: string; leave_type: LeaveType; start_on: string; end_on: string; days: number; status: string;
  annual_days: number | null; sick_days: number | null; sick_pay_ratio: number | null; reason: string | null;
  cert_path?: string | null; sick_approved_at?: string | null };
type Weekend = {
  id: string; user_id: string; work_on: string; reason: string | null; project: string | null; status: string;
  approval_stage?: string | null; approver_name?: string | null;
  sv_approved_at: string | null; leader_approved_at: string | null; hours: number | null; refresh_days: number | null; expires_on: string | null;
};

const WSTATUS: Record<string, string> = { requested: "승인 대기", approved: "승인됨 (근무 후 보고 등록)", reported: "보고 승인 대기", done: "리프레시 지급", rejected: "반려", cancelled: "취소" };
const input = "rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-blue-500";

async function api<T>(url: string, init?: RequestInit): Promise<{ ok: boolean; data: T }> {
  const res = await fetch(url, { credentials: "same-origin", ...init });
  return { ok: res.ok, data: (await res.json().catch(() => ({}))) as T };
}
const post = (url: string, body: unknown) => api<{ error?: string } & Record<string, unknown>>(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

export default function ApplyPage() {
  const today = new Date(Date.now() + 9 * 3600 * 1000).toISOString().slice(0, 10); // 한국 날짜 (지난 날짜는 본인 수정 불가)
  const [reqs, setReqs] = useState<Req[]>([]);
  const [mine, setMine] = useState<Weekend[]>([]);
  const [forApproval, setForApproval] = useState<Weekend[]>([]);
  const { pending, run } = useSubmitLock();
  const [pendingAction, setPendingAction] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const [type, setType] = useState<LeaveType>("annual");
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [needConsent, setNeedConsent] = useState(false); // 마이너스 신청: 급여 공제 동의
  const [consent, setConsent] = useState(false);
  const [wOn, setWOn] = useState("");
  const [wReason, setWReason] = useState("");
  const [projectId, setProjectId] = useState("");
  const [projects, setProjects] = useState<{ id: string; code: string; name: string; status: string }[]>([]);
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
  const [sConsent, setSConsent] = useState(false);

  const load = useCallback(async () => {
    const [a, b, c, p] = await Promise.all([
      api<{ requests: Req[] }>("/api/leave/requests"),
      api<{ mine: Weekend[]; forApproval: Weekend[] }>("/api/leave/weekend"),
      api<{ staff: typeof staff }>("/api/leave/staff"),
      api<{ projects: typeof projects }>("/api/leave/projects")
    ]);
    setStaff(c.data.staff ?? []);
    setReqs(a.data.requests ?? []);
    setMine(b.data.mine ?? []);
    setForApproval(b.data.forApproval ?? []);
    setProjects((p.data.projects ?? []).filter((project) => project.status !== "종료"));
  }, []);
  useEffect(() => { void load(); }, [load]);

  function submit(action: string, task: () => Promise<void>) {
    void run(async () => {
      setPendingAction(action);
      setMsg(null);
      try {
        await task();
      } catch {
        setMsg("처리 결과를 확인하지 못했습니다. 내 내역에서 먼저 확인해 주세요.");
      } finally {
        setPendingAction("");
      }
    });
  }

  async function submitLeave() {
    const r = await post("/api/leave/requests", { leaveType: type, startOn: start, endOn: type.startsWith("half") || type === "birthday_half" ? start : end || start, negativeConsent: consent });
    if (!r.ok && r.data.code === "negative_consent_required") { setNeedConsent(true); setConsent(false); }
    if (r.ok) { setNeedConsent(false); setConsent(false); }
    setMsg(r.ok ? `신청 완료 (${fmtDays(r.data.days as number)}일)${r.data.warnNegative ? " · 대표 승인 대기" : ""}${r.data.notion === "created" ? "" : " · 노션 등록은 오픈 뒤"}` : String(r.data.error ?? "실패"));
    if (r.ok) void load();
  }
  const done = (r: { ok: boolean; data: { error?: string } & Record<string, unknown> }, what: string) => {
    setMsg(r.ok ? `${what} 완료 (${r.data.startOn}${r.data.endOn !== r.data.startOn ? ` ~ ${r.data.endOn}` : ""}, ${fmtDays(r.data.days as number)}일)${r.data.notion === "created" ? "" : " · 노션 등록은 오픈 뒤"}` : String(r.data.error ?? "실패"));
    if (r.ok) void load();
  };
  async function submitCongrats() {
    done(await post("/api/leave/requests", { leaveType: "congrats", congratsKind: cKind, eventOn: cEvent, startOn: cStart, wantDays: cDays ? Number(cDays) : undefined, forUserId: forUser || undefined }), "경조 휴가 신청");
  }
  async function submitSick() {
    done(await post("/api/leave/requests", { leaveType: sType, startOn: sStart, endOn: sEnd || sStart, reason: sReason, forUserId: forUser || undefined, negativeConsent: sConsent }), "병가 사전 신청");
    setSConsent(false);
  }
  // 병가가 끝난 뒤 사후 진단서를 올려 내 병가 신청에 붙인다.
  async function uploadCert(reqId: string, f: File | undefined) {
    if (!f) return;
    const fd = new FormData();
    fd.append("file", f);
    const res = await fetch("/api/leave/sick-cert", { method: "POST", credentials: "same-origin", body: fd });
    const d = (await res.json().catch(() => ({}))) as { ok?: boolean; path?: string; error?: string };
    if (!res.ok || !d.path) { setMsg(d.error ?? "올리지 못했습니다"); return; }
    const r = await api<{ error?: string }>("/api/leave/sick-cert", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: reqId, path: d.path }) });
    setMsg(r.ok ? "사후 진단서를 올렸습니다. 대표에게 알림이 갑니다 (본인과 대표만 열람)." : String(r.data.error ?? "올리지 못했습니다"));
    void load();
  }
  async function act(id: string, action: string, extra: Record<string, unknown> = {}) {
    const r = await post(`/api/leave/weekend/${id}`, { action, ...extra });
    setMsg(r.ok ? "처리했습니다." : String(r.data.error ?? "실패"));
    if (r.ok) await load();
  }

  return (
    <div className="space-y-4">
      <div className="flex items-baseline gap-3">
        <h1 className="text-xl font-bold text-slate-900">신청</h1>
        <Link href="/leave/annual" className="text-xs text-blue-600 underline">← 연차대장</Link>
      </div>
      {msg ? <p className="rounded-lg bg-slate-100 px-3 py-2 text-sm text-slate-700">{msg}</p> : null}

      <section className="rounded-xl border border-slate-200 bg-white p-4">
        <ProcessCard kind={type.startsWith("half") ? "half" : "annual"} />
        <h2 className="text-sm font-bold">연차 · 반차 신청</h2>
        <div className="mt-3 flex flex-wrap items-end gap-2">
          <select className={input} value={type} onChange={(e) => setType(e.target.value as LeaveType)}>
            {(["annual", "half_am", "half_pm", "birthday_half"] as LeaveType[]).map((t) => <option key={t} value={t}>{LEAVE_TYPE_LABEL[t]}</option>)}
          </select>
          <input type="date" className={input} value={start} onChange={(e) => setStart(e.target.value)} />
          {!type.startsWith("half") && type !== "birthday_half" ? <><span className="text-xs text-slate-400">~</span><input type="date" className={input} value={end} onChange={(e) => setEnd(e.target.value)} /></> : null}
          <button onClick={() => submit("annual", submitLeave)} disabled={pending || !start || (needConsent && !consent)} className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white disabled:bg-slate-300">{pendingAction === "annual" ? "보내는 중" : "신청"}</button>
        </div>
        {needConsent ? (
          <label className="mt-3 flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800">
            <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} className="mt-0.5" />
            <span>이번 신청으로 늘어나는 마이너스의 급여 공제에 동의합니다.</span>
          </label>
        ) : null}
        <ul className="mt-3 divide-y divide-slate-100 text-sm">
          {reqs.map((r) => (
            <li key={r.id} className="flex items-center gap-3 py-2">
              <span className="w-24 text-xs">{LEAVE_TYPE_LABEL[r.leave_type]}</span>
              <span className="text-xs text-slate-600">{r.start_on}{r.end_on !== r.start_on ? ` ~ ${r.end_on}` : ""}</span>
              <b>{fmtDays(r.days)}일</b>
              {r.leave_type.startsWith("sick") ? <span className="text-xs text-slate-500">{r.sick_approved_at ? `대표 승인: 연차 ${fmtDays(r.annual_days ?? 0)} + 병가 ${fmtDays(r.sick_days ?? 0)}` : sickProgress({ startOn: r.start_on, endOn: r.end_on, hasCert: !!r.cert_path }, today).status}{r.reason ? ` · ${r.reason}` : ""}</span> : null}
              {r.leave_type.startsWith("sick") && r.status === "confirmed" && !r.sick_approved_at && r.end_on <= today ? <label className="cursor-pointer text-xs text-blue-600 underline">{r.cert_path ? "사후 진단서 다시 올리기" : "사후 진단서 올리기"}<input type="file" className="hidden" accept="application/pdf,image/jpeg,image/png" onChange={(e) => void uploadCert(r.id, e.target.files?.[0])} /></label> : null}
              <span className="text-xs text-slate-400">{r.status === "cancelled" ? "취소됨" : ""}</span>
              {r.status === "confirmed" && r.start_on >= today ? <button className="ml-auto text-xs text-rose-600 underline" disabled={pending} onClick={() => submit(r.id, async () => {
                const result = await api<{ error?: string }>(`/api/leave/requests?id=${r.id}`, { method: "DELETE" });
                if (result.ok) await load();
                else setMsg(result.data.error ?? "취소하지 못했습니다.");
              })}>{pendingAction === r.id ? "보내는 중" : "취소"}</button> : null}
            </li>
          ))}
        </ul>
      </section>

      <section className="rounded-xl border border-slate-200 bg-white p-4">
        <ProcessCard kind="congrats" />
        <h2 className="text-sm font-bold">경조 휴가 신청</h2>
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
          <button onClick={() => submit("congrats", submitCongrats)} disabled={pending || !cEvent} className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white disabled:bg-slate-300">{pendingAction === "congrats" ? "보내는 중" : "신청"}</button>
        </div>
      </section>

      <section className="rounded-xl border border-slate-200 bg-white p-4">
        <ProcessCard kind="sick" />
        <h2 className="text-sm font-bold">병가 사전 신청</h2>
        <div className="mt-3 flex flex-wrap items-end gap-2">
          <select className={input} value={sType} onChange={(e) => setSType(e.target.value as LeaveType)}>
            <option value="sick_other">{LEAVE_TYPE_LABEL.sick_other}</option>
            <option value="sick_work">{LEAVE_TYPE_LABEL.sick_work}</option>
          </select>
          <input type="date" className={input} value={sStart} onChange={(e) => setSStart(e.target.value)} />
          <span className="text-xs text-slate-400">~</span>
          <input type="date" className={input} value={sEnd} onChange={(e) => setSEnd(e.target.value)} />
          <input className={`${input} min-w-[12rem] flex-1`} placeholder="사유 (예: 수술, 입원)" value={sReason} onChange={(e) => setSReason(e.target.value)} />
          {sType === "sick_other" && <label className="w-full text-xs text-slate-700">
            <input type="checkbox" checked={sConsent} onChange={(e) => setSConsent(e.target.checked)} /> 연차 잔여를 넘는 일수의 급여 공제에 본인이 동의했습니다.
          </label>}
          <button onClick={() => submit("sick", submitSick)} disabled={pending || !sStart || !sReason} className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white disabled:bg-slate-300">{pendingAction === "sick" ? "보내는 중" : "등록"}</button>
          <span className="w-full text-xs text-slate-500">신청 때는 사유와 예상 기간만 적습니다. 사후 진단서는 병가가 끝난 뒤 아래 내 신청 목록에서 올립니다 (본인과 대표만 열람). 대표이사는 면담 결과와 사후 진단서를 확인한 뒤 최종 승인합니다.</span>
        </div>
      </section>

      <section className="rounded-xl border border-slate-200 bg-white p-4">
        <ProcessCard kind="weekend" />
        <h2 className="text-sm font-bold">휴일 근무</h2>
        <div className="mt-3 flex flex-wrap items-end gap-2">
          <input type="date" className={input} value={wOn} onChange={(e) => setWOn(e.target.value)} />
          <select aria-label="프로젝트" className={input} value={projectId} onChange={(e) => setProjectId(e.target.value)}>
            <option value="">프로젝트 선택</option>
            {projects.map((project) => <option key={project.id} value={project.id}>{projectLabel(project)}</option>)}
          </select>
          <input className={`${input} min-w-[12rem] flex-1`} placeholder="근무 사유" value={wReason} onChange={(e) => setWReason(e.target.value)} />
          <button disabled={pending || !wOn || !wReason || !projects.some((project) => project.id === projectId)} onClick={() => submit("weekend", async () => {
            const r = await post("/api/leave/weekend", { workOn: wOn, reason: wReason, projectId });
            setMsg(r.ok ? "신청했습니다." : String(r.data.error ?? "실패"));
            if (r.ok) await load();
          })} className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white disabled:bg-slate-300">{pendingAction === "weekend" ? "보내는 중" : "신청"}</button>
        </div>
        <ul className="mt-3 divide-y divide-slate-100 text-sm">
          {mine.map((w) => (
            <li key={w.id} className="py-2">
              <div className="flex flex-wrap items-center gap-3">
                <b>{w.work_on}</b>
                <span className="text-xs text-slate-600">{w.project ? `[${w.project}] ` : ""}{w.reason}</span>
                <span className="rounded bg-slate-100 px-2 py-0.5 text-xs">{[w.approval_stage, w.approver_name].filter(Boolean).join(" · ") || WSTATUS[w.status] || w.status}</span>
                {w.status === "done" ? <span className="text-xs text-emerald-700">{w.hours}시간 → 리프레시 {fmtDays(w.refresh_days)}일 (소멸 {w.expires_on})</span> : null}
                {(w.status === "requested" || w.status === "approved") && w.work_on >= today ? <button className="ml-auto text-xs text-rose-600 underline" disabled={pending} onClick={() => submit(w.id, () => act(w.id, "cancel"))}>{pendingAction === w.id ? "보내는 중" : "취소"}</button> : null}
              </div>
              {w.status === "approved" ? (
                <div className="mt-2 flex flex-wrap gap-2">
                  <input className={`${input} w-28`} placeholder="시간(휴식 제외)" value={rec[w.id]?.hours ?? ""} onChange={(e) => setRec({ ...rec, [w.id]: { hours: e.target.value, note: rec[w.id]?.note ?? "" } })} />
                  <input className={`${input} min-w-[14rem] flex-1`} placeholder="근무 내용" value={rec[w.id]?.note ?? ""} onChange={(e) => setRec({ ...rec, [w.id]: { hours: rec[w.id]?.hours ?? "", note: e.target.value } })} />
                  <button className="rounded-lg bg-blue-600 px-3 py-2 text-sm font-semibold text-white" disabled={pending} onClick={() => submit("report-" + w.id, () => act(w.id, "complete", { hours: Number(rec[w.id]?.hours), note: rec[w.id]?.note }))}>{pendingAction === "report-" + w.id ? "보내는 중" : "보고 등록"}</button>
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
                {w.status === "reported" ? <span className="text-xs text-emerald-700">{w.hours}시간 → 리프레시 {fmtDays(w.refresh_days)}일 (취업규칙 35조 2항 자동)</span> : null}
                <span className="text-[11px] text-slate-400">SV·CD·조직장은 알림만 받습니다</span>
                <span className="ml-auto flex gap-2">
                  <button className="rounded bg-purple-600 px-2 py-1 text-xs text-white" onClick={() => void act(w.id, w.status === "reported" ? "approve_report" : "approve")}>{w.status === "reported" ? "보고 승인" : "승인"}</button>
                  <button className="rounded border border-rose-300 px-2 py-1 text-xs text-rose-600" onClick={() => {
                    const note = window.prompt("반려 사유를 입력해 주세요.")?.trim();
                    if (note) void act(w.id, w.status === "reported" ? "reject_report" : "reject", { note });
                  }}>반려</button>
                </span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}
