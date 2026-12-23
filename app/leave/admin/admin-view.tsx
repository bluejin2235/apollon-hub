"use client";

import { DepartureBadge } from "@/components/leave-annual/departure-badge";

import { sickProgress } from "@/lib/leave/sick-progress";
import Link from "next/link";
import { fetchWithTimeout } from "@/components/leave-annual/fetch-timeout";
import { useCallback, useEffect, useRef, useState } from "react";
import { useSubmitLock } from "@/hooks/use-submit-lock";
import { fmtDays } from "@/lib/leave/format";
import { isLeaveStaffId } from "@/lib/leave/rules";
import type { LeaveMailDelivery } from "@/lib/leave/mail";

const mailJobs: Record<string, string> = {
  "leave-refresh-expiry": "리프레시 만료 안내",
  "leave-sick-cert": "병가 증명서 요청",
  "leave-weekend-report": "휴일 근무 보고 요청",
  "leave-promotion": "연차 사용 촉진"
};
type MailTestResult = {
  sent: number;
  originalRecipients: LeaveMailDelivery[];
  failedAddresses: string[];
  results: { job: string; targets?: number; error?: string }[];
};

type Holiday = { holiday_on: string; label: string; days: number; kind: "public" | "company" };
type Sick = {
  departed?: boolean;
  id: string; user_id: string; name: string; leave_type: string; start_on: string; end_on: string; days: number;
  annual_days: number | null; sick_days: number | null; sick_pay_ratio: number | null; reason: string | null; yearSickDays: number; hasCert: boolean; sick_approved_at: string | null; id2?: string;
};
type Staff = { departed: boolean; hireDate: string | null; leaveDate: string | null; active: boolean; id: string; name: string; dept: string | null; position: string | null; gender: "M" | "F" | null; partLeaderId: string | null };
type Settle = {
  name: string; hireDate: string; leaveDate: string | null; asOf: string; annualRemaining: number; carryoverRemaining: number;
  refreshRemaining: number; totalRemaining: number; debt: number; result: string;
};

const input = "min-w-0 max-w-full min-h-11 rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-blue-500";
async function api<T>(url: string, init?: RequestInit): Promise<{ ok: boolean; status: number; data: T }> {
  return fetchWithTimeout(url, { credentials: "same-origin", ...init }, async (res) => ({
    ok: res.ok, status: res.status, data: (await res.json().catch(() => ({}))) as T
  }));
}
const sendOnce = (url: string, method: string, body: unknown) => api<{ error?: string } & Record<string, unknown>>(url, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
// 대표 조작(병가 나눔 · 할당 입력 · 전사연휴)이 누군가를 마이너스로 만들면 서버가 409 negative_confirm_required 로 막는다.
// 대표가 「마이너스 승인」을 누를 때만 confirmNegative 를 붙여 다시 보낸다 (블루진 12-23).
async function send(url: string, method: string, body: Record<string, unknown>) {
  const first = await sendOnce(url, method, body);
  if (first.status !== 409 || first.data.code !== "negative_confirm_required") return first;
  if (!window.confirm(`${String(first.data.error ?? "마이너스가 생깁니다.")}\n\n대표 승인으로 마이너스를 허용할까요? (마이너스 승인)`)) return first;
  const again = method === "DELETE" ? `${url}${url.includes("?") ? "&" : "?"}confirmNegative=true` : url;
  return sendOnce(again, method, { ...body, confirmNegative: true });
}

type BirthdayPreview = { count: number; token: string; rows: { userId: string; name: string; startOn: string; eventOn: string }[] };
type BirthdayRun = { created: number; skipped: number; failed: number; results: { userId: string; eventOn: string; result: string }[] };
const birthdayResultLabels: Record<string, string> = { created: "등록", skipped: "이미 등록됨", overlap: "겹침", failed: "실패" };

function BirthdayAutoPanel() {
  const { pending, run } = useSubmitLock();
  const [preview, setPreview] = useState<BirthdayPreview | null>(null);
  const [result, setResult] = useState<BirthdayRun | null>(null);
  const [error, setError] = useState("");
  const post = (action: "preview" | "execute") => void run(async () => {
    setError("");
    setResult(null);
    if (action === "preview") setPreview(null);
    try {
      const response = await send("/api/leave/admin/birthday-auto", "POST", { action, token: preview?.token });
      if (!response.ok) {
        if (response.status === 409) setPreview(null);
        return setError(response.data.error ?? "생일 반차 자동 등록을 처리하지 못했습니다.");
      }
      if (action === "preview") setPreview(response.data as unknown as BirthdayPreview);
      else setResult(response.data as unknown as BirthdayRun);
    } catch {
      setError("처리 결과를 확인하지 못했습니다. 대상 미리보기에서 다시 확인해 주세요.");
      setPreview(null);
    }
  });
  const button = "min-h-11 rounded-lg border border-slate-300 px-4 text-sm font-semibold disabled:opacity-50";
  return <section className="space-y-3 rounded-xl border border-slate-200 bg-white p-4">
    <h2 className="font-semibold">생일 반차 자동 등록</h2>
    <button className={button} type="button" disabled={pending} onClick={() => post("preview")}>생일 반차 자동 등록(전 직원)</button>
    {preview ? <>
      <p role="status">등록 대상 {preview.count}명</p>
      {preview.count > 0 ? <>
        <table className="w-full text-left text-sm">
          <thead><tr><th scope="col">직원</th><th scope="col">사용 날짜</th>{result ? <th scope="col">결과</th> : null}</tr></thead>
          <tbody>{preview.rows.map((row) => {
            const status = result?.results.find((entry) => entry.userId === row.userId && entry.eventOn === row.eventOn)?.result;
            return <tr key={`${row.userId}:${row.eventOn}`} className="border-t border-slate-200">
              <td className="py-2">{row.name}</td><td>{row.startOn} 오후</td>
              {result ? <td>{birthdayResultLabels[status ?? "failed"]}</td> : null}
            </tr>;
          })}</tbody>
        </table>
        {!result ? <button className={button} type="button" disabled={pending} onClick={() => post("execute")}>확인하고 {preview.count}명 등록</button> : null}
      </> : null}
    </> : null}
    {pending ? <p role="status">처리 중</p> : null}
    {result ? <p role="status">등록 {result.created}건 · 건너뜀 {result.skipped}건 · 실패 {result.failed}건</p> : null}
    {error ? <p role="alert">{error}</p> : null}
  </section>;
}

export default function LeaveAdminView() {
  const [msg, setMsg] = useState<string | null>(null);
  const activeLoad = useRef<AbortController | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [denied, setDenied] = useState(false);
  const [holidays, setHolidays] = useState<Holiday[]>([]);
  const [hOn, setHOn] = useState("");
  const [hLabel, setHLabel] = useState("");
  const [hDays, setHDays] = useState("1");
  const [hKind, setHKind] = useState<"public" | "company">("public");
  const [sick, setSick] = useState<Sick[]>([]);
  const [limit, setLimit] = useState(60);
  const [split, setSplit] = useState<Record<string, { a: string; s: string; r: string }>>({});
  const [staff, setStaff] = useState<Staff[]>([]);
  const [staffError, setStaffError] = useState("");
  const [staffFilter, setStaffFilter] = useState("재직");
  const [leaveDraft, setLeaveDraft] = useState<string>();
  const [savingDate, setSavingDate] = useState(false);
  const visibleStaff = staff.filter((s) => staffFilter === "전체" || s.active === (staffFilter === "재직"));
  const [staffId, setStaffId] = useState("");
  const [partLeaderAvailable, setPartLeaderAvailable] = useState(false);
  const [partLeaderDraft, setPartLeaderDraft] = useState<string>();
  const [savingPartLeader, setSavingPartLeader] = useState(false);
  const [genderDraft, setGenderDraft] = useState<"M" | "F" | "">("");
  const [savingGender, setSavingGender] = useState(false);
  const selectedStaff = visibleStaff.find((person) => person.id === staffId);
  const leaveDate = leaveDraft ?? selectedStaff?.leaveDate ?? "";
  function selectStaff(id: string) {
    setStaffId(id);
    setLeaveDraft(undefined);
    setGenderDraft("");
    setPartLeaderDraft(undefined);
  }

  async function saveDeparture(date: string | null) {
    if (!selectedStaff || savingDate) return;
    setSavingDate(true);
    try {
      const r = await send("/api/leave/admin/staff", "PATCH", { userId: selectedStaff.id, leaveDate: date });
      if (!r.ok) return setMsg(String(r.data.error ?? "퇴사일을 저장하지 못했습니다."));
      const active = r.data.active === true;
      setStaff((rows) => rows.map((s) => s.id === selectedStaff.id ? { ...s, leaveDate: date, active } : s));
      if (staffFilter !== "전체") setStaffFilter(active ? "재직" : "퇴사");
      if (!active && manWho === selectedStaff.id) setManWho("");
      setLeaveDraft(undefined);
      setMsg(date ? "퇴사일을 저장했습니다." : "퇴사일을 지웠습니다.");
    } catch {
      setMsg("퇴사일 저장 결과를 확인하지 못했습니다.");
    } finally {
      setSavingDate(false);
    }
  }
  const partLeader = partLeaderDraft ?? selectedStaff?.partLeaderId ?? "";
  const gender = genderDraft || selectedStaff?.gender || "";
  const [who, setWho] = useState("");
  const [asOf, setAsOf] = useState("");
  const settleRequest = useRef(0);
  const [settle, setSettle] = useState<Settle | null>(null);
  const [year, setYear] = useState(String(new Date().getFullYear()));
  const [preview, setPreview] = useState<string | null>(null);
  const [manWho, setManWho] = useState("");
  const [manDays, setManDays] = useState("");
  const [mailTestAllowed, setMailTestAllowed] = useState(false);
  const [mailJob, setMailJob] = useState("all");
  const [mailBusy, setMailBusy] = useState(false);
  const [mailError, setMailError] = useState("");
  const [mailResult, setMailResult] = useState<MailTestResult | null>(null);

  const load = useCallback(async () => {
    activeLoad.current?.abort();
    const controller = new AbortController();
    activeLoad.current = controller;
    setLoading(true);
    const { signal } = controller;
    const results = await Promise.all([
      api<{ holidays: Holiday[] }>("/api/leave/admin/holidays", { signal }),
      api<{ sick: Sick[]; limit: number }>("/api/leave/admin/sick", { signal }),
      api<{ staff?: Staff[]; partLeaderAvailable?: boolean; error?: string }>("/api/leave/admin/staff", { signal })
    ]).catch(() => {
      controller.abort();
      return null;
    });
    if (activeLoad.current !== controller) return;
    activeLoad.current = null;
    setLoading(false);
    if (!results) {
      setLoadError(true);
      return;
    }
    const [h, s, st] = results;
    if (h.status === 403 || h.status === 401) setDenied(true);
    setLoadError(!h.ok || !s.ok || !st.ok);
    if (h.ok) setHolidays(h.data.holidays ?? []);
    if (s.ok) {
      setSick(s.data.sick ?? []);
      setLimit(s.data.limit ?? 60);
    }
    if (st.ok) {
      setStaff(st.data.staff ?? []);
      setPartLeaderAvailable(st.data.partLeaderAvailable === true);
    }
    setMailTestAllowed(st.ok && process.env.LEAVE_CLIENT_VERCEL_ENV !== "production");
    setStaffError(st.ok ? "" : st.data.error ?? "직원 목록을 불러오지 못했습니다.");
  }, []);
  useEffect(() => {
    void load();
    return () => {
      activeLoad.current?.abort();
      activeLoad.current = null;
      settleRequest.current += 1;
    };
  }, [load]);

  if (denied) return <p className="text-sm text-slate-500">대표만 볼 수 있는 화면입니다.</p>;

  async function runMailTest() {
    setMailBusy(true);
    setMailError("");
    setMailResult(null);
    try {
      const r = await api<MailTestResult & { error?: string }>("/api/leave/admin/mail-test", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ job: mailJob })
      });
      if (r.ok) setMailResult(r.data);
      else setMailError(r.data.error ?? "시험 메일을 보내지 못했습니다.");
    } catch {
      setMailError("시험 메일 결과를 불러오지 못했습니다.");
    } finally {
      setMailBusy(false);
    }
  }
  async function addHoliday() {
    const r = await send("/api/leave/admin/holidays", "POST", { holidayOn: hOn, label: hLabel, days: hKind === "public" ? 1 : Number(hDays), kind: hKind });
    setMsg(r.ok ? (hKind === "public" ? "법정 공휴일을 등록했습니다. 그날은 연차로 세지 않습니다." : "전사연휴를 등록했습니다. 전원 연차에서 자동으로 빠집니다.") : String(r.data.error ?? "실패"));
    if (r.ok) { setHOn(""); setHLabel(""); void load(); }
  }
  async function viewCert(id: string) {
    setMsg(null);
    try {
      const r = await api<{ url?: string; error?: string }>(`/api/leave/sick-cert?id=${encodeURIComponent(id)}`);
      if (r.ok && r.data.url) window.open(r.data.url, "_blank", "noopener");
      else setMsg(r.data.error ?? "증명서를 열지 못했습니다.");
    } catch {
      setMsg("증명서를 불러오지 못했습니다. 다시 시도해 주세요.");
    }
  }
  async function saveSplit(x: Sick) {
    const v = split[x.id] ?? { a: String(x.annual_days ?? ""), s: String(x.sick_days ?? ""), r: "" };
    const r = await send("/api/leave/admin/sick", "PATCH", { id: x.id, annualDays: Number(v.a), sickDays: Number(v.s), ...(v.r ? { payRatio: Number(v.r) } : {}) });
    setMsg(r.ok ? `승인했습니다: 연차 ${fmtDays(r.data.annualDays as number)}일 + 병가 ${fmtDays(r.data.sickDays as number)}일${r.data.warnLimit ? ` — 올해 비업무 병가 ${r.data.yearSickDays}일, 연 ${limit}일 한도를 넘었습니다` : ""}` : String(r.data.error ?? "실패"));
    if (r.ok) void load();
  }
  async function runSettle() {
    const request = ++settleRequest.current;
    setSettle(null);
    setMsg(null);
    const q = new URLSearchParams({ userId: who, ...(asOf ? { asOf } : {}) });
    try {
      const r = await api<Settle & { error?: string }>(`/api/leave/admin/settlement?${q}`);
      if (request !== settleRequest.current) return;
      if (r.ok && r.data.name) setSettle(r.data);
      else setMsg(r.data.error ?? "퇴사 정산 결과를 불러오지 못했습니다.");
    } catch {
      if (request === settleRequest.current) setMsg("퇴사 정산 결과를 불러오지 못했습니다. 다시 시도해 주세요.");
    }
  }
  async function grants(dryRun: boolean) {
    const r = await send("/api/leave/admin/grants", "POST", { year: Number(year), dryRun });
    if (!r.ok) return setMsg(String(r.data.error ?? "실패"));
    const skipped = (r.data.skipped as string[] | undefined)?.length ?? 0;
    if (dryRun) {
      const plan = (r.data.plan as { userId: string; annual: number | null; carry: number; debt: number }[]) ?? [];
      const nm = (id: string) => staff.find((s) => s.id === id)?.name ?? id.slice(0, 6);
      setPreview(plan.map((p) => `${nm(p.userId)}: 올해 ${p.annual === null ? "입사 전" : `${fmtDays(p.annual)}일`} · 이월 ${fmtDays(p.carry)}일${p.debt > 0 ? ` · 지난해 마이너스 ${fmtDays(p.debt)}일은 올해 할당에서 차감(모자라면 마이너스로 남음)` : ""}`).join("\n"));
      setMsg(`미리보기입니다 (저장 안 함). 아직 입사 전인 ${skipped}명은 건너뜁니다.`);
    } else {
      setPreview(null);
      setMsg(`${year}년 연차를 만들었습니다 (${r.data.created}건). 같은 직원·종류는 한 번만 만들어집니다.`);
    }
  }

  async function saveManual() {
    const r = await send("/api/leave/admin/grants", "PUT", { userId: manWho, year: Number(year), days: Number(manDays) });
    setMsg(r.ok ? `${year}년 올해 할당을 ${manDays}일로 저장했습니다 (직접 입력).` : String(r.data.error ?? "실패"));
  }

  async function savePartLeader() {
    if (!selectedStaff || !partLeaderAvailable || savingPartLeader) return;
    setSavingPartLeader(true);
    try {
      const partLeaderId = partLeader || null;
      const r = await send("/api/leave/admin/staff", "PATCH", { userId: selectedStaff.id, partLeaderId });
      setMsg(r.ok ? "파트장을 저장했습니다." : String(r.data.error ?? "파트장을 저장하지 못했습니다."));
      if (r.ok) {
        setStaff((people) => people.map((person) => person.id === selectedStaff.id ? { ...person, partLeaderId } : person));
        setPartLeaderDraft(undefined);
      }
    } catch {
      setMsg("파트장 저장 결과를 확인하지 못했습니다.");
    } finally {
      setSavingPartLeader(false);
    }
  }

  async function saveGender() {
    if (!selectedStaff || !gender || savingGender) return;
    setSavingGender(true);
    try {
      const r = await send("/api/leave/admin/staff", "PATCH", { userId: selectedStaff.id, gender });
      setMsg(r.ok ? "성별을 저장했습니다." : String(r.data.error ?? "성별을 저장하지 못했습니다."));
      if (r.ok) {
        setStaff((people) => people.map((person) => person.id === selectedStaff.id ? { ...person, gender } : person));
        setGenderDraft("");
      }
    } catch {
      setMsg("성별 저장 결과를 확인하지 못했습니다.");
    } finally {
      setSavingGender(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex items-baseline gap-3">
        <h1 className="text-xl font-bold text-slate-900">대표 관리</h1>
        <Link href="/leave/annual" className="inline-flex min-h-11 items-center text-xs text-blue-600 underline">← 연차대장</Link>
      </div>
      {loadError && <div className="flex flex-wrap items-center gap-2 text-sm">
        <p role="alert">대표 관리 자료를 불러오지 못했습니다.</p>
        <button type="button" className="min-h-11 rounded-lg border border-slate-300 px-4 font-semibold" disabled={loading} onClick={() => void load()}>{loading ? "불러오는 중" : "다시 불러오기"}</button>
      </div>}
      {msg ? <p role="status" className="whitespace-pre-line rounded-lg bg-slate-100 px-3 py-2 text-sm text-slate-700">{msg}</p> : null}

      <BirthdayAutoPanel />

        {mailTestAllowed && <section className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="flex flex-wrap items-end gap-2">
            <label className="grid min-w-0 max-w-full gap-1 text-sm">시험 메일 종류
              <select className={input} value={mailJob} disabled={mailBusy} onChange={(e) => setMailJob(e.target.value)}>
                <option value="all">전체</option>
                {Object.entries(mailJobs).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
              </select>
            </label>
            <button type="button" className="min-h-11 rounded-lg bg-slate-900 px-3 py-2 text-sm text-white disabled:opacity-50" disabled={mailBusy} onClick={runMailTest}>
              {mailBusy ? "시험 메일 보내는 중…" : "시험 메일 지금 보내기"}
            </button>
          </div>
          {mailError && <p role="alert" className="mt-2 text-sm text-red-700">{mailError}</p>}
          {mailResult && <div className="mt-3 space-y-2 overflow-x-auto text-sm">
            <p role="status">시험 메일 총 {mailResult.sent}통 발송</p>
            {mailResult.failedAddresses.length > 0 && <p role="alert" className="text-red-700">발송 실패 주소 · {mailResult.failedAddresses.join(", ")}</p>}
            <ul className="space-y-1">
              {mailResult.results.map((result) => <li key={result.job}>
                {mailJobs[result.job]}{result.targets === undefined ? "" : ` · 대상 ${result.targets}건`}
                {result.error && <span className="text-red-700"> · {result.error}</span>}
              </li>)}
            </ul>
            {mailResult.originalRecipients.length > 0 && <table className="w-full text-left">
              <thead><tr><th scope="col">제목</th><th scope="col">원래 받을 사람</th><th scope="col">시험 수신자</th></tr></thead>
              <tbody>{mailResult.originalRecipients.map((delivery, index) => (
                <tr key={index} className="border-t border-slate-200">
                  <td className="py-2 pr-3">{delivery.subject}</td>
                  <td className="py-2 pr-3">{delivery.originalName} &lt;{delivery.originalTo}&gt;</td>
                  <td className="py-2">{delivery.deliveredTo}</td>
                </tr>
              ))}</tbody>
            </table>}
          </div>}
        </section>}

      <section className="rounded-xl border border-slate-200 bg-white p-4">
        <h2 className="text-sm font-bold">직원 관리</h2>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <select aria-label="재직 상태" className={input} value={staffFilter} disabled={savingDate || savingGender || savingPartLeader}
            onChange={(e) => { setStaffFilter(e.target.value); selectStaff(""); }}>
            {["재직", "퇴사", "전체"].map((v) => <option key={v}>{v}</option>)}
          </select>
          {selectedStaff && <>
            <span>{selectedStaff.name}{!selectedStaff.active && <DepartureBadge />} · 입사일 {selectedStaff.hireDate || "미등록"}</span>
            <label>퇴사일 <input className={input} type="date" value={leaveDate} required={selectedStaff.departed} disabled={savingDate} onChange={(e) => setLeaveDraft(e.target.value)} /></label>
            <button type="button" className="text-blue-700 disabled:text-slate-400" disabled={savingDate || !leaveDate || leaveDate === selectedStaff.leaveDate} onClick={() => void saveDeparture(leaveDate)}>퇴사일 저장</button>
            <button type="button" className="text-blue-700 disabled:text-slate-400" disabled={savingDate || selectedStaff.departed || !selectedStaff.leaveDate} onClick={() => void saveDeparture(null)}>퇴사일 지우기</button>
          </>}
        </div>
        <p className="mt-2 text-xs text-slate-500">퇴사일 당일까지 재직으로 처리합니다. 지난 기록은 보존됩니다.</p>
        {staffError ? <p role="alert">{staffError}</p> : null}
        <div className="mt-3 flex flex-wrap items-end gap-2">
          <label className="grid min-w-0 max-w-full gap-1 text-sm">직원
            <select className={input} value={staffId} disabled={savingDate || savingGender || savingPartLeader} onChange={(event) => selectStaff(event.target.value)}>
              <option value="">직원 선택</option>
              {visibleStaff.map((person) => <option key={person.id} value={person.id}>{[person.name, !person.active && "퇴사", person.dept, person.position].filter(Boolean).join(" · ")}</option>)}
            </select>
          </label>
          <label className="grid min-w-0 max-w-full gap-1 text-sm">성별
            <select className={input} value={gender} disabled={!selectedStaff?.active || savingDate || savingGender} onChange={(event) => setGenderDraft(event.target.value === "M" ? "M" : "F")}>
              <option value="" disabled>미지정</option>
              <option value="M">남</option>
              <option value="F">여</option>
            </select>
          </label>
          <button type="button" onClick={() => void saveGender()} disabled={!selectedStaff?.active || savingDate || !gender || gender === selectedStaff.gender || savingGender}
            className="min-h-11 rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white disabled:bg-slate-300">성별 저장</button>
          <label className="grid min-w-0 max-w-full gap-1 text-sm">파트장
            <select className={input} value={partLeader} disabled={!selectedStaff?.active || savingDate || !partLeaderAvailable || savingPartLeader} onChange={(event) => setPartLeaderDraft(event.target.value)}>
              <option value="">미지정</option>
              {partLeader && staff.some((person) => person.id === partLeader && !person.active) && (
                <option disabled value={partLeader}>{staff.find((person) => person.id === partLeader)?.name} (퇴사)</option>
              )}
              {staff.filter((person) => person.active && person.id !== staffId && isLeaveStaffId(person.id)).map((person) => <option key={person.id} value={person.id}>{[person.name, person.dept, person.position].filter(Boolean).join(" · ")}</option>)}
            </select>
          </label>
          <button type="button" onClick={() => void savePartLeader()} disabled={!selectedStaff?.active || savingDate || !partLeaderAvailable || partLeader === (selectedStaff.partLeaderId ?? "") || savingPartLeader}
            className="min-h-11 rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white disabled:bg-slate-300">파트장 저장</button>
        </div>
      </section>

      <section className="rounded-xl border border-slate-200 bg-white p-4">
        <h2 className="text-sm font-bold">병가 최종 승인</h2>
        <p className="mt-2 text-xs text-slate-600">대표이사 면담 결과와 사후 진단서를 확인하고 병가·연차 일수를 확정하세요.</p>
        {sick.length === 0 ? <p className="mt-2 text-xs text-slate-400">등록된 병가가 없습니다.</p> : null}
        <ul className="mt-2 divide-y divide-slate-100 text-sm">
          {sick.map((x) => {
            const v = split[x.id] ?? { a: String(x.annual_days ?? ""), s: String(x.sick_days ?? ""), r: "" };
            return (
              <li key={x.id} className="flex flex-wrap items-center gap-2 py-2">
                <b className="w-16">{x.name}{x.departed && <DepartureBadge />}</b>
                <span className="text-xs">{x.leave_type === "sick_work" ? "업무 관련" : "그 외"}</span>
                <span className="text-xs text-slate-600"><span className="whitespace-nowrap tabular-nums">{x.start_on}</span>{x.end_on !== x.start_on ? <> ~ <span className="whitespace-nowrap tabular-nums">{x.end_on}</span></> : null} <span className="whitespace-nowrap">({fmtDays(x.days)}일)</span></span>
                <span className="min-w-0 max-w-full break-words text-xs text-slate-500">사유: {x.reason}</span>
                <span className="flex w-full flex-wrap items-center gap-2 sm:ml-auto sm:w-auto">
                  연차<input className={`${input} w-16`} value={v.a} onChange={(e) => setSplit({ ...split, [x.id]: { ...v, a: e.target.value } })} />
                  병가<input className={`${input} w-16`} value={v.s} onChange={(e) => setSplit({ ...split, [x.id]: { ...v, s: e.target.value } })} />
                  {x.hasCert ? <button onClick={() => void viewCert(x.id)} className="whitespace-nowrap rounded-lg border border-slate-300 px-3 py-2 text-xs min-h-11">사후 진단서 보기</button> : <span className="text-xs text-amber-700">증명서 없음</span>}
                  <button onClick={() => void saveSplit(x)} disabled={!x.hasCert} className="min-h-11 rounded-lg bg-blue-600 px-3 py-2 text-xs font-semibold text-white disabled:bg-slate-300">{x.sick_approved_at ? "수정 저장" : "최종 승인"}</button>
                </span>
                <span className="w-full text-xs text-slate-400">
                  {x.sick_approved_at ? `승인 완료 · 연차 ${fmtDays(x.annual_days ?? 0)} + 병가 ${fmtDays(x.sick_days ?? 0)}` : sickProgress({ startOn: x.start_on, endOn: x.end_on, hasCert: x.hasCert }, new Date().toLocaleDateString("sv-SE", { timeZone: "Asia/Seoul" })).status}
                  {x.leave_type === "sick_other" ? ` · 올해 비업무 병가 합 ${x.yearSickDays}일 / 한도 ${limit}일` : ""}
                </span>
              </li>
            );
          })}
        </ul>
      </section>

      <section className="rounded-xl border border-slate-200 bg-white p-4">
        <h2 className="text-sm font-bold">휴일 관리 (법정 공휴일·대체공휴일 / 전사연휴)</h2>
        {(() => {
          const ny = String(new Date().getFullYear() + 1);
          return holidays.some((h) => h.kind === "public" && h.holiday_on.startsWith(ny)) ? null : <p className="mt-2 rounded-lg bg-amber-50 p-2 text-xs text-amber-800">{ny}년 법정 공휴일이 아직 등록되지 않았습니다. 우주항공청 월력요항(보통 6월 말 발표)을 보고 아래에서 등록하세요.</p>;
        })()}
        <div className="mt-3 flex flex-wrap items-end gap-2">
          <select className={input} value={hKind} onChange={(e) => setHKind(e.target.value as "public" | "company")}>
            <option value="public">법정 공휴일·대체공휴일</option>
            <option value="company">전사연휴 (연차 자동 차감)</option>
          </select>
          <input type="date" className={input} value={hOn} onChange={(e) => setHOn(e.target.value)} />
          <input className={`${input} w-48`} placeholder="이름 (예: 설 연휴)" value={hLabel} onChange={(e) => setHLabel(e.target.value)} />
          <select className={input} value={hDays} disabled={hKind === "public"} onChange={(e) => setHDays(e.target.value)}>
            <option value="1">1일</option>
            <option value="0.5">0.5일</option>
          </select>
          <button onClick={() => void addHoliday()} disabled={!hOn || !hLabel} className="min-h-11 rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white disabled:bg-slate-300">등록</button>
        </div>
        <ul className="mt-3 divide-y divide-slate-100 text-sm">
          {holidays.map((h) => (
            <li key={h.holiday_on} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2">
              <span className="whitespace-nowrap text-xs tabular-nums text-slate-600">{h.holiday_on}</span>
              <b className="break-keep">{h.label}</b>
              <span className="text-xs text-slate-500">{h.kind === "public" ? "법정·대체 (차감 없음)" : `전사연휴 ${fmtDays(h.days)}일 차감`}</span>
              <button className="ml-auto min-h-11 min-w-11 text-xs text-rose-600 underline" onClick={() => void send(`/api/leave/admin/holidays?on=${h.holiday_on}`, "DELETE", {}).then(load)}>삭제</button>
            </li>
          ))}
        </ul>
        <p className="mt-2 text-xs text-slate-400">전사연휴는 주말과 겹친 날은 차감이 없으므로 평일에 해당하는 날만 등록하세요. 법정 공휴일은 주말과 겹쳐도 그대로 등록해도 됩니다(출처: 우주항공청 월력요항).</p>
      </section>

      <section className="rounded-xl border border-slate-200 bg-white p-4">
        <h2 className="text-sm font-bold">퇴사 정산 계산</h2>
        <div className="mt-3 flex flex-wrap items-end gap-2">
          <select className={input} value={who} onChange={(e) => setWho(e.target.value)}>
            <option value="">직원 선택</option>
            {staff.filter((s) => isLeaveStaffId(s.id)).map((s) => <option key={s.id} value={s.id}>{s.name}{!s.active && " (퇴사)"} ({s.position ?? ""})</option>)}
          </select>
          <label className="text-xs text-slate-500">기준일(비우면 퇴사일, 없으면 오늘)<input type="date" className={`${input} ml-1`} value={asOf} onChange={(e) => setAsOf(e.target.value)} /></label>
          <button onClick={() => void runSettle()} disabled={!who} className="min-h-11 rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white disabled:bg-slate-300">계산</button>
        </div>
        {settle ? (
          <table className="mt-3 w-full text-sm">
            <tbody className="divide-y divide-slate-100">
              <tr><td className="py-1 text-slate-500">직원 · 입사일</td><td>{settle.name} · {settle.hireDate}</td></tr>
              <tr><td className="py-1 text-slate-500">기준일</td><td>{settle.asOf}{settle.leaveDate ? " (퇴사일)" : ""}</td></tr>
              <tr><td className="py-1 text-slate-500">올해분 남음</td><td>{settle.annualRemaining}일</td></tr>
              <tr><td className="py-1 text-slate-500">이월분 남음</td><td>{settle.carryoverRemaining}일</td></tr>
              <tr><td className="py-1 text-slate-500">리프레시 남음</td><td>{settle.refreshRemaining}일</td></tr>
              <tr><td className="py-1 font-semibold">사용 가능 합계</td><td className="font-semibold">{fmtDays(settle.totalRemaining)}일</td></tr>
              <tr><td className="py-1 font-semibold text-rose-600">마이너스</td><td className="font-semibold text-rose-600">{settle.debt}일</td></tr>
              <tr><td className="py-1 text-slate-500">정산 방향</td><td>{settle.result}</td></tr>
            </tbody>
          </table>
        ) : null}
        <p className="mt-2 text-xs text-slate-400">일수만 계산합니다. 금액(통상임금 기준 미사용 수당·공제)은 대표가 정합니다.</p>
      </section>

      <section className="rounded-xl border border-slate-200 bg-white p-4">
        <h2 className="text-sm font-bold">해 시작 연차 만들기 (올해 할당 + 지난해 남은 연차 이월)</h2>
        <div className="mt-3 flex flex-wrap items-end gap-2">
          <input className={`${input} w-24`} value={year} onChange={(e) => setYear(e.target.value)} />
          <button onClick={() => void grants(true)} className="min-h-11 rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold">미리보기</button>
          <button onClick={() => void grants(false)} className="min-h-11 rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white">만들기</button>
        </div>
        {preview ? <pre className="mt-3 whitespace-pre-wrap rounded-lg bg-slate-50 p-3 text-xs text-slate-700">{preview}</pre> : null}
        <p className="mt-2 text-xs text-slate-400">이월분은 다음 해 6/30에 소멸합니다 (법무 확인 대기 · 가정). 1년 미만 직원은 입사월별 산정표가 오기 전까지 연차 계산기 규칙(입사한 해: 채운 개월 수, 최대 11일)을 씁니다.</p>
      </section>

      <section className="rounded-xl border border-slate-200 bg-white p-4">
        <h2 className="text-sm font-bold">올해 할당 직접 입력</h2>
        <p className="mt-1 text-xs text-slate-500">전년 8할 미만 출근자 · 연도 중 휴직자 · 1년 미만 근속자처럼 자동 계산과 다를 때 사람별로 일수를 직접 정합니다. 위 「연도」 칸의 해에 저장되고, 이미 만든 올해 할당을 덮어씁니다.</p>
        <div className="mt-3 flex flex-wrap items-end gap-2">
          <select className={input} value={manWho} onChange={(e) => setManWho(e.target.value)}>
            <option value="">직원 고르기</option>
            {staff.filter((s) => s.active && isLeaveStaffId(s.id)).map((s) => <option key={s.id} value={s.id}>{s.name} {s.position}</option>)}
          </select>
          <input className={`${input} w-24`} placeholder="일수" value={manDays} onChange={(e) => setManDays(e.target.value)} />
          <button onClick={() => void saveManual()} disabled={!manWho || manDays === ""} className="min-h-11 rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white disabled:bg-slate-300">직접 입력 저장</button>
        </div>
      </section>
    </div>
  );
}
