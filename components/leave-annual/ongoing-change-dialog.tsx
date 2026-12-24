"use client";

// 진행 중 연차(오늘 걸친 연차)의 「연차 수정 요청」 팝업 — 블루진 12-24 승인 시안
// (D:\Apollon\org\_system\보기용\20261223_수정요청UI시안\ A_처음 · B_취소 · C_종류바꾸기_마이너스 · D_기간바꾸기 · E_휴대폰375)
import { useEffect, useMemo, useState } from "react";
import { addDays } from "@/lib/leave/calc";
import { isLeaveOffDay } from "@/lib/leave/rules";
import { monthDay } from "@/lib/leave/in-progress-edit";
import { WEEK, dowOf } from "@/lib/leave/annual";
import { ANNUAL_KINDS, ANNUAL_KIND_LABEL, HALF_OF, annualChangeDays, blockedReason, isAnnualKind, type AnnualKind, type OngoingChoice } from "@/lib/leave/ongoing-change";
import { LedgerDialog, leaveLabel, leaveResponse } from "./ledger-ui";
import type { TimelineItem } from "./my-leave";
import "./ongoing-change.css";

const num = (n: number) => (Number.isFinite(n) ? n : 0).toFixed(2);
const days = (n: number) => num(n).replace("-", "−") + "일";
const signed = (n: number) => (n > 0 ? "+" : n < 0 ? "−" : "±") + num(Math.abs(n));
const fullDate = (d: string) => `${+d.slice(0, 4)}년 ${+d.slice(5, 7)}월 ${+d.slice(8, 10)}일(${WEEK[dowOf(d)]})`;
const inputDate = (d: string) => `${d.slice(0, 4)}. ${d.slice(5, 7)}. ${d.slice(8, 10)}. (${WEEK[dowOf(d)]})`;

type Preview = { days?: number; negativeDays?: number; balances?: { year: string; remaining: number }[]; error?: string };

const Info = () => <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9" /><path d="M12 11v5m0-9v.5" /></svg>;
const ICONS: Record<OngoingChoice, React.ReactNode> = {
  cancel: <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9" /><path d="M9 9l6 6m0-6l-6 6" /></svg>,
  kind: <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 8h16l-4-4M20 16H4l4 4" /></svg>,
  dates: <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="5" width="18" height="16" rx="3" /><path d="M7 3v4m10-4v4M3 10h18m-14 5h3" /></svg>
};

export function OngoingChangeDialog({ item, today, remaining, holidays, onClose, onSent }: {
  item: TimelineItem; today: string; remaining: number; holidays: Set<string>;
  onClose: () => void; onSent: () => Promise<void>;
}) {
  const original: AnnualKind = isAnnualKind(item.kind) ? item.kind : "annual";
  const before = Number(item.days ?? 0);
  const [choice, setChoice] = useState<OngoingChoice | null>(null);
  const [kind, setKind] = useState<AnnualKind>(original);
  const [start, setStart] = useState(item.startOn);
  const [end, setEnd] = useState(item.endOn);
  const [reason, setReason] = useState("");
  const [consent, setConsent] = useState(false);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const next = choice === "cancel" || !choice ? null : {
    kind: choice === "kind" ? kind : original,
    start: choice === "dates" ? start : item.startOn,
    end: choice === "dates" ? end : item.endOn
  };
  const changed = choice === "cancel" || (!!next && (next.kind !== original || next.start !== item.startOn || next.end !== item.endOn));
  const localDays = next ? annualChangeDays(next.kind, next.start, next.end, holidays, { kind: original, startOn: item.startOn, endOn: item.endOn, days: before }) : 0;
  const invalid = choice === "dates" && end < start ? "끝나는 날은 시작일보다 빠를 수 없습니다"
    : next && localDays == null ? "쉬는 날만 골랐습니다. 근무일을 골라 주세요" : "";
  const afterDays = choice === "cancel" ? 0 : preview?.days ?? localDays ?? before;
  const negativeDays = choice === "cancel" ? 0 : preview?.negativeDays ?? 0;
  const year = today.slice(0, 4);
  const afterRemaining = choice === "cancel" ? remaining + before
    : preview?.balances?.find((b) => b.year === year)?.remaining ?? remaining - (afterDays - before);

  // 바꾼 내용의 일수 · 남은 연차 · 마이너스를 서버 장부로 미리 본다 (저장 안 함)
  const key = next && changed && !invalid ? `${next.kind}|${next.start}|${next.end}` : "";
  useEffect(() => {
    setPreview(null);
    setConsent(false);
    if (!key || !next) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      void leaveResponse<Preview>("/api/leave/annual/change-request", {
        method: "POST", headers: { "Content-Type": "application/json" }, signal: controller.signal,
        body: JSON.stringify({ preview: true, id: item.id, kind: item.kind, requestKind: "change", newStartOn: next.start, newEndOn: next.end, newHalf: HALF_OF[next.kind] })
      }).then((result) => { if (!controller.signal.aborted) setPreview(result); })
        .catch((err) => { if (!controller.signal.aborted) setPreview({ error: err instanceof Error ? err.message : "남은 연차를 확인하지 못했습니다." }); });
    }, 200);
    return () => { clearTimeout(timer); controller.abort(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- key 가 바뀐 내용 전체를 담는다
  }, [key, item.id, item.kind]);

  const waiting = !!key && !preview;
  const blocked = blockedReason({ choice, changed, reason, negativeDays, consent, invalid: invalid || preview?.error });
  const disabled = busy || waiting || !!blocked;

  // 날짜 칩: 원래 기간과 새 기간의 근무일 (추가 · 빠짐 표시)
  const chips = useMemo(() => {
    if (choice !== "dates" || invalid) return [];
    const from = start < item.startOn ? start : item.startOn;
    const to = end > item.endOn ? end : item.endOn;
    const list: { date: string; label: string; tone: "" | "add" | "drop" }[] = [];
    for (let d = from, n = 0; d <= to && n < 400 && list.length < 12; d = addDays(d, 1), n++) {
      if (isLeaveOffDay(d, holidays)) continue;
      const inNew = d >= start && d <= end;
      const inOld = d >= item.startOn && d <= item.endOn;
      const part = d === start && inNew && original !== "annual" ? ANNUAL_KIND_LABEL[original] : d === item.startOn && !inNew && original !== "annual" ? ANNUAL_KIND_LABEL[original] : "종일";
      list.push({ date: d, label: part + (inNew && !inOld ? " · 추가" : !inNew && inOld ? " · 빠짐" : ""), tone: inNew && !inOld ? "add" : !inNew && inOld ? "drop" : "" });
    }
    return list;
  }, [choice, invalid, start, end, item.startOn, item.endOn, holidays, original]);

  function pick(value: OngoingChoice) {
    setChoice(value);
    setError(null);
  }

  async function send() {
    if (disabled) return;
    setBusy(true);
    setError(null);
    try {
      const response = await fetch("/api/leave/annual/change-request", {
        method: "POST", headers: { "Content-Type": "application/json" }, credentials: "same-origin",
        body: JSON.stringify({
          id: item.id, kind: item.kind, reason: reason.trim(), requestKind: choice === "cancel" ? "cancel" : "change",
          ...(next ? { newStartOn: next.start, newEndOn: next.end, newHalf: HALF_OF[next.kind] } : {}),
          ...(negativeDays > 0 ? { negativeConsent: consent, expectedNegativeDays: negativeDays } : {})
        })
      });
      const result = await response.json().catch(() => ({})) as { error?: string; code?: string; negativeDays?: number };
      if (!response.ok) {
        if (result.code === "negative_consent_required" && typeof result.negativeDays === "number") {
          setPreview((p) => ({ ...p, negativeDays: result.negativeDays }));
          setConsent(false);
        }
        throw new Error(result.error ?? "수정 요청을 보내지 못했습니다.");
      }
      await onSent();
    } catch (err) {
      setError(err instanceof Error ? err.message : "수정 요청을 보내지 못했습니다.");
      setBusy(false);
    }
  }

  const label = original === "annual" ? "연차" : leaveLabel(original);
  const ongoingToday = item.startOn <= today && today <= item.endOn;
  const period = item.startOn === item.endOn ? monthDay(item.startOn) : `${monthDay(item.startOn)}~${monthDay(item.endOn)}`;
  const result = <div className="ocr-result" aria-live="polite">
    <div className="ocr-line">일수<b><span>{num(before)}</span><i>→</i>{num(afterDays)} ({signed(afterDays - before)})</b></div>
    <div className="ocr-line">남은 연차<b><span>{days(remaining)}</span><i>→</i>{waiting ? "계산 중" : days(afterRemaining)}</b></div>
  </div>;
  const option = (value: OngoingChoice, title: React.ReactNode, sub: string, body: React.ReactNode) =>
    <div className={"ocr-option" + (choice === value ? " on" : "")}>
      <button type="button" className="ocr-row" role="radio" aria-checked={choice === value} disabled={busy} onClick={() => pick(value)}>
        <span className="ocr-icon">{ICONS[value]}</span>
        <span className="ocr-desc"><b>{title}</b><small>{sub}</small></span>
        <span className="ocr-radio" aria-hidden="true" />
      </button>
      {choice === value ? <div className="ocr-detail">{body}</div> : null}
    </div>;

  return <LedgerDialog title="연차 수정 요청" onClose={onClose} closeDisabled={busy} compact>
    <form className="ocr" onSubmit={(event) => { event.preventDefault(); void send(); }}>
      <div className="ocr-summary">
        <div className="ocr-line"><span className="ocr-tag"><strong>{label}</strong><span className="ocr-state">진행 중</span></span><strong>{days(before)}</strong></div>
        <p>{item.startOn === item.endOn ? fullDate(item.startOn) : `${fullDate(item.startOn)} ~ ${fullDate(item.endOn)}`}{ongoingToday ? <em>오늘</em> : null}</p>
      </div>
      <p className="ocr-notice"><Info /><span><b>대표이사</b> 승인 뒤 반영됩니다</span></p>
      <h3>어떻게 바꿀까요?</h3>
      <div role="radiogroup" aria-label="어떻게 바꿀까요?">
        {option("cancel", <>취소<span>(이 연차를 없앱니다)</span></>, `연차 ${days(before)}이 돌아옵니다`, <>
          <p>{label} {period} {days(before)}을 취소합니다</p>
          {result}
        </>)}
        {option("kind", "종류 바꾸기", "반차 ↔ 연차, 오전 ↔ 오후", <>
          <div className="ocr-types" role="radiogroup" aria-label="바꿀 종류">
            {ANNUAL_KINDS.map((value) => {
              const n = annualChangeDays(value, item.startOn, item.endOn, holidays, { kind: original, startOn: item.startOn, endOn: item.endOn, days: before });
              return <button type="button" key={value} role="radio" aria-checked={kind === value} disabled={busy || n == null}
                className={kind === value && value !== original ? "chosen" : ""} onClick={() => setKind(value)}>
                {ANNUAL_KIND_LABEL[value]}{value === original ? <b className="ocr-current">현재</b> : null}<small>{n == null ? "—" : days(value === original ? before : n)}</small>
              </button>;
            })}
          </div>
          {changed ? result : null}
        </>)}
        {option("dates", "날짜 · 기간 바꾸기", "시작일 · 끝나는 날", <>
          <div className="ocr-dates">
            <label>시작일<span className="ocr-date"><input type="date" value={start} max={end} disabled={busy} onChange={(e) => e.target.value && setStart(e.target.value)} aria-label="시작일" /><em>{inputDate(start)}</em></span></label>
            <label>끝나는 날<span className="ocr-date"><input type="date" value={end} min={start} max={addDays(start, 399)} disabled={busy} onChange={(e) => e.target.value && setEnd(e.target.value)} aria-label="끝나는 날" /><em>{inputDate(end)}</em></span></label>
          </div>
          {invalid ? <p className="ocr-error" role="alert">{invalid}</p> : <>
            <div className="ocr-chips">{chips.map((c) => <b key={c.date} className={c.tone}>{c.date === today ? <span className="red">오늘 </span> : null}{monthDay(c.date)} {c.label}</b>)}</div>
            <p className="ocr-note">이미 쓴 날도 대표 승인으로 변경 가능합니다.</p>
            {changed ? result : null}
          </>}
        </>)}
      </div>
      {negativeDays > 0 ? <div className="ocr-warn" role="alert">
        <b><Info />남은 연차가 부족해 추가 마이너스 {days(negativeDays)}이 생깁니다.</b><br />
        급여 공제에 동의해야 하며 대표이사 승인이 필요합니다.
        <label><input type="checkbox" checked={consent} disabled={busy} onChange={(e) => setConsent(e.target.checked)} />급여 공제에 동의합니다</label>
      </div> : null}
      {preview?.error ? <p className="ocr-error" role="alert">{preview.error}</p> : null}
      <div className="ocr-line ocr-reason"><label htmlFor={"why-" + item.id}>수정 요청 사유<b>필수</b></label><small>{reason.length} / 300자</small></div>
      <textarea id={"why-" + item.id} required maxLength={300} placeholder="수정 요청 사유를 적어 주세요" value={reason} disabled={busy} onChange={(e) => setReason(e.target.value)} />
      {error ? <p className="ocr-error" role="alert">{error}</p> : null}
      {blocked && !busy ? <p className={"ocr-hint" + (blocked === "급여 공제에 동의해 주세요" ? " red" : "")}><Info />{blocked}</p> : null}
      <footer className="ocr-footer">
        <button type="button" disabled={busy} onClick={onClose}>취소</button>
        <button type="submit" disabled={disabled}>{busy ? "보내는 중" : "수정 요청"}</button>
      </footer>
    </form>
  </LedgerDialog>;
}
