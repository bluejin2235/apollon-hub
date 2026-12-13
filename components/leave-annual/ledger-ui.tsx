"use client";

import { useEffect, useId, useRef, type ReactNode } from "react";
import { KIND_TEXT, dateShort, fmt } from "@/lib/leave/annual";
import { POLICY35 } from "./weekend-views";

const LABELS: Record<string, string> = {
  ...KIND_TEXT, annual: "연차", half: "반차", sick: "병가", sick_work: "업무상 병가",
  sick_other: "업무 외 병가", congrats: "경조 휴가", refresh: "리프레시 사용",
  refresh_use: "리프레시 사용", weekend: "휴일 근무", company_holiday: "전사 휴일",
  menstrual: "생리 휴가", health_check: "건강검진", carried_debt: "전년 초과 사용분"
};
export const leaveLabel = (kind: string) => LABELS[kind] ?? "기타 휴가";
export const displayDays = (days: number | null | undefined) => days == null ? "—" : fmt(days);

export function LotBalanceDetail({ used, remaining, expired, expiry }: { used?: number; remaining?: number; expired?: number; expiry?: string }) {
  if (used == null || remaining == null) return null;
  return (
    <>
      <br /><small className="muted">사용 {used.toFixed(2)} · 남음 {remaining === 0 ? "0" : remaining.toFixed(2)}{expiry ? ` (${expiry} 만료)` : ""}</small>
      {expired ? <><br /><small className="muted">소멸 {fmt(expired)}</small></> : null}
    </>
  );
}

export function YearSelect({ year, current, onChange }: { year: number; current: number; onChange: (year: number) => void }) {
  return (
    <select className="field ledger-select" aria-label="연도" value={year} onChange={(event) => onChange(Number(event.target.value))}>
      {Array.from({ length: current - 2021 + 1 }, (_, i) => current - i).map((option) => <option key={option} value={option}>{option}년</option>)}
    </select>
  );
}

export function LedgerDialog({ title, children, onClose, drawer, compact }: { title: string; children: ReactNode; onClose: () => void; drawer?: boolean; compact?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  useEffect(() => {
    const dialog = ref.current;
    const opener = document.activeElement;
    dialog?.showModal();
    return () => {
      dialog?.close();
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus();
    };
  }, []);
  return (
    <dialog ref={ref} className={drawer ? "calendar-dialog ledger-drawer" : compact ? "calendar-dialog" : "calendar-dialog ledger-detail"} aria-labelledby={id} onCancel={(event) => { event.preventDefault(); onClose(); }}>
      <div className="between">
        <h2 id={id}>{title}</h2>
        <button type="button" className="btn alt" onClick={onClose}>닫기</button>
      </div>
      <div className="stack ledger-dialog-body">{children}</div>
    </dialog>
  );
}

const POLICIES = [
  ["연차", "근무일 하루를 쉬어요. 주말과 공휴일은 차감하지 않아요."],
  ["반차", "오전 또는 오후에 쓰고 연차에서 0.50일을 차감해요."],
  ["생일 반차", "생일에 쓰는 별도 반차예요. 연차에서 차감하지 않아요."],
  ["리프레시", "휴일 근무 확인으로 받은 리프레시는 사용기한 내에 쓸 수 있어요."],
  ["경조 휴가", "결혼·출산·사망 등 경조사에 쓰는 휴가예요."],
  ["병가", "병가가 끝나면 증명서를 올리고 대표 확인을 받아요."],
  ["휴일 근무", POLICY35],
  ["전년 이월", "전년 이월분은 6월 30일까지 쓸 수 있어요."]
];

export function RulesButton() {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  return (
    <>
      <button type="button" className="btn alt" aria-haspopup="dialog" onClick={() => ref.current?.showModal()}>휴가 규정</button>
      <dialog ref={ref} className="calendar-dialog" aria-labelledby={id}>
        <div className="between">
          <h2 id={id}>휴가 규정</h2>
          <form method="dialog"><button type="submit" className="btn alt">닫기</button></form>
        </div>
        <div className="stack ledger-dialog-body">
          {POLICIES.map(([title, description]) => <section key={title} className="details stack"><h3>{title}</h3><p>{description}</p></section>)}
        </div>
      </dialog>
    </>
  );
}

export async function leaveResponse<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, { credentials: "same-origin", ...init });
  const body = await response.json().catch(() => ({})) as T & { error?: string };
  if (!response.ok) throw new Error(body.error || "처리하지 못했습니다. 잠시 뒤 다시 시도해 주세요.");
  return body;
}

export function TimelineDate({ date }: { date: string }) {
  return <div className="history-date"><span className="small muted">{date.slice(0, 4)}년</span><strong>{dateShort(date)}</strong></div>;
}

export function shortPeriod(start: string, end: string) {
  return dateShort(start) + (start === end ? "" : " ~ " + dateShort(end));
}
