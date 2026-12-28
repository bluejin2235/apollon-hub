"use client";

import { FOUNDATION_DAY_LABEL } from "@/lib/leave/holidays";
import { useSubmitLock } from "@/hooks/use-submit-lock";
import { useEffect, useState } from "react";
import { AUTO_BIRTHDAY_REASON } from "@/lib/leave/birthday";
import { canRequestChange } from "@/lib/leave/edit";
import { extendedHalf, canChangeHalf, changeHalfFor, CHANGE_HALF_LABEL, shiftChangeEnd, type ChangeHalf } from "@/lib/leave/change-request";
import { annualPhase } from "@/lib/leave/in-progress-edit";
import { rangeFull } from "@/lib/leave/annual";
import { MENSTRUAL_PORTIONS, type MenstrualPortion } from "@/lib/leave/menstrual";
import { healthCheckText, healthCheckType, isHealthCheck } from "@/lib/leave/rules";
import { LedgerDialog, displayDays, leaveLabel, leaveResponse } from "./ledger-ui";
import type { TimelineItem } from "./my-leave";
import { SickHistory, type MySick } from "./sick-views";
import { ProcessCard } from "./process-card";
import { OngoingChangeDialog } from "./ongoing-change-dialog";
import { WeekendHistory, WeekendReportView, type MyWeekend } from "./weekend-views";

const json = (body: object): RequestInit => ({
  method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body)
});
const minutes = (value: string) => {
  if (!/^\d{2}:\d{2}$/.test(value)) return null;
  const [hour, minute] = value.split(":").map(Number);
  return hour * 60 + minute;
};

function WeekendReport({ row, busy, error, onSend }: { row: MyWeekend; busy: boolean; error: string | null; onSend: (hours: number, note: string, workPlace: string) => void }) {
  const [start, setStart] = useState("09:00");
  const [end, setEnd] = useState("18:00");
  const [rest, setRest] = useState("60");
  const [note, setNote] = useState("");
  const [workPlace, setWorkPlace] = useState("");
  const first = minutes(start);
  const last = minutes(end);
  const pause = Number(rest);
  const hours = first === null || last === null || !Number.isFinite(pause) || pause < 0
    ? null : Math.round(Math.max(0, (last >= first ? last - first : last + 1440 - first) - pause) / 6) / 10;
  return <><ProcessCard kind="weekend" /><WeekendReportView date={row.work_on} project={row.project ?? ""} start={start} onStart={setStart}
    end={end} onEnd={setEnd} rest={rest} onRest={setRest} note={note} onNote={setNote}
    workPlace={workPlace} onWorkPlace={setWorkPlace} hours={hours} saving={busy}
    error={error} onSend={() => { if (hours !== null) onSend(hours, note.trim(), workPlace.trim()); }} embedded /></>;
}

export type LeaveAction = "edit" | "cancel" | "request";

export function MyLeaveDetail({ item, today, remaining, holidays, initialMode, openReport, onRefresh, onClose }: {
  item: TimelineItem;
  remaining: number;
  holidays: Set<string>;
  today: string;
  openReport: boolean;
  initialMode: LeaveAction | null;
  onRefresh: () => Promise<void>;
  onClose: () => void;
}) {
  const [mode, setMode] = useState<LeaveAction | null>(initialMode);
  const [uploaded, setUploaded] = useState<{ path: string; name: string; at: string } | null>(null);
  const [cert, setCert] = useState<{ path: string; name: string } | null>(null);
  const certPath = item.sick?.cert_path;
  const certName = item.sick?.cert_name;
  useEffect(() => {
    if (!certPath || certName || uploaded?.path === certPath) return;
    const controller = new AbortController();
    const query = new URLSearchParams({ id: item.id });
    void leaveResponse<{ requests: MySick[] }>("/api/leave/requests?" + query, { signal: controller.signal })
      .then(({ requests }) => {
        const record = requests[0];
        if (!controller.signal.aborted && record?.cert_path === certPath && record.cert_name) {
          setCert({ path: certPath, name: record.cert_name });
        }
      }).catch(() => undefined);
    return () => controller.abort();
  }, [item.id, certPath, certName, uploaded?.path]);
  const [report, setReport] = useState(openReport);
  const [reason, setReason] = useState("");
  const [requestKind, setRequestKind] = useState<"change" | "cancel">("change");
  const [newHalf, setNewHalf] = useState(() => changeHalfFor(item.kind, item.menstrualPortion ?? (item.days === 1 ? "full" : "am")));
  const [portion, setPortion] = useState<MenstrualPortion>(item.menstrualPortion ?? (item.days === 1 ? "full" : "am"));
  const [wantDays, setWantDays] = useState(String(item.days ?? 1));
  const [recordReason, setRecordReason] = useState(item.sick?.reason ?? item.weekend?.reason ?? "");
  const [start, setStart] = useState(item.startOn);
  const [end, setEnd] = useState(item.endOn);
  const [needsConsent, setNeedsConsent] = useState(false);
  const [consent, setConsent] = useState(false);
  const { pending: busy, run: withLock } = useSubmitLock();
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const foundation = item.kind === "company_holiday" && item.reason === FOUNDATION_DAY_LABEL;
  const birthday = item.kind === "birthday_half";
  const healthCheck = isHealthCheck(item.kind);
  const ongoing = annualPhase(item, today) === "ongoing";
  const upcoming = !ongoing && item.startOn >= today;
  const canEdit = item.editable && upcoming && !birthday;
  const canCancel = canEdit;
  const changeRequested = item.changeRequested;
  const canRequest = canRequestChange(item.status, !!item.weekend) && (birthday || !upcoming) && !changeRequested;
  const multipleDays = item.kind === "annual" || !!item.sick;
  const requestRange = multipleDays || extendedHalf(item.kind, item.startOn, item.endOn) || (item.kind === "congrats" && item.startOn !== item.endOn);
  const weekendUrl = "/api/leave/weekend/" + encodeURIComponent(item.id);
  const canReport = item.weekend?.status === "approved" && item.startOn <= today;

  function run<T>(task: () => Promise<T>, success: string | ((result: T) => string), close = false) {
    return withLock(async () => {
      setMessage(null);
      setError(null);
      try {
        const result = await task();
        await onRefresh();
        if (close) onClose();
        else {
          setMode(null);
          setReport(false);
          setMessage(typeof success === "function" ? success(result) : success);
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : "처리하지 못했습니다.");
      }
    });
  }

  function edit() {
    void run(async () => {
      const response = await fetch("/api/leave/requests", {
        ...json({ id: item.id, leaveType: healthCheck ? healthCheckType(newHalf) ?? item.kind : item.kind, startOn: start, endOn: multipleDays ? end : start, negativeConsent: consent,
          ...(item.kind === "menstrual" ? { portion } : {}), ...(item.birthSpouse ? { wantDays } : {}),
          ...(item.sick ? { leaveReason: recordReason } : {}), ...(item.weekend ? { workReason: recordReason } : {}) }),
        method: "PATCH", credentials: "same-origin"
      });
      const result = await response.json().catch(() => ({})) as { code?: string; error?: string };
      if (!response.ok) {
        setNeedsConsent(result.code === "negative_consent_required");
        throw new Error(result.error ?? "기록을 수정하지 못했습니다.");
      }
    }, "수정 내용을 저장했습니다.");
  }

  function upload(id: string, file?: File) {
    if (!file) return;
    void run(async () => {
      const body = new FormData();
      body.append("file", file);
      const { path } = await leaveResponse<{ path: string }>("/api/leave/sick-cert", { method: "POST", body });
      const { uploadedAt } = await leaveResponse<{ uploadedAt: string }>("/api/leave/sick-cert", { ...json({ id, path }), method: "PATCH" });
      setUploaded({ path, name: file.name, at: uploadedAt });
    }, "사후 진단서를 올렸습니다. 대표이사 면담을 거쳐 최종 승인합니다.");
  }

  if (ongoing && canRequest && mode === "request") {
    // 12-24 승인 시안: 취소 · 종류 바꾸기 · 날짜 · 기간 바꾸기를 대표이사 승인 요청으로 보낸다
    return <OngoingChangeDialog item={item} today={today} remaining={remaining} holidays={holidays} onClose={onClose}
      onSent={async () => { await onRefresh(); setMode(null); setMessage("대표에게 수정 요청을 보냈습니다."); }} />;
  }

  return (
    <LedgerDialog wide={Boolean(item.weekend)} title={(item.sick ? "병가" : leaveLabel(item.kind)) + " 상세"} onClose={onClose} closeDisabled={busy} closeAtBottom>
      {item.sick ? <SickHistory items={[uploaded && (!item.sick.cert_uploaded_at || uploaded.at >= item.sick.cert_uploaded_at) ? {
        ...item.sick, cert_path: uploaded.path, cert_name: uploaded.name, cert_uploaded_at: uploaded.at
      } : { ...item.sick, cert_name: certName ?? (cert && cert.path === certPath ? cert.name : undefined) }]} today={today} onUpload={upload} uploading={busy ? item.id : null} message={null} embedded /> : item.weekend ? <>
        <WeekendHistory items={[item.weekend]} today={today} onCancel={() => { setReport(false); setError(null); setMode("cancel"); }}
          onReport={() => { setMode(null); setReport((value) => !value); setError(null); }} embedded busy={busy} />
        {canReport && report && item.weekend ? <WeekendReport row={item.weekend} busy={busy} error={error} onSend={(hours, note, workPlace) => void run(
          () => leaveResponse<{ placeSaved: boolean }>("/api/leave/weekend/" + encodeURIComponent(item.id), json({ action: "complete", hours, note, workPlace })),
          (result) => workPlace && !result.placeSaved
            ? "근무 보고를 보냈습니다. 근무 장소는 기록 칸이 추가된 뒤부터 저장할 수 있습니다."
            : "근무 보고를 보냈습니다. 대표 확인을 기다리고 있습니다."
        )} /> : null}
      </> : <div className="details"><dl className="facts">
        <div><dt>종류</dt><dd>{foundation ? FOUNDATION_DAY_LABEL : healthCheckText(item.kind) ?? leaveLabel(item.kind)}{birthday ? " · 오후" : ""}</dd></div>
        <div><dt>기간</dt><dd>{rangeFull(item.startOn, item.endOn)}</dd></div>
        <div><dt>일수</dt><dd>{displayDays(item.days)}</dd></div>
        <div><dt>상태</dt><dd><span className={`badge ${item.status === "cancelled" ? "" : item.status === "rejected" ? "warn" : item.status === "requested" ? "tint" : "good"}`}>{item.status === "cancelled" ? "취소" : item.status === "rejected" ? "반려" : item.status === "requested" ? "대표 승인 대기" : ongoing ? "진행 중" : upcoming ? "예정" : "완료"}</span></dd></div>
      </dl></div>}
      {birthday ? <p className="notice">{item.reason === AUTO_BIRTHDAY_REASON ? "자동 등록됨 · " : ""}연차 차감 없음 · 같은 해 근무일로 날짜를 바꾸려면 사유를 적어 수정 요청을 보내 주세요. 대표가 승인하면 반영됩니다.</p> : null}
      {foundation || healthCheck ? <p className="notice">연차 차감 없음</p> : null}
      {item.reason && !foundation && !(birthday && item.reason === AUTO_BIRTHDAY_REASON) && !item.sick && !item.weekend ? <p className="private-reason">{item.reason}</p> : null}
      {item.note ? <p className="notice">{item.status === "rejected" ? "반려 사유 · " : ""}{item.note}</p> : null}
      {item.changeRejectNote ? <p className="notice">수정 요청 반려 사유 · {item.changeRejectNote}</p> : null}
      {message ? <p role="status" className="toast">{message}</p> : null}
      {error && !(canReport && report) ? <p role="alert" className="notice warn">{error}</p> : null}
      {changeRequested && !message ? <p className="notice">대표가 수정 요청을 확인하고 있습니다.</p> : null}
      {mode === "edit" && canEdit ? <form className="details stack" onSubmit={(event) => { event.preventDefault(); edit(); }}>
        <label className="stack input-label">{item.weekend ? "근무일" : item.kind === "congrats" && !item.birthSpouse ? "경조사일" : "시작일"}<input className="field" type="date" required min={today} value={start} onChange={(event) => { setStart(event.target.value); setNeedsConsent(false); setConsent(false); }} /></label>
        {multipleDays ? <label className="stack input-label">마지막 날<input className="field" type="date" required min={start || today} value={end} onChange={(event) => { setEnd(event.target.value); setNeedsConsent(false); setConsent(false); }} /></label> : null}
        {item.kind === "menstrual" ? <label className="stack input-label">사용 시간
          <select className="field" value={portion} onChange={(event) => setPortion(event.target.value as MenstrualPortion)}>
            {Object.entries(MENSTRUAL_PORTIONS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </label> : null}
        {healthCheck ? <label className="stack input-label">사용 시간
          <select className="field" value={newHalf ?? "am"} onChange={(event) => setNewHalf(event.target.value as ChangeHalf)}>
            <option value="am">오전</option><option value="pm">오후</option>
          </select>
        </label> : null}
        {item.birthSpouse ? <label className="stack input-label">사용 일수<input className="field" type="number" min={1} max={10} required value={wantDays} onChange={(event) => setWantDays(event.target.value)} /></label> : null}
        {item.sick || item.weekend ? <label className="stack input-label">{item.sick ? "병가 사유" : "근무 사유"}<textarea className="field" required maxLength={item.sick ? 500 : 300} value={recordReason} onChange={(event) => setRecordReason(event.target.value)} /></label> : null}
        {needsConsent ? <label className="row"><input type="checkbox" checked={consent} onChange={(event) => setConsent(event.target.checked)} />초과 사용 일수의 급여 공제에 동의합니다.</label> : null}
        <button type="submit" className="btn" disabled={busy || (needsConsent && !consent)}>{busy ? "보내는 중" : "저장"}</button>
      </form> : null}
      {mode === "cancel" && canCancel ? <div className="details stack">
        <p>이 기록을 취소할까요?</p>
        <button type="button" className="btn danger" disabled={busy} onClick={() => void run(() => item.weekend ? leaveResponse(weekendUrl, json({ action: "cancel" })) : leaveResponse("/api/leave/requests?id=" + encodeURIComponent(item.id), { method: "DELETE" }), "", true)}>{busy ? "보내는 중" : "취소하기"}</button>
      </div> : null}
      {mode === "request" && canRequest ? <form className="details stack" onSubmit={(event) => {
        event.preventDefault();
        if (reason.trim()) void run(() => leaveResponse("/api/leave/annual/change-request", json({ id: item.id, kind: item.kind, reason: reason.trim(), requestKind,
          ...(requestKind === "change" ? { newStartOn: start, newEndOn: requestRange ? end : start, newHalf } : {}) })), "대표에게 수정 요청을 보냈습니다.");
      }}>
        <label className="stack input-label">요청 구분
          <select className="field" value={requestKind} onChange={(event) => setRequestKind(event.target.value === "cancel" ? "cancel" : "change")}>
            <option value="change">날짜 변경 요청</option><option value="cancel">취소 요청</option>
          </select>
        </label>
        {requestKind === "change" ? <>
          <label className="stack input-label">{requestRange ? "바꿀 날짜 · 시작일" : "바꿀 날짜"}
            <input className="field" type="date" required value={start} onChange={(event) => {
              const date = event.target.value;
              setEnd(shiftChangeEnd(start, end, date));
              setStart(date);
            }} />
          </label>
          {requestRange ? <label className="stack input-label">바꿀 날짜 · 종료일
            <input className="field" type="date" required min={start} value={end} onChange={(event) => setEnd(event.target.value)} />
          </label> : null}
          {canChangeHalf(item.kind) ? <label className="stack input-label">{requestRange ? "첫날 사용 시간" : "사용 시간"}
            <select className="field" value={newHalf ?? ""} onChange={(event) => setNewHalf(event.target.value as ChangeHalf)}>
              <option value="am">오전</option><option value="pm">오후</option>
              {item.kind === "menstrual" ? <option value="full">종일</option> : null}
            </select>
          </label> : newHalf ? <p className="small muted">사용 시간 · {CHANGE_HALF_LABEL[newHalf]}</p> : null}
        </> : null}
        <label className="stack input-label">수정 요청 사유<textarea className="field" required maxLength={300} value={reason} onChange={(event) => setReason(event.target.value)} /></label>
        <button type="submit" className="btn" disabled={busy || !reason.trim()}>{busy ? "보내는 중" : "대표에게 보내기"}</button>
      </form> : null}
    </LedgerDialog>
  );
}
