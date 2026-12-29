"use client";

import { fetchReadJson } from "@/components/leave-annual/fetch-timeout";
import { Suspense, useEffect, useMemo, useState } from "react";
import { useSubmitLock } from "@/hooks/use-submit-lock";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { ApplicationFooter, useAnnual, useCrumb } from "@/components/leave-annual/base";
import { BlockedView, ConfirmView, ConflictView, DateView, KindView, MinusView, ShortView } from "@/components/leave-annual/views";
import { ProcessCard } from "@/components/leave-annual/process-card";
import { MenstrualView } from "@/components/leave-annual/menstrual-view";
import { HealthCheckView } from "@/components/leave-annual/health-check-view";
import { BirthSpouseView, CongratsDateView, CongratsPickView } from "@/components/leave-annual/congrats-views";
import { SickFormView } from "@/components/leave-annual/sick-views";
import { WeekendDoneView, WeekendFormView, type ProjectRow } from "@/components/leave-annual/weekend-views";
import { isWeekend } from "@/lib/leave/rules";
import { BIRTH_DEADLINE_DAYS, congratsPlan, type CongratsRow } from "@/lib/leave/congrats";
import { addDays, accruedMonthly } from "@/lib/leave/calc";
import { calcRequest, findOverlap, isOffDay, type AnnualKind, type MyLeave } from "@/lib/leave/annual";

type Step = "kind" | "date" | "blocked" | "conflict" | "minus" | "confirm" | "cpick" | "cdate" | "cbirth" | "sform" | "wform" | "short";
type Approval = import("@/lib/leave/ledger-db").AnnualRequestApproval;
type ApprovalResponse = Partial<Approval> & { id?: string; error?: string; code?: string };

function approvalFrom(value: ApprovalResponse): Approval | null {
  if ((value.status !== "requested" && value.status !== "confirmed") || !value.balanceYear ||
    value.remainingBefore === undefined || value.negativeDays === undefined || value.cumulativeNegativeDays === undefined) return null;
  return { status: value.status, balanceYear: value.balanceYear, remainingBefore: value.remainingBefore,
    negativeDays: value.negativeDays, cumulativeNegativeDays: value.cumulativeNegativeDays, balanceReason: value.balanceReason };
}

const CRUMB: Record<Step, string> = { kind: "종류 고르기", date: "연차·반차 입력", blocked: "아직 안 생긴 연차", conflict: "겹치는 연차", minus: "마이너스 연차", confirm: "확인", cpick: "경조 휴가 신청", cdate: "경조사일 확인", cbirth: "배우자 출산 휴가", sform: "병가 사전 신청", wform: "휴일 근무 사전 신청", short: "신청 일수 확인" };

function Wizard({ editId, weekend }: { editId: string | null; weekend: boolean }) {
  const { data } = useAnnual();
  const router = useRouter();
  const [step, setStep] = useState<Step | "menstrual" | "health">(!editId && weekend ? "wform" : "kind");
  const [menstrualToday, setMenstrualToday] = useState<string | null>(null);
  const [menstrualDenied, setMenstrualDenied] = useState(false);
  const [menstrualNotice, setMenstrualNotice] = useState<string | null>(null);
  const [kind, setKind] = useState<AnnualKind>("annual");
  const [start, setStart] = useState<string | null>(null);
  const [end, setEnd] = useState<string | null>(null);
  const [anchor, setAnchor] = useState<string | null>(null);
  const [ym, setYm] = useState<[number, number] | null>(null);
  const { pending: saving, run } = useSubmitLock();
  const [finished, setFinished] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loadedEdit, setLoadedEdit] = useState(false);
  const [agreed, setAgreed] = useState(false);
  const [approval, setApproval] = useState<Approval | null>(null);
  const [cRow, setCRow] = useState<CongratsRow | null>(null);
  const [cEvent, setCEvent] = useState<string | null>(null);
  const [cBirthEvent, setCBirthEvent] = useState("");
  const [cBirthStart, setCBirthStart] = useState("");
  const [cWant, setCWant] = useState(1);
  const [birthLookup, setBirthLookup] = useState<{ event: string; used: { count: number; days: number } | null } | null>(null);
  const [sKind, setSKind] = useState<"sick_work" | "sick_other">("sick_other");
  const [sStart, setSStart] = useState<string | null>(null);
  const [sEnd, setSEnd] = useState<string | null>(null);
  const [sPhase, setSPhase] = useState<"start" | "end">("start");
  const [sReason, setSReason] = useState("");
  const [wProjects, setWProjects] = useState<ProjectRow[]>([]);
  const [wDate, setWDate] = useState<string | null>(null);
  const [wProjectId, setWProjectId] = useState("");
  const [wHours, setWHours] = useState("");
  const [wReason, setWReason] = useState("");
  const [wResult, setWResult] = useState<{ id: string; mailPreview: boolean; mailSent: boolean } | null>(null);
  useCrumb(step === "menstrual" ? "보건 휴가 신청" : step === "health" ? "건강검진 반차 신청" : CRUMB[step]);

  const holidays = useMemo(() => new Set((data?.holidays ?? []).map((h) => h.date)), [data]);
  const editLeave: MyLeave | null = data && editId ? data.mine.find((m) => m.id === editId) ?? null : null;

  // 수정으로 들어오면 지금 값을 채워 날짜 화면에서 시작
  useEffect(() => {
    if (editId || step !== "kind") return;
    const controller = new AbortController();
    async function loadEligibility() {
      try {
        const { eligible, today } = await fetchReadJson<{ eligible: boolean; today: string }>("/api/leave/requests?menstrualEligibility", { signal: controller.signal });
        if (!controller.signal.aborted) { setMenstrualToday(eligible ? today : null); setMenstrualDenied(!eligible); }
      } catch {
        if (!controller.signal.aborted) setMenstrualToday(null);
      }
    }
    void loadEligibility();
    return () => controller.abort();
  }, [editId, step]);

  useEffect(() => {
    if (!data || !editId || loadedEdit) return;
    setLoadedEdit(true);
    const m = data.mine.find((x) => x.id === editId);
    if (!m || m.startOn < data.asOf || m.type === "birthday_half") return;
    setKind(m.type as AnnualKind);
    setStart(m.startOn);
    setEnd(m.endOn);
    setYm([+m.startOn.slice(0, 4), +m.startOn.slice(5, 7)]);
    setStep("date");
  }, [data, editId, loadedEdit]);

  useEffect(() => {
    if (step !== "wform") return;
    const controller = new AbortController();
    async function loadProjects() {
      try {
        const d = await fetchReadJson<{ projects?: ProjectRow[] }>("/api/leave/projects", { credentials: "same-origin", signal: controller.signal });
        if (!controller.signal.aborted) setWProjects((d.projects ?? []).filter((p) => p.status !== "종료"));
      } catch {
        if (!controller.signal.aborted) setError("프로젝트 목록을 불러오지 못했습니다.");
      }
    }
    void loadProjects();
    return () => controller.abort();
  }, [step]);

  useEffect(() => {
    if (step !== "cbirth" || !cBirthEvent) return;
    const event = cBirthEvent;
    const controller = new AbortController();
    async function loadBirthUsed() {
      try {
        const { birthUsed } = await fetchReadJson<{ birthUsed: { count: number; days: number } }>(`/api/leave/requests?birthEvent=${encodeURIComponent(event)}`, { credentials: "same-origin", signal: controller.signal });
        if (!controller.signal.aborted) setBirthLookup({ event, used: birthUsed });
      } catch {
        if (!controller.signal.aborted) setBirthLookup({ event, used: null });
      }
    }
    void loadBirthUsed();
    return () => controller.abort();
  }, [step, cBirthEvent]);

  function finish(id?: string) {
    setFinished(true);
    router.replace(id ? "/leave/annual/history?" + new URLSearchParams({ id }) : "/leave/annual/history");
  }

  function chooseAgain() {
    if (weekend) router.replace("/leave/annual/new");
    setAgreed(false);
    setApproval(null);
    setError(null);
    setYm(null);
    setStep("kind");
  }

  if (!data) return null;
  if (finished) return <p role="status">내 연차를 여는 중입니다.</p>;
  if (step === "menstrual" && menstrualToday) return (
    <>
      <ProcessCard kind="menstrual" />
      <MenstrualView today={menstrualToday} onBack={chooseAgain} onSuccess={finish} />
    </>
  );
  if (step === "health") return (
    <>
      <ProcessCard kind="health_check" />
      <HealthCheckView today={data.asOf} name={data.me.name} holidays={holidays} onBack={chooseAgain} onSuccess={finish} />
    </>
  );
  if (editLeave?.type === "birthday_half") {
    return <p className="card">생일 반차는 내 연차에서 날짜 변경을 요청할 수 있습니다.{" "}
      <Link className="text-link" href={"/leave/annual/history?" + new URLSearchParams({ id: editLeave.id })}>생일 반차 기록 보기</Link>
    </p>;
  }
  if (editId && !editLeave) {
    return (
      <p className="card">
        수정할 연차를 찾지 못했습니다. <Link className="text-link" href="/leave/annual/history">내 내역으로</Link>
      </p>
    );
  }
  const asOf = data.asOf;
  const cur: [number, number] = ym ?? [+asOf.slice(0, 4), +asOf.slice(5, 7)];
  const isOff = (d: string) => isOffDay(d, holidays) || d < asOf;
  const endEff = kind === "annual" ? end ?? start : start;
  const calc = start && endEff ? calcRequest(kind, start, endEff, holidays) : null;
  const cost = calc?.days ?? 0;

  // 입사 1년 미만: 입사일 기준 매달 생긴 만큼만 (아직 안 생긴 연차는 미리 쓸 수 없다)
  const hire = data.me.hireDate;
  const usedAcc = data.mine.filter((m) => m.type !== "birthday_half" && m.id !== editId).reduce((a, m) => a + m.days, 0);
  const accruedAt = (d: string): number | null => (hire ? accruedMonthly(hire, d) : null);
  const leftAt = (d: string): number | null => {
    const a = accruedAt(d);
    return a === null ? null : a - usedAcc;
  };
  const before = approval?.remainingBefore ?? (data.balance.remaining + (editLeave ? editLeave.days : 0));
  const balanceYear = approval?.balanceYear ?? asOf.slice(0, 4);
  const accLeft = start ? leftAt(start) : null;
  // 1년 미만은 마이너스 불가(막음). 그 밖에는 잔여를 넘어도 급여 공제 동의 뒤 신청 가능.
  const over = !!calc && calc.days !== null && accLeft !== null && cost > Math.min(before, accLeft);
  const minusDays = approval?.negativeDays ?? (editId && accLeft === null ? Math.max(0, cost - before) : 0);
  const cumulativeNegativeDays = approval?.cumulativeNegativeDays ?? Math.max(0, -before) + minusDays;

  function pickKind(k: AnnualKind) {
    setApproval(null);
    setAgreed(false);
    setKind(k);
    if (!editId) {
      setStart(null);
      setEnd(null);
      setAnchor(null);
    }
    setError(null);
    const left = leftAt(asOf);
    setStep(left !== null && left < 0.5 ? "blocked" : "date");
  }
  function pickDate(d: string) {
    setApproval(null);
    setAgreed(false);
    if (kind !== "annual" || anchor === null) {
      setStart(d);
      setEnd(d);
      setAnchor(kind === "annual" ? d : null);
    } else {
      setStart(d < anchor ? d : anchor);
      setEnd(d < anchor ? anchor : d);
      setAnchor(null);
    }
  }
  const overlap = start && endEff ? findOverlap(data.mine, start, endEff, editId ?? undefined) : null;
  function next() {
    setError(null);
    if (overlap || editId) {
      setStep(overlap ? "conflict" : minusDays > 0 && !agreed ? "minus" : "confirm");
      return;
    }
    void run(async () => {
      try {
        const res = await fetch("/api/leave/requests", {
          method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ leaveType: kind, startOn: start, endOn: endEff, preview: true })
        });
        const d = await res.json() as ApprovalResponse;
        const result = res.ok ? approvalFrom(d) : null;
        if (!result) return setError(d.error ?? "연차 잔여를 확인하지 못했습니다.");
        setApproval(result);
        setAgreed(false);
        setStep(result.status === "requested" ? "minus" : "confirm");
      } catch {
        setError("연차 잔여를 확인하지 못했습니다. 잠시 뒤 다시 시도해 주세요.");
      }
    });
  }
  // 제외된 날 설명: 「성탄절과 주말」
  function excludedText(): string {
    if (!start || !endEff) return "없음";
    const labels: string[] = [];
    let weekend = false;
    for (let d = start; d <= endEff; d = addDays(d, 1)) {
      const day = new Date(`${d}T00:00:00Z`).getUTCDay();
      if (day === 0 || day === 6) weekend = true;
      else if (holidays.has(d)) {
        const l = data!.holidays.find((h) => h.date === d)?.label ?? "공휴일";
        if (!labels.includes(l)) labels.push(l);
      }
    }
    const parts = weekend ? [...labels, "주말"] : labels;
    return parts.length === 0 ? "없음" : parts.length === 1 ? parts[0] : `${parts.slice(0, -1).join(", ")}과 ${parts[parts.length - 1]}`;
  }
  function submit(task: () => Promise<void>) {
    void run(async () => {
      setError(null);
      try {
        await task();
      } catch {
        setError("신청 결과를 확인하지 못했습니다. 내 연차에서 먼저 확인해 주세요.");
      }
    });
  }

  async function confirm() {
    if (!start || !endEff) return;
    const base = editId ? { id: editId, leaveType: kind, startOn: start, endOn: endEff } : { leaveType: kind, startOn: start, endOn: endEff };
    const body = { ...base, negativeConsent: agreed, ...(approval && !editId ? {
      expectedStatus: approval.status, expectedNegativeDays: approval.negativeDays,
      expectedCumulativeNegativeDays: approval.cumulativeNegativeDays,
      expectedBalanceYear: approval.balanceYear, expectedRemainingBefore: approval.remainingBefore
    } : {}) };
    const res = await fetch("/api/leave/requests", { method: editId ? "PATCH" : "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const d = (await res.json().catch(() => ({}))) as ApprovalResponse;
    if (!res.ok && (d.code === "negative_consent_required" || d.code === "balance_changed")) {
      const result = approvalFrom(d) ?? (editId && d.negativeDays ? {
        status: "requested" as const, balanceYear, remainingBefore: before,
        negativeDays: d.negativeDays, cumulativeNegativeDays: Math.max(0, -before) + d.negativeDays
      } : null);
      if (result) {
        setApproval(result);
        setAgreed(false);
        setStep(result.status === "requested" ? "minus" : "confirm");
      }
    }
    if (!res.ok) return setError(d.error ?? "신청하지 못했습니다");
    finish(d.id);
  }

  const blockedDate = (() => {
    for (let d = addDays(asOf, 1), g = 0; g < 14; d = addDays(d, 1), g++) if (!isOffDay(d, holidays)) return d;
    return addDays(asOf, 1);
  })();

  // 경조 휴가 (순서도 4): 연차 차감 없음, 대표 승인 없이 바로 확정. 일수·기간은 규칙표(lib/leave/congrats)가 정한다.
  const cPlan = cRow && cRow.kind !== "birth_spouse" && cEvent ? congratsPlan({ kind: cRow.kind, eventOn: cEvent, holidays }) : null;
  const birthUsed = birthLookup?.event === cBirthEvent ? birthLookup.used : null;
  const cBirthPlan = cRow?.kind === "birth_spouse" && cBirthEvent && cBirthStart && birthUsed ? congratsPlan({ kind: "birth_spouse", eventOn: cBirthEvent, startOn: cBirthStart, wantDays: cWant, holidays, birth: birthUsed }) : null;
  async function sendCongrats(row: CongratsRow, eventOn: string, startOn?: string, wantDays?: number) {
    const res = await fetch("/api/leave/requests", {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ leaveType: "congrats", congratsKind: row.kind, eventOn, ...(startOn ? { startOn } : {}), ...(wantDays ? { wantDays } : {}) })
    });
    const d = (await res.json().catch(() => ({}))) as { id?: string; error?: string };
    if (!res.ok) return setError(d.error ?? "신청하지 못했습니다");
    finish(d.id);
  }
  const cRange = (() => {
    if (!cPlan || !cPlan.ok) return { weekend: 0, holiday: 0 };
    let weekend = 0;
    let holiday = 0;
    for (let d = cPlan.startOn; d <= cPlan.endOn; d = addDays(d, 1)) {
      const w = new Date(`${d}T00:00:00Z`).getUTCDay();
      if (w === 0 || w === 6) weekend++;
      else if (holidays.has(d)) holiday++;
    }
    return { weekend, holiday };
  })();
  if (step === "cpick") return <><ProcessCard kind="congrats" /><CongratsPickView picked={cRow} onPick={(r) => { setCRow(r); setError(null); }} onNext={() => { setCEvent(null); setCBirthEvent(""); setCBirthStart(""); setCWant(1); setBirthLookup(null); setYm(null); setStep(cRow?.kind === "birth_spouse" ? "cbirth" : "cdate"); }} onBack={chooseAgain} /></>;
  if (step === "cdate" && cRow) {
    return <><ProcessCard kind="congrats" /><CongratsDateView data={data} row={cRow} ym={cur} onMonth={(y, m) => setYm([y, m])} eventOn={cEvent} onPick={(d) => { setCEvent(d); setError(null); }} startOn={cPlan && cPlan.ok ? cPlan.startOn : null} endOn={cPlan && cPlan.ok ? cPlan.endOn : null} weekendDays={cRange.weekend} holidayDays={cRange.holiday} error={error ?? (cPlan && !cPlan.ok ? cPlan.error : null)} saving={saving} onSend={() => cEvent && submit(() => sendCongrats(cRow, cEvent))} onBack={() => setStep("cpick")} onReset={chooseAgain} /></>;
  }
  if (step === "cbirth" && cRow) {
    return (
      <>
        <ProcessCard kind="congrats" />
        <BirthSpouseView
          eventOn={cBirthEvent}
          onEvent={(v) => { setCBirthEvent(v); setCBirthStart(v); setCWant(1); setBirthLookup(null); setError(null); }}
          startOn={cBirthStart}
          onStart={(v) => { setCBirthStart(v); setError(null); }}
          want={cWant}
          onWant={setCWant}
          usage={birthUsed}
          endOn={cBirthPlan && cBirthPlan.ok ? cBirthPlan.endOn : null}
          deadline={cBirthEvent ? addDays(cBirthEvent, BIRTH_DEADLINE_DAYS) : null}
          error={error ?? (birthLookup?.event === cBirthEvent && !birthUsed ? "배우자 출산 휴가 사용 내역을 불러오지 못했습니다. 출산일을 다시 선택해 주세요." : null) ?? (cBirthPlan && !cBirthPlan.ok ? cBirthPlan.error : null)}
          saving={saving}
          onSend={() => submit(() => sendCongrats(cRow, cBirthEvent, cBirthStart, cWant))}
          onBack={() => setStep("cpick")}
          onReset={chooseAgain}
        />
      </>
    );
  }
  // 병가 (순서도 5): 사전 신청 때는 사유·기간만, 사후 진단서는 끝난 뒤 내 내역에서 올린다. 52조 원문을 화면에 보인다.
  const sCalc = sStart && sEnd ? calcRequest("annual", sStart, sEnd, holidays) : null;
  function pickSick(d: string) {
    setError(null);
    if (sPhase === "start") {
      setSStart(d);
      if (!sEnd || sEnd < d) setSEnd(d);
      setSPhase("end");
    } else {
      if (sStart && d < sStart) {
        setSEnd(sStart);
        setSStart(d);
      } else setSEnd(d);
      setSPhase("start");
    }
  }
  async function sendSick() {
    if (!sStart || !sEnd) return;
    const res = await fetch("/api/leave/requests", { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ leaveType: sKind, startOn: sStart, endOn: sEnd, reason: sReason.trim() }) });
    const d = (await res.json().catch(() => ({}))) as { id?: string; error?: string };
    if (!res.ok) return setError(d.error ?? "신청하지 못했습니다");
    finish(d.id);
  }
  if (step === "sform") {
    return <SickFormView data={data} ym={cur} onMonth={(y, m) => setYm([y, m])} kind={sKind} onKind={setSKind} start={sStart} end={sEnd} phase={sPhase} onPhase={setSPhase} onPick={pickSick} days={sCalc ? sCalc.days : null} reason={sReason} onReason={setSReason} saving={saving} error={error} onBack={chooseAgain} onSend={() => submit(sendSick)} />;
  }
  // 휴일 근무 사전 신청 (순서도 6): 토·일·공휴일·전사연휴만, 프로젝트 담당자 기준으로 사전 승인
  function enterWeekend() {
    setError(null);
    setWDate(null);
    setWProjectId("");
    setWHours("");
    setWReason("");
    setYm(null);
    setStep("wform");
  }
  async function sendWeekend() {
    if (!wDate) return;
    const res = await fetch("/api/leave/weekend", { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ workOn: wDate, reason: wReason.trim(), projectId: wProjectId }) });
    const d = (await res.json().catch(() => ({}))) as { id?: string; error?: string; mailPreview?: boolean; mailSent?: boolean };
    if (!res.ok || !d.id) return setError(d.error ?? "신청하지 못했습니다");
    setWResult({ id: d.id, mailPreview: d.mailPreview === true, mailSent: d.mailSent === true });
  }
  if (wResult && wDate) {
    return <WeekendDoneView {...wResult} mode="request" date={wDate} project="" svcd="" reason={wReason.trim()}
      hours={wHours ? Number(wHours) : null} refresh={null} />;
  }
  if (step === "wform") {
    return (
      <>
        <ProcessCard kind="weekend" />
        <WeekendFormView data={data} ym={cur} onMonth={(y, m) => setYm([y, m])} date={wDate} onPick={(d) => { setWDate(d); setError(null); }} canWork={(d) => d >= asOf && (isWeekend(d) || holidays.has(d))} projects={wProjects} projectId={wProjectId} onProject={setWProjectId} hours={wHours} onHours={setWHours} reason={wReason} onReason={setWReason} saving={saving} error={error} onBack={chooseAgain} onSend={() => submit(sendWeekend)} />
      </>
    );
  }
  if (step === "short" && start && endEff) return <>
      <ProcessCard kind={kind === "annual" ? "annual" : "half"} />
      <ShortView kind={kind} startOn={start} endOn={endEff} cost={cost} left={Math.min(before, accLeft ?? before)} />
      <ApplicationFooter onBack={() => { setStart(null); setEnd(null); setAnchor(null); setApproval(null); setAgreed(false); setStep("date"); }} onReset={chooseAgain} />
    </>;
  if (step === "kind") return <>{menstrualNotice ? <p className="notice warn" role="alert">{menstrualNotice}</p> : null}<KindView onWeekend={enterWeekend} onHealthCheck={() => { setMenstrualNotice(null); setError(null); setStep("health"); }} onMenstrual={menstrualToday ? () => { setMenstrualNotice(null); setStep("menstrual"); } : () => { window.scrollTo({ top: 0, behavior: "smooth" }); setMenstrualNotice(menstrualDenied ? "보건 휴가는 여성 직원만 신청할 수 있습니다." : "보건 휴가 신청 자격을 확인하지 못했습니다. 잠시 뒤 다시 눌러 주세요."); }} onSick={() => { setError(null); setSStart(null); setSEnd(null); setSReason(""); setSPhase("start"); setYm(null); setStep("sform"); }} onPick={pickKind} onCongrats={() => { setError(null); setCRow(null); setStep("cpick"); }} editing={!!editId} /></>;
  if (step === "blocked" && hire) {
    const acc = accruedAt(asOf) ?? 0;
    return <>
      <ProcessCard kind={kind === "annual" ? "annual" : "half"} />
      <BlockedView data={data} left={Math.max(0, acc - usedAcc)} used={usedAcc} accrued={acc} blockedDate={blockedDate} ym={cur} onMonth={(y, m) => setYm([y, m])} />
      <ApplicationFooter onBack={chooseAgain} onReset={chooseAgain} />
    </>;
  }
  if (step === "conflict" && overlap && start && endEff) {
    return <>
      <ProcessCard kind={kind === "annual" ? "annual" : "half"} />
      <ConflictView existing={overlap} kind={kind} startOn={start} endOn={endEff} cost={cost} before={before} />
      <ApplicationFooter onBack={() => setStep("date")} onReset={chooseAgain} />
    </>;
  }
  if (step === "minus" && start && endEff && minusDays > 0) {
    return <>
      <ProcessCard kind={kind === "annual" ? "annual" : "half"} />
      <MinusView kind={kind} startOn={start} endOn={endEff} before={before} balanceYear={balanceYear} balanceReason={approval?.balanceReason} cumulativeNegativeDays={cumulativeNegativeDays} minusDays={minusDays} agreed={agreed} onAgree={setAgreed} />
      {error ? <p role="alert" className="warning">{error}</p> : null}
      <ApplicationFooter onBack={() => setStep("date")} onReset={chooseAgain} onNext={() => { setError(null); setStep("confirm"); }} disabled={!agreed} />
    </>;
  }
  if (step === "confirm" && start && endEff && calc && calc.days !== null) {
    return <>
      <ProcessCard kind={kind === "annual" ? "annual" : "half"} />
      <ConfirmView data={data} kind={kind} startOn={start} endOn={endEff} cost={cost} span={calc.span} before={before} excluded={excludedText()} error={error} editing={!!editId} balanceYear={balanceYear} balanceReason={approval?.balanceReason} cumulativeNegativeDays={cumulativeNegativeDays} minusDays={agreed ? minusDays : 0} />
      <ApplicationFooter onBack={() => setStep(minusDays > 0 ? "minus" : "date")} onReset={chooseAgain} onNext={() => submit(confirm)} busy={saving} nextLabel="신청" />
    </>;
  }
  return (
    <>
      <ProcessCard kind={kind === "annual" ? "annual" : "half"} />
      <DateView
        data={data}
        kind={kind}
        ym={cur}
        onMonth={(y, m) => setYm([y, m])}
        start={start}
        end={endEff ?? null}
        onPick={(date) => { if (!saving) pickDate(date); }}
        isOff={isOff}
        calc={calc}
        before={before}
        over={over}
        editing={!!editId}
      />
      {error ? <p role="alert" className="warning">{error}</p> : null}
      <ApplicationFooter busy={saving} onBack={chooseAgain} onReset={chooseAgain} onNext={over ? () => setStep("short") : next} disabled={!calc || calc.days === null} />
    </>
  );
}

function Application() {
  const query = useSearchParams();
  return <Wizard key={query.toString()} editId={query.get("edit")} weekend={query.get("kind") === "weekend"} />;
}

/** 02 종류 고르기 → 03 날짜(04·05 막힘) → 06 확인 → 07 완료. 수정은 ?edit=휴가 id 로 03 부터. */
export default function AnnualNewPage() {
  return (
    <Suspense fallback={null}>
      <Application />
    </Suspense>
  );
}
