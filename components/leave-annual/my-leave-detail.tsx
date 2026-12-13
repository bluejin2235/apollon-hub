"use client";

import { useState } from "react";
import { ANNUAL_KINDS, LIST_TYPES, rangeFull, type AnnualKind } from "@/lib/leave/annual";
import type { LeaveType } from "@/lib/leave/rules";
import { LedgerDialog, displayDays, leaveLabel, leaveResponse } from "./ledger-ui";
import type { TimelineItem } from "./my-leave";
import { SickHistory } from "./sick-views";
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
  return <WeekendReportView date={row.work_on} project={row.project ?? ""} start={start} onStart={setStart}
    end={end} onEnd={setEnd} rest={rest} onRest={setRest} note={note} onNote={setNote}
    workPlace={workPlace} onWorkPlace={setWorkPlace} hours={hours} saving={busy}
    error={error} onSend={() => { if (hours !== null) onSend(hours, note.trim(), workPlace.trim()); }} embedded />;
}

export function MyLeaveDetail({ item, today, ceo, openReport, onRefresh, onClose }: {
  item: TimelineItem;
  today: string;
  openReport: boolean;
  ceo: boolean;
  onRefresh: () => Promise<void>;
  onClose: () => void;
}) {
  const [mode, setMode] = useState<"edit" | "cancel" | "request" | null>(null);
  const [report, setReport] = useState(openReport);
  const [reason, setReason] = useState("");
  const [start, setStart] = useState(item.startOn);
  const [end, setEnd] = useState(item.endOn);
  const [needsConsent, setNeedsConsent] = useState(false);
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const upcoming = item.startOn >= today;
  const canEdit = item.leave && upcoming && ANNUAL_KINDS.includes(item.kind as AnnualKind);
  const canCancel = item.leave && upcoming;
  const changeRequested = item.leave?.changeRequested;
  const canRequest = item.leave && !upcoming && !changeRequested && LIST_TYPES.includes(item.kind as LeaveType);
  const canReport = item.weekend?.status === "approved" && item.startOn <= today;

  async function run<T>(task: () => Promise<T>, success: string | ((result: T) => string), close = false) {
    if (busy) return;
    setBusy(true);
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
    } finally {
      setBusy(false);
    }
  }

  function edit() {
    void run(async () => {
      const response = await fetch("/api/leave/requests", {
        ...json({ id: item.id, leaveType: item.kind, startOn: start, endOn: item.kind === "annual" ? end : start, negativeConsent: consent }),
        method: "PATCH", credentials: "same-origin"
      });
      const result = await response.json().catch(() => ({})) as { code?: string; error?: string };
      if (!response.ok) {
        setNeedsConsent(result.code === "negative_consent_required");
        throw new Error(result.error ?? "연차를 수정하지 못했습니다.");
      }
    }, "연차 날짜를 수정했습니다.");
  }

  function upload(id: string, file?: File) {
    if (!file) return;
    void run(async () => {
      const body = new FormData();
      body.append("file", file);
      const { path } = await leaveResponse<{ path: string }>("/api/leave/sick-cert", { method: "POST", body });
      await leaveResponse("/api/leave/sick-cert", { ...json({ id, path }), method: "PATCH" });
    }, "증명서를 올렸습니다. 대표 확인과 상담을 거쳐 승인합니다.");
  }

  if (item.sick) return (
    <LedgerDialog title="병가 상세" onClose={onClose}>
      {error ? <p role="alert" className="notice warn">{error}</p> : null}
      <SickHistory items={[item.sick]} today={today} onUpload={upload} uploading={busy ? item.id : null} message={message} embedded />
    </LedgerDialog>
  );

  if (item.weekend) {
    const row = item.weekend;
    return (
      <LedgerDialog title="휴일 근무 상세" onClose={onClose}>
        {message ? <p role="status" className="toast">{message}</p> : null}
        {error && !(canReport && report) ? <p role="alert" className="notice warn">{error}</p> : null}
        <WeekendHistory items={[row]} today={today} ceo={ceo} onCancel={(id) => void run(() => leaveResponse("/api/leave/weekend/" + encodeURIComponent(id), json({ action: "cancel" })), "", true)}
          onReport={() => { setReport((value) => !value); setError(null); }} embedded busy={busy} />
        {canReport && report ? <WeekendReport row={row} busy={busy} error={error} onSend={(hours, note, workPlace) => void run(
          () => leaveResponse<{ placeSaved: boolean }>("/api/leave/weekend/" + encodeURIComponent(row.id), json({ action: "complete", hours, note, workPlace })),
          (result) => workPlace && !result.placeSaved
            ? "근무 보고를 보냈습니다. 근무 장소는 기록 칸이 추가된 뒤부터 저장할 수 있습니다."
            : "근무 보고를 보냈습니다. 대표 확인을 기다리고 있습니다."
        )} /> : null}
      </LedgerDialog>
    );
  }

  return (
    <LedgerDialog title={leaveLabel(item.kind) + " 상세"} onClose={onClose}>
      <div className="details"><dl className="facts">
        <div><dt>종류</dt><dd>{leaveLabel(item.kind)}</dd></div>
        <div><dt>기간</dt><dd>{rangeFull(item.startOn, item.endOn)}</dd></div>
        <div><dt>일수</dt><dd>{displayDays(item.days)}</dd></div>
        <div><dt>상태</dt><dd><span className="badge tint">{item.status === "cancelled" ? "취소" : item.status === "rejected" ? "반려" : item.status === "requested" ? "승인 대기" : upcoming ? "예정" : "완료"}</span></dd></div>
      </dl></div>
      {item.reason ? <p className="private-reason">{item.reason}</p> : null}
      {item.note ? <p className="notice">{item.note}</p> : null}
      {message ? <p role="status" className="toast">{message}</p> : null}
      {error ? <p role="alert" className="notice warn">{error}</p> : null}
      {changeRequested && !message ? <p className="notice">대표가 수정 요청을 확인하고 있습니다.</p> : null}
      <div className="actions">
        {canEdit ? <button type="button" className="btn alt" onClick={() => { setStart(item.startOn); setEnd(item.endOn); setNeedsConsent(false); setConsent(false); setError(null); setMode(mode === "edit" ? null : "edit"); }} aria-expanded={mode === "edit"}>수정</button> : null}
        {canCancel ? <button type="button" className="btn danger-outline" onClick={() => setMode(mode === "cancel" ? null : "cancel")} aria-expanded={mode === "cancel"}>취소</button> : null}
        {canRequest ? <button type="button" className="btn" onClick={() => setMode(mode === "request" ? null : "request")} aria-expanded={mode === "request"}>수정 요청</button> : null}
      </div>
      {mode === "edit" ? <form className="details stack" onSubmit={(event) => { event.preventDefault(); edit(); }}>
        <label className="stack input-label">시작일<input className="field" type="date" required min={today} value={start} onChange={(event) => { setStart(event.target.value); setNeedsConsent(false); setConsent(false); }} /></label>
        {item.kind === "annual" ? <label className="stack input-label">마지막 날<input className="field" type="date" required min={start || today} value={end} onChange={(event) => { setEnd(event.target.value); setNeedsConsent(false); setConsent(false); }} /></label> : null}
        {needsConsent ? <label className="row"><input type="checkbox" checked={consent} onChange={(event) => setConsent(event.target.checked)} />초과 사용 일수의 급여 공제에 동의합니다.</label> : null}
        <button type="submit" className="btn" disabled={busy || (needsConsent && !consent)}>저장</button>
      </form> : null}
      {mode === "cancel" ? <div className="details stack">
        <p>연차를 취소할까요?</p>
        <button type="button" className="btn danger" disabled={busy} onClick={() => void run(() => leaveResponse("/api/leave/requests?id=" + encodeURIComponent(item.id), { method: "DELETE" }), "", true)}>취소하기</button>
      </div> : null}
      {mode === "request" ? <form className="details stack" onSubmit={(event) => {
        event.preventDefault();
        if (reason.trim()) void run(() => leaveResponse("/api/leave/annual/change-request", json({ id: item.id, reason: reason.trim() })), "대표에게 수정 요청을 보냈습니다.");
      }}>
        <label className="stack input-label">수정 요청 내용<textarea className="field" required maxLength={300} value={reason} onChange={(event) => setReason(event.target.value)} /></label>
        <button type="submit" className="btn" disabled={busy || !reason.trim()}>대표에게 보내기</button>
      </form> : null}
    </LedgerDialog>
  );
}
