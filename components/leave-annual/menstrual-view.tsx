"use client";

import { useEffect, useId, useState, type FormEvent } from "react";
import Link from "next/link";
import { addDays } from "@/lib/leave/calc";
import { isMenstrualDate, MENSTRUAL_LIMIT, MENSTRUAL_PAST_DATE, MENSTRUAL_PORTIONS, type MenstrualPortion } from "@/lib/leave/menstrual";
import "./menstrual-view.css";

const WEEKDAYS = ["일", "월", "화", "수", "목", "금", "토"];
const PORTIONS = Object.entries(MENSTRUAL_PORTIONS) as [MenstrualPortion, string][];

export function MenstrualView({ today, annualRemaining, onBack }: { today: string; annualRemaining: number; onBack: () => void }) {
  const tomorrow = addDays(today, 1);
  const [date, setDate] = useState(today);
  const [otherDate, setOtherDate] = useState(false);
  const [portion, setPortion] = useState<MenstrualPortion>("full");
  const [usage, setUsage] = useState<{ month: string; remaining: number | null }>();
  const [attempt, setAttempt] = useState(0);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState<{ id: string; mail: "sent" | "off" | "failed" }>();
  const dateId = useId();
  const month = date.slice(0, 7);
  const remaining = usage?.month === month ? usage.remaining : undefined;
  const isCurrentMonth = month === today.slice(0, 7);

  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const response = await fetch("/api/leave/requests?" + new URLSearchParams({ menstrualDate: month + "-01" }), { signal: controller.signal });
        if (!response.ok) throw new Error();
        const data = await response.json() as { remaining: number };
        if (!controller.signal.aborted) setUsage({ month, remaining: data.remaining });
      } catch {
        if (!controller.signal.aborted) setUsage({ month, remaining: null });
      }
    }
    void load();
    return () => controller.abort();
  }, [month, attempt]);

  function pickDate(value: string) {
    if (!isMenstrualDate(value)) return;
    if (value < today) {
      setError(MENSTRUAL_PAST_DATE);
      return;
    }
    setDate(value);
    setError("");
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (date < today) {
      setError(MENSTRUAL_PAST_DATE);
      return;
    }
    if (saving || remaining !== 1) return;
    setSaving(true);
    setError("");
    try {
      const response = await fetch("/api/leave/requests", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ leaveType: "menstrual", startOn: date, portion })
      });
      const data = await response.json();
      if (!response.ok) {
        if (data.code === "menstrual_limit") setUsage({ month, remaining: 0 });
        else setError(data.error ?? "신청하지 못했습니다. 다시 시도해 주세요.");
        return;
      }
      setResult({ id: data.id, mail: data.mail });
    } catch {
      setError("신청 결과를 확인하지 못했습니다. 내 연차에서 먼저 확인해 주세요.");
    } finally {
      setSaving(false);
    }
  }

  if (result) {
    return (
      <section className="card stack">
        <div className="between"><h1>생리 휴가 신청 완료</h1><span className="badge tint">확정</span></div>
        <p>{date} · {MENSTRUAL_PORTIONS[portion]} · 연차 차감 없음</p>
        {result.mail === "sent" ? <p>대표에게 알림을 보냈습니다.</p> : null}
        {result.mail === "failed" ? <p>대표에게 알림을 보내지 못했습니다.</p> : null}
        <div><Link className="btn" href={"/leave/annual/history?" + new URLSearchParams({ id: result.id })}>내 신청 내역 보기</Link></div>
      </section>
    );
  }

  const weekday = new Date(date + "T00:00:00Z").getUTCDay();
  const week = WEEKDAYS.map((_, index) => addDays(date, index - weekday));
  return (
    <>
      <div className="menstrual-top"><button className="btn" type="button" onClick={onBack} disabled={saving}>+ 연차 신청 (남은 연차 {annualRemaining.toFixed(2)}일)</button></div>
      <div className="menstrual-layout">
        <form className="card stack" onSubmit={submit} aria-labelledby="menstrual-title">
          <div className="menstrual-title">
            <h1 id="menstrual-title">생리 휴가 신청</h1>
            <span className="badge tint" role="status">
              {typeof remaining === "number" ? `${isCurrentMonth ? "이번 달" : Number(month.slice(5)) + "월"} 남음 ${remaining}일` : remaining === null ? "잔여 확인 실패" : "잔여 확인 중"}
            </span>
          </div>
          <fieldset className="menstrual-field" disabled={saving}>
            <legend className="input-label">날짜</legend>
            <div className="menstrual-options">
              <button className="btn alt" type="button" aria-pressed={date === today} onClick={() => pickDate(today)}>오늘</button>
              <button className="btn alt" type="button" aria-pressed={date === tomorrow} onClick={() => pickDate(tomorrow)}>내일</button>
            </div>
            <button className="text-link menstrual-date-link" type="button" aria-expanded={otherDate} aria-controls={dateId} onClick={() => setOtherDate(!otherDate)}>다른 날짜 고르기</button>
            <div id={dateId} hidden={!otherDate}>
              <input className="field" type="date" aria-label="신청 날짜" min={today} value={date} onChange={(event) => pickDate(event.target.value)} />
            </div>
          </fieldset>
          <fieldset className="menstrual-field" disabled={saving}>
            <legend className="input-label">시간</legend>
            <div className="menstrual-options">
              {PORTIONS.map(([value, label]) => <button className="btn alt" type="button" key={value} aria-pressed={portion === value} onClick={() => setPortion(value)}>{label}</button>)}
            </div>
          </fieldset>
          <p className="menstrual-note muted small">한 달에 한 번, 종일 또는 반일로 쓸 수 있습니다. 무급이며 다음 달로 넘어가지 않습니다. 당일에도 신청할 수 있고 증빙은 받지 않습니다.</p>
          {remaining === null ? <button className="text-link menstrual-date-link" type="button" onClick={() => { setUsage(undefined); setAttempt(attempt + 1); }}>잔여 다시 확인</button> : null}
          {error || remaining === 0 ? <p role="alert">{error || MENSTRUAL_LIMIT}</p> : null}
          <div className="menstrual-submit">
            <button className="btn" type="submit" disabled={saving || remaining !== 1}>{saving ? "신청 중" : "신청하기"}</button>
            <p className="muted small">승인 없이 바로 확정되고 대표에게 알림이 갑니다.</p>
          </div>
        </form>
        <aside className="card stack menstrual-preview" aria-labelledby="menstrual-preview-title">
          <h2 id="menstrual-preview-title">다른 직원 달력에는 이렇게 보입니다</h2>
          <table aria-label={date + "이 포함된 주"}>
            <thead><tr>{WEEKDAYS.map((day) => <th key={day} scope="col">{day}</th>)}</tr></thead>
            <tbody><tr>{week.map((day) => (
              <td key={day} aria-current={day === today ? "date" : undefined}>
                {day === today ? <span className="menstrual-today"><strong>{Number(day.slice(8))}</strong>오늘</span> : Number(day.slice(8))}
                {day === date ? <span className="menstrual-off">휴무</span> : null}
              </td>
            ))}</tr></tbody>
          </table>
        </aside>
      </div>
    </>
  );
}
