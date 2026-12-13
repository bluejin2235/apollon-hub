"use client";

import { Suspense, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useAnnual, useCrumb } from "@/components/leave-annual/base";
import { BlockedView, ConfirmView, ConflictView, DateView, DoneView, KindView, MinusView, ShortView } from "@/components/leave-annual/views";
import { BirthdayDoneView, BirthdayExceptionView, BirthdayRuleView } from "@/components/leave-annual/birthday-views";
import { MenstrualView } from "@/components/leave-annual/menstrual-view";
import { birthdayRuleDate } from "@/lib/leave/birthday";
import { BirthSpouseView, CongratsDateView, CongratsDoneView, CongratsPickView } from "@/components/leave-annual/congrats-views";
import { SickDoneView, SickFormView } from "@/components/leave-annual/sick-views";
import { WeekendDoneView, WeekendFormView, type ProjectRow } from "@/components/leave-annual/weekend-views";
import { isWeekend } from "@/lib/leave/rules";
import { BIRTH_DEADLINE_DAYS, congratsPlan, type CongratsRow } from "@/lib/leave/congrats";
import { addDays, accruedMonthly } from "@/lib/leave/calc";
import { calcRequest, findOverlap, isOffDay, type AnnualKind, type MyLeave } from "@/lib/leave/annual";

type Step = "kind" | "date" | "blocked" | "conflict" | "minus" | "confirm" | "done" | "bday" | "bexc" | "bdone" | "cpick" | "cdate" | "cbirth" | "cdone" | "sform" | "sdone" | "wform" | "wdone" | "short";
const CRUMB: Record<Step, string> = { kind: "종류 고르기", date: "연차·반차 입력", blocked: "아직 안 생긴 연차", conflict: "겹치는 연차", minus: "마이너스 연차", confirm: "확인", done: "완료", bday: "생일 반차", bexc: "생일 반차 예외 신청", bdone: "생일 반차 신청 결과", cpick: "경조 연차 신청", cdate: "경조사일 확인", cbirth: "배우자 출산 휴가", cdone: "경조 연차 신청 결과", sform: "병가 신청", sdone: "병가 신청 완료", wform: "휴일 근무 사전 신청", wdone: "휴일 근무 신청 결과", short: "신청 일수 확인" };

function Wizard() {
  const { data, reload } = useAnnual();
  const searchParams = useSearchParams();
  const editId = searchParams.get("edit");
  const [step, setStep] = useState<Step | "menstrual">(!editId && searchParams.get("kind") === "weekend" ? "wform" : "kind");
  const [menstrualToday, setMenstrualToday] = useState<string | null>(null);
  const [kind, setKind] = useState<AnnualKind>("annual");
  const [start, setStart] = useState<string | null>(null);
  const [end, setEnd] = useState<string | null>(null);
  const [anchor, setAnchor] = useState<string | null>(null);
  const [ym, setYm] = useState<[number, number] | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{ id: string; cost: number; before: number; notion: "created" | "failed"; mail: "sent" | "off" } | null>(null);
  const [loadedEdit, setLoadedEdit] = useState(false);
  const [agreed, setAgreed] = useState(false);
  const [bDate, setBDate] = useState<string | null>(null);
  const [bReason, setBReason] = useState("");
  const [bResult, setBResult] = useState<{ id: string; date: string; reason: string; pending: boolean; mail: "sent" | "off" } | null>(null);
  const [cRow, setCRow] = useState<CongratsRow | null>(null);
  const [cEvent, setCEvent] = useState<string | null>(null);
  const [cBirthEvent, setCBirthEvent] = useState("");
  const [cBirthStart, setCBirthStart] = useState("");
  const [cWant, setCWant] = useState(1);
  const [birthLookup, setBirthLookup] = useState<{ event: string; used: { count: number; days: number } | null } | null>(null);
  const [cResult, setCResult] = useState<{ row: CongratsRow; startOn: string; endOn: string; days: number; notion: "created" | "failed"; mail: "sent" | "off" } | null>(null);
  const [sKind, setSKind] = useState<"sick_work" | "sick_other">("sick_other");
  const [sStart, setSStart] = useState<string | null>(null);
  const [sEnd, setSEnd] = useState<string | null>(null);
  const [sPhase, setSPhase] = useState<"start" | "end">("start");
  const [sReason, setSReason] = useState("");
  const [sResult, setSResult] = useState<{ id: string; kind: string; startOn: string; endOn: string; days: number; reason: string; mail: "sent" | "off" } | null>(null);
  const [wProjects, setWProjects] = useState<ProjectRow[]>([]);
  const [wDate, setWDate] = useState<string | null>(null);
  const [wProjectId, setWProjectId] = useState("");
  const [wHours, setWHours] = useState("");
  const [wReason, setWReason] = useState("");
  const [wResult, setWResult] = useState<{ id: string; date: string; project: string; svcd: string; reason: string; hours: number | null; mail: "sent" | "off" } | null>(null);
  useCrumb(step === "menstrual" ? "생리 휴가 신청" : CRUMB[step]);

  const holidays = useMemo(() => new Set((data?.holidays ?? []).map((h) => h.date)), [data]);
  const editLeave: MyLeave | null = data && editId ? data.mine.find((m) => m.id === editId) ?? null : null;

  // 수정으로 들어오면 지금 값을 채워 날짜 화면에서 시작
  useEffect(() => {
    if (editId || step !== "kind") return;
    const controller = new AbortController();
    async function loadEligibility() {
      try {
        const response = await fetch("/api/leave/requests?menstrualEligibility", { signal: controller.signal });
        if (!response.ok) throw new Error();
        const { eligible, today } = await response.json() as { eligible: boolean; today: string };
        if (!controller.signal.aborted) setMenstrualToday(eligible ? today : null);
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
        const res = await fetch("/api/leave/projects", { credentials: "same-origin", signal: controller.signal });
        if (!res.ok) throw new Error();
        const d = (await res.json()) as { projects?: ProjectRow[] };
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
        const res = await fetch(`/api/leave/requests?birthEvent=${encodeURIComponent(event)}`, { credentials: "same-origin", signal: controller.signal });
        if (!res.ok) throw new Error();
        const { birthUsed } = (await res.json()) as { birthUsed: { count: number; days: number } };
        if (!controller.signal.aborted) setBirthLookup({ event, used: birthUsed });
      } catch {
        if (!controller.signal.aborted) setBirthLookup({ event, used: null });
      }
    }
    void loadBirthUsed();
    return () => controller.abort();
  }, [step, cBirthEvent]);

  if (!data) return null;
  if (step === "menstrual" && menstrualToday) return <MenstrualView today={menstrualToday} annualRemaining={data.balance.remaining} onBack={() => setStep("kind")} />;
  if (editId && !editLeave && !result) {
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
  const before = data.balance.remaining + (editLeave ? editLeave.days : 0);
  const accLeft = start ? leftAt(start) : null;
  // 1년 미만은 마이너스 불가(막음). 그 밖에는 잔여를 넘어도 급여 공제 동의 뒤 신청 가능.
  const over = !!calc && calc.days !== null && accLeft !== null && cost > Math.min(before, accLeft);
  const minusDays = !!calc && calc.days !== null && accLeft === null && cost > before ? Math.round((cost - before) * 100) / 100 : 0;

  function pickKind(k: AnnualKind) {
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
    setStep(overlap ? "conflict" : minusDays > 0 && !agreed ? "minus" : "confirm");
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
  async function confirm() {
    if (!start || !endEff) return;
    setSaving(true);
    setError(null);
    const base = editId ? { id: editId, leaveType: kind, startOn: start, endOn: endEff } : { leaveType: kind, startOn: start, endOn: endEff };
    const body = minusDays > 0 && agreed ? { ...base, negativeConsent: true } : base;
    const res = await fetch("/api/leave/requests", { method: editId ? "PATCH" : "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const d = (await res.json().catch(() => ({}))) as { error?: string; id?: string; days?: number; notion?: "created" | "failed"; mail?: "sent" | "off" };
    setSaving(false);
    if (!res.ok) return setError(d.error ?? "확정하지 못했습니다");
    const savedBefore = before;
    await reload();
    setResult({ id: String(d.id), cost: Number(d.days ?? cost), before: savedBefore, notion: d.notion ?? "created", mail: d.mail ?? "off" });
    setStep("done");
  }

  const blockedDate = (() => {
    for (let d = addDays(asOf, 1), g = 0; g < 14; d = addDays(d, 1), g++) if (!isOffDay(d, holidays)) return d;
    return addDays(asOf, 1);
  })();

  // 생일 반차 (순서도 3·3-1): 규칙 날짜는 바로 확정, 다른 날짜는 대표 승인 요청
  const bday = data.me.birthday;
  const birthdayRequestOn = (year: string) => {
    const matches = (leave: { type: string; startOn: string }) =>
      leave.type === "birthday_half" && leave.startOn.slice(0, 4) === year;
    return (data.mine.find(matches) ??
      data.pending.find((leave) => leave.status === "requested" && matches(leave)))?.startOn ?? null;
  };
  const birthdayThisYear = birthdayRequestOn(asOf.slice(0, 4));
  const ruleDate = (() => {
    if (!bday) return null;
    const y = +asOf.slice(0, 4);
    const m = +bday.slice(0, 2);
    const dd = +bday.slice(3, 5);
    const thisYear = birthdayRuleDate(y, m, dd, holidays);
    return thisYear >= asOf ? thisYear : birthdayRuleDate(y + 1, m, dd, holidays);
  })();
  async function sendBirthday(date: string, reason: string) {
    setSaving(true);
    setError(null);
    const res = await fetch("/api/leave/requests", {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ leaveType: "birthday_half", startOn: date, endOn: date, ...(reason ? { reason } : {}) })
    });
    const d = (await res.json().catch(() => ({}))) as { id?: string; error?: string; pending?: boolean; mail?: "sent" | "off" };
    setSaving(false);
    if (!res.ok) return setError(d.error ?? "신청하지 못했습니다");
    await reload();
    setBResult({ id: d.id ?? "", date, reason, pending: !!d.pending, mail: d.mail ?? "off" });
    setStep("bdone");
  }
  if (step === "bday") return <BirthdayRuleView data={data} ruleDate={ruleDate} birthdayThisYear={birthdayThisYear} birthdayInRuleYear={ruleDate ? birthdayRequestOn(ruleDate.slice(0, 4)) : null} saving={saving} error={error} onConfirm={() => ruleDate && void sendBirthday(ruleDate, "")} onOther={() => { setError(null); setBDate(null); setBReason(""); setYm(null); setStep("bexc"); }} onBack={() => setStep("kind")} />;
  if (step === "bexc") {
    return <BirthdayExceptionView data={data} ym={cur} onMonth={(y, m) => setYm([y, m])} ruleDate={ruleDate} date={bDate} onPick={setBDate} isOff={isOff} reason={bReason} onReason={setBReason} saving={saving} error={error} onSend={() => bDate && void sendBirthday(bDate, bReason.trim())} onBack={() => { setError(null); setStep("bday"); }} />;
  }
  if (step === "bdone" && bResult) return <BirthdayDoneView id={bResult.id} date={bResult.date} reason={bResult.reason} pending={bResult.pending} mail={bResult.mail} />;
  // 경조 휴가 (순서도 4): 연차 차감 없음, 대표 승인 없이 바로 확정. 일수·기간은 규칙표(lib/leave/congrats)가 정한다.
  const cPlan = cRow && cRow.kind !== "birth_spouse" && cEvent ? congratsPlan({ kind: cRow.kind, eventOn: cEvent, holidays }) : null;
  const birthUsed = birthLookup?.event === cBirthEvent ? birthLookup.used : null;
  const cBirthPlan = cRow?.kind === "birth_spouse" && cBirthEvent && cBirthStart && birthUsed ? congratsPlan({ kind: "birth_spouse", eventOn: cBirthEvent, startOn: cBirthStart, wantDays: cWant, holidays, birth: birthUsed }) : null;
  async function sendCongrats(row: CongratsRow, eventOn: string, startOn?: string, wantDays?: number) {
    setSaving(true);
    setError(null);
    const res = await fetch("/api/leave/requests", {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ leaveType: "congrats", congratsKind: row.kind, eventOn, ...(startOn ? { startOn } : {}), ...(wantDays ? { wantDays } : {}) })
    });
    const d = (await res.json().catch(() => ({}))) as { error?: string; days?: number; startOn?: string; endOn?: string; notion?: "created" | "failed"; mail?: "sent" | "off" };
    setSaving(false);
    if (!res.ok) return setError(d.error ?? "신청하지 못했습니다");
    setCResult({ row, startOn: String(d.startOn), endOn: String(d.endOn), days: Number(d.days ?? row.days), notion: d.notion ?? "created", mail: d.mail ?? "off" });
    setStep("cdone");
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
  if (step === "cpick") return <CongratsPickView picked={cRow} onPick={(r) => { setCRow(r); setError(null); }} onNext={() => { setCEvent(null); setCBirthEvent(""); setCBirthStart(""); setCWant(1); setBirthLookup(null); setYm(null); setStep(cRow?.kind === "birth_spouse" ? "cbirth" : "cdate"); }} onBack={() => setStep("kind")} />;
  if (step === "cdate" && cRow) {
    return <CongratsDateView data={data} row={cRow} ym={cur} onMonth={(y, m) => setYm([y, m])} eventOn={cEvent} onPick={(d) => { setCEvent(d); setError(null); }} startOn={cPlan && cPlan.ok ? cPlan.startOn : null} endOn={cPlan && cPlan.ok ? cPlan.endOn : null} weekendDays={cRange.weekend} holidayDays={cRange.holiday} error={error ?? (cPlan && !cPlan.ok ? cPlan.error : null)} saving={saving} onSend={() => cEvent && void sendCongrats(cRow, cEvent)} onBack={() => setStep("cpick")} />;
  }
  if (step === "cbirth" && cRow) {
    return (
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
        onSend={() => void sendCongrats(cRow, cBirthEvent, cBirthStart, cWant)}
        onBack={() => setStep("cpick")}
      />
    );
  }
  if (step === "cdone" && cResult) return <CongratsDoneView {...cResult} />;
  // 병가 (순서도 5): 신청 때는 사유·기간만, 증명서는 끝난 뒤 내 내역에서 올린다. 52조 원문을 화면에 보인다.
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
    setSaving(true);
    setError(null);
    const res = await fetch("/api/leave/requests", { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ leaveType: sKind, startOn: sStart, endOn: sEnd, reason: sReason.trim() }) });
    const d = (await res.json().catch(() => ({}))) as { id?: string; error?: string; days?: number; mail?: "sent" | "off" };
    setSaving(false);
    if (!res.ok) return setError(d.error ?? "신청하지 못했습니다");
    setSResult({ id: d.id ?? "", kind: sKind, startOn: sStart, endOn: sEnd, days: Number(d.days ?? sCalc?.days ?? 0), reason: sReason.trim(), mail: d.mail ?? "off" });
    setStep("sdone");
  }
  if (step === "sform") {
    return <SickFormView data={data} ym={cur} onMonth={(y, m) => setYm([y, m])} kind={sKind} onKind={setSKind} start={sStart} end={sEnd} phase={sPhase} onPhase={setSPhase} onPick={pickSick} days={sCalc ? sCalc.days : null} reason={sReason} onReason={setSReason} saving={saving} error={error} onSend={() => void sendSick()} />;
  }
  if (step === "sdone" && sResult) return <SickDoneView {...sResult} />;
  // 휴일 근무 사전 신청 (순서도 6): 토·일·공휴일·전사연휴만, 프로젝트 SV·CD 자동, 대표 승인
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
    const proj = wProjects.find((p) => p.id === wProjectId);
    if (!wDate || !proj) return;
    setSaving(true);
    setError(null);
    const res = await fetch("/api/leave/weekend", { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ workOn: wDate, reason: wReason.trim(), project: proj.name, projectId: proj.id, svId: proj.sv_user_id }) });
    const d = (await res.json().catch(() => ({}))) as { id?: string; error?: string };
    setSaving(false);
    if (!res.ok) return setError(d.error ?? "신청하지 못했습니다");
    const h = Number(wHours);
    setWResult({ id: d.id ?? "", date: wDate, project: proj.name, svcd: [proj.sv_name, proj.cd_name].filter(Boolean).join(" · "), reason: wReason.trim(), hours: wHours && Number.isFinite(h) ? h : null, mail: "off" });
    setStep("wdone");
  }
  if (step === "wform") {
    const project = wProjects.find((p) => p.id === wProjectId);
    return (
      <>
        {project && (!project.sv_user_id || !project.cd_user_id) ? <p className="notice" role="status">SV·CD 미지정 시 대표가 대신 승인합니다</p> : null}
        <WeekendFormView data={data} ym={cur} onMonth={(y, m) => setYm([y, m])} date={wDate} onPick={(d) => { setWDate(d); setError(null); }} canWork={(d) => d >= asOf && (isWeekend(d) || holidays.has(d))} projects={wProjects} projectId={wProjectId} onProject={setWProjectId} hours={wHours} onHours={setWHours} reason={wReason} onReason={setWReason} saving={saving} error={error} onSend={() => void sendWeekend()} />
      </>
    );
  }
  if (step === "wdone" && wResult) return <WeekendDoneView id={wResult.id} mode="request" date={wResult.date} project={wResult.project} svcd={wResult.svcd} reason={wResult.reason} hours={wResult.hours} refresh={null} mail={wResult.mail} />;
  if (step === "short" && start && endEff) return <ShortView kind={kind} startOn={start} endOn={endEff} cost={cost} left={Math.min(before, accLeft ?? before)} onRedo={() => (setStart(null), setEnd(null), setAnchor(null), setStep("date"))} />;
  if (step === "kind") return <KindView onWeekend={enterWeekend} onMenstrual={menstrualToday ? () => setStep("menstrual") : undefined} onSick={() => { setError(null); setSStart(null); setSEnd(null); setSReason(""); setSPhase("start"); setYm(null); setStep("sform"); }} onPick={pickKind} onBirthday={() => { setError(null); setStep("bday"); }} onCongrats={() => { setError(null); setCRow(null); setStep("cpick"); }} editing={!!editId} />;
  if (step === "blocked" && hire) {
    const acc = accruedAt(asOf) ?? 0;
    return <BlockedView data={data} left={Math.max(0, acc - usedAcc)} used={usedAcc} accrued={acc} blockedDate={blockedDate} ym={cur} onMonth={(y, m) => setYm([y, m])} onBack={() => setStep("kind")} />;
  }
  if (step === "conflict" && overlap && start && endEff) {
    return <ConflictView existing={overlap} kind={kind} startOn={start} endOn={endEff} cost={cost} before={before} onRedo={() => setStep("date")} onKind={() => setStep("kind")} />;
  }
  if (step === "minus" && start && endEff && minusDays > 0) {
    return <MinusView kind={kind} startOn={start} endOn={endEff} cost={cost} before={before} minusDays={minusDays} agreed={agreed} onAgree={setAgreed} onBack={() => setStep("date")} onNext={() => setStep("confirm")} />;
  }
  if (step === "confirm" && start && endEff && calc && calc.days !== null) {
    return <ConfirmView data={data} kind={kind} startOn={start} endOn={endEff} cost={cost} span={calc.span} before={before} excluded={excludedText()} saving={saving} error={error} editing={!!editId} minusDays={agreed ? minusDays : 0} onBack={() => setStep(minusDays > 0 ? "minus" : "date")} onConfirm={() => void confirm()} />;
  }
  if (step === "done" && result && start && endEff) {
    return <DoneView kind={kind} startOn={start} endOn={endEff} cost={result.cost} before={result.before} notion={result.notion} mail={result.mail} editing={!!editId} id={result.id} minusDays={result.cost > result.before ? Math.round((result.cost - result.before) * 100) / 100 : 0} />;
  }
  return (
    <DateView
      data={data}
      kind={kind}
      ym={cur}
      onMonth={(y, m) => setYm([y, m])}
      start={start}
      end={endEff ?? null}
      onPick={pickDate}
      isOff={isOff}
      calc={calc}
      before={before}
      over={over}
      minus={minusDays > 0}
      onNext={over ? () => setStep("short") : next}
      onBack={() => setStep("kind")}
      editing={!!editId}
    />
  );
}

/** 02 종류 고르기 → 03 날짜(04·05 막힘) → 06 확인 → 07 완료. 수정은 ?edit=휴가 id 로 03 부터. */
export default function AnnualNewPage() {
  return (
    <Suspense fallback={null}>
      <Wizard />
    </Suspense>
  );
}
