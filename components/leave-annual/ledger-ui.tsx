"use client";

import { fetchWithTimeout } from "@/components/leave-annual/fetch-timeout";
import { useEffect, useId, useRef, type ReactNode } from "react";
import { KIND_TEXT, dateShort, fmt } from "@/lib/leave/annual";
import Link from "next/link";

const LABELS: Record<string, string> = {
  ...KIND_TEXT, annual: "연차", half: "반차", sick: "병가", sick_work: "업무상 병가",
  sick_other: "업무 외 병가", congrats: "경조 연차", refresh: "리프레시 사용",
  refresh_use: "리프레시 사용", weekend: "휴일 근무", company_holiday: "전사 휴일",
  menstrual: "생리 휴가", health_check: "건강검진", carried_debt: "전년 초과 사용분"
};
export const leaveLabel = (kind: string) => LABELS[kind] ?? "기타 연차";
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

export function LedgerDialog({ title, children, onClose, drawer, compact, wide, closeDisabled = false }: { title: string; children: ReactNode; onClose: () => void; drawer?: boolean; compact?: boolean; wide?: boolean; closeDisabled?: boolean }) {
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
    <dialog ref={ref} className={drawer ? "calendar-dialog ledger-drawer" : compact ? "calendar-dialog" : "calendar-dialog ledger-detail" + (wide ? " ledger-detail-wide" : "")} aria-labelledby={id} onCancel={(event) => { event.preventDefault(); if (!closeDisabled) onClose(); }}>
      <div className="between">
        <h2 id={id}>{title}</h2>
        <button type="button" className="btn alt" onClick={onClose} disabled={closeDisabled}>닫기</button>
      </div>
      <div className="stack ledger-dialog-body">{children}</div>
    </dialog>
  );
}

export function RulesLink() {
  return <Link className="btn alt" href="/leave/annual/rules">연차 규정</Link>;
}

export async function leaveResponse<T>(url: string, init?: RequestInit): Promise<T> {
  return fetchWithTimeout(url, { credentials: "same-origin", ...init }, async (response) => {
    const body = await response.json().catch(() => ({})) as T & { error?: string };
    if (!response.ok) throw new Error(body.error || "처리하지 못했습니다. 잠시 뒤 다시 시도해 주세요.");
    return body;
  });
}

export function TimelineDate({ date }: { date: string }) {
  return <div className="history-date"><span className="small muted">{date.slice(0, 4)}년</span><strong>{dateShort(date)}</strong></div>;
}

export function shortPeriod(start: string, end: string) {
  return dateShort(start) + (start === end ? "" : " ~ " + dateShort(end));
}
