"use client";

import { useSubmitLock } from "@/hooks/use-submit-lock";
import { ApplicationFooter } from "./base";
import { useState, type FormEvent } from "react";
import { addDays } from "@/lib/leave/calc";
import { isOffDay } from "@/lib/leave/annual";
import { HEALTH_CHECK_LABEL, healthCheckType } from "@/lib/leave/rules";
import "./menstrual-view.css";

const WEEKDAYS = ["일", "월", "화", "수", "목", "금", "토"];
const HALVES = [["am", "오전"], ["pm", "오후"]] as const;

/** 건강검진 반차 신청 (블루진 12-28): 반일만 · 연차 차감 없음 · 바로 확정. 사유 · 검진 결과는 받지 않는다. */
export function HealthCheckView({ today, holidays, onBack, onSuccess }: { today: string; holidays: Set<string>; onBack: () => void; onSuccess: (id: string) => void }) {
  const [date, setDate] = useState("");
  const [half, setHalf] = useState<"am" | "pm">("am");
  const { pending: saving, run } = useSubmitLock();
  const [error, setError] = useState("");
  const valid = /^\d{4}-\d{2}-\d{2}$/.test(date);
  const off = valid && isOffDay(date, holidays);
  const past = valid && date < today;
  const ready = valid && !off && !past;

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (ready) void run(send);
  }

  async function send() {
    setError("");
    try {
      const response = await fetch("/api/leave/requests", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ leaveType: healthCheckType(half), startOn: date, endOn: date })
      });
      const data = await response.json();
      if (!response.ok) {
        setError(data.error ?? "신청하지 못했습니다. 다시 시도해 주세요.");
        return;
      }
      onSuccess(data.id);
    } catch {
      setError("신청 결과를 확인하지 못했습니다. 내 연차에서 먼저 확인해 주세요.");
    }
  }

  const shown = ready ? date : today;
  const weekday = new Date(shown + "T00:00:00Z").getUTCDay();
  const week = WEEKDAYS.map((_, index) => addDays(shown, index - weekday));
  return (
    <>
      <div className="menstrual-layout">
        <form id="health-check-application" className="card stack" onSubmit={submit} aria-labelledby="health-check-title">
          <div className="menstrual-title">
            <h1 id="health-check-title">{HEALTH_CHECK_LABEL} 신청</h1>
            <span className="badge tint">차감 없음 · 0.5일</span>
          </div>
          <fieldset className="menstrual-field" disabled={saving}>
            <legend className="input-label">날짜</legend>
            <input className="field" type="date" required min={today} value={date} aria-label="검진 날짜"
              onChange={(event) => { setDate(event.target.value); setError(""); }} />
          </fieldset>
          <fieldset className="menstrual-field" disabled={saving}>
            <legend className="input-label">시간</legend>
            <div className="menstrual-options">
              {HALVES.map(([value, label]) => <button className="btn alt" type="button" key={value} aria-pressed={half === value} onClick={() => setHalf(value)}>{label}</button>)}
            </div>
          </fieldset>
          <p className="menstrual-note muted small">오전 또는 오후 반일만 쓸 수 있습니다 (종일 · 여러 날은 안 됩니다). 연차에서 차감하지 않습니다. 사유와 검진 결과는 받지 않습니다.</p>
          {off ? <p role="alert">주말 · 공휴일 · 전사 휴일은 고를 수 없습니다. 근무일을 골라 주세요.</p> : null}
          {past ? <p role="alert">지난 날짜는 신청할 수 없습니다.</p> : null}
          {error ? <p role="alert">{error}</p> : null}
          <div className="menstrual-submit">
            <p className="muted small">대표 승인 없이 바로 확정됩니다.</p>
          </div>
        </form>
        <aside className="card stack menstrual-preview" aria-labelledby="health-check-preview-title">
          <h2 id="health-check-preview-title">다른 직원 달력에는 이렇게 보입니다</h2>
          <table aria-label={shown + "이 포함된 주"}>
            <thead><tr>{WEEKDAYS.map((day) => <th key={day} scope="col">{day}</th>)}</tr></thead>
            <tbody><tr>{week.map((day) => (
              <td key={day} aria-current={day === today ? "date" : undefined}>
                {day === today ? <span className="menstrual-today"><strong>{Number(day.slice(8))}</strong>오늘</span> : Number(day.slice(8))}
                {ready && day === date ? <span className="menstrual-off">{HEALTH_CHECK_LABEL} · {half === "am" ? "오전" : "오후"}</span> : null}
              </td>
            ))}</tr></tbody>
          </table>
        </aside>
      </div>
      <ApplicationFooter onBack={onBack} onReset={onBack} form="health-check-application" busy={saving} disabled={!ready} />
    </>
  );
}
