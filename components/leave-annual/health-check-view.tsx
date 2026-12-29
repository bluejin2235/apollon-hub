"use client";

import { useSubmitLock } from "@/hooks/use-submit-lock";
import { ApplicationFooter } from "./base";
import { fetchReadJson } from "@/components/leave-annual/fetch-timeout";
import { useEffect, useState, type FormEvent } from "react";
import { addDays } from "@/lib/leave/calc";
import { isOffDay } from "@/lib/leave/annual";
import { HEALTH_CHECK_LABEL, healthCheckType } from "@/lib/leave/rules";
import "./menstrual-view.css";

const WEEKDAYS = ["일", "월", "화", "수", "목", "금", "토"];
const HALVES = [["am", "오전"], ["pm", "오후"]] as const;
/** 3글자 이름은 성을 뗀 이름만 (이택진 → 택진) */
const shortName = (name?: string) => { const n = (name ?? "").trim(); return n.length === 3 ? n.slice(1) : n; };
const md = (date: string) => `${Number(date.slice(5, 7))}월 ${Number(date.slice(8, 10))}일`;

/** 건강검진 반차 신청 (블루진 12-28): 반일만 · 연차 차감 없음 · 바로 확정 · 1년에 한 번. 사유 · 검진 결과는 받지 않는다. */
export function HealthCheckView({ today, holidays, name, onBack, onSuccess }: { today: string; name?: string; holidays: Set<string>; onBack: () => void; onSuccess: (id: string) => void }) {
  const [date, setDate] = useState("");
  const [half, setHalf] = useState<"am" | "pm">("am");
  // undefined = 확인 중, null = 확인 실패, 그 밖 = 해 → 이미 신청한 날짜
  const [used, setUsed] = useState<Record<string, string> | null>();
  const [attempt, setAttempt] = useState(0);
  const { pending: saving, run } = useSubmitLock();
  const [error, setError] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const data = await fetchReadJson<{ used: Record<string, string> }>("/api/leave/requests?healthCheckUsage", { signal: controller.signal });
        if (!controller.signal.aborted) setUsed(data.used ?? {});
      } catch {
        if (!controller.signal.aborted) setUsed(null);
      }
    }
    void load();
    return () => controller.abort();
  }, [attempt]);

  const thisYear = today.slice(0, 4);
  const usedThisYear = used?.[thisYear];
  // 올해 것을 이미 썼으면 내년 1월 1일부터만 고를 수 있다
  const min = usedThisYear ? `${Number(thisYear) + 1}-01-01` : today;
  const valid = /^\d{4}-\d{2}-\d{2}$/.test(date);
  const off = valid && isOffDay(date, holidays);
  const past = valid && date < today;
  const usedOn = valid ? used?.[date.slice(0, 4)] : undefined;
  const ready = !!used && valid && !off && !past && !usedOn;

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
        if (data.code === "health_check_limit" && typeof data.usedOn === "string") setUsed({ ...used, [data.usedOn.slice(0, 4)]: data.usedOn });
        else setError(data.error ?? "신청하지 못했습니다. 다시 시도해 주세요.");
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
            <span className="badge tint" role="status">
              {used === undefined ? "사용 내역 확인 중" : used === null ? "사용 내역 확인 실패" : usedThisYear ? `${thisYear}년 사용함` : `${thisYear}년 남음 1번`}
            </span>
          </div>
          {usedThisYear ? <p className="notice warn" role="alert">올해({thisYear}년) 건강검진 반차는 이미 신청했습니다 ({md(usedThisYear)}). 1년에 한 번만 쓸 수 있어, {Number(thisYear) + 1}년 날짜만 고를 수 있습니다.</p> : null}
          <fieldset className="menstrual-field" disabled={saving || !used}>
            <legend className="input-label">날짜</legend>
            <input className="field" type="date" required min={min} value={date} aria-label="검진 날짜"
              onChange={(event) => { setDate(event.target.value); setError(""); }} />
          </fieldset>
          <fieldset className="menstrual-field" disabled={saving || !used}>
            <legend className="input-label">시간</legend>
            <div className="menstrual-options">
              {HALVES.map(([value, label]) => <button className="btn alt" type="button" key={value} aria-pressed={half === value} onClick={() => setHalf(value)}>{label}</button>)}
            </div>
          </fieldset>
          <p className="menstrual-note muted small">1년에 한 번, 오전 또는 오후 반일만 쓸 수 있습니다 (종일 · 여러 날은 안 됩니다). 연차에서 차감하지 않습니다. 사유와 검진 결과는 받지 않습니다.</p>
          {used === null ? <button className="text-link menstrual-date-link" type="button" onClick={() => { setUsed(undefined); setAttempt(attempt + 1); }}>사용 내역 다시 확인</button> : null}
          {usedOn && usedOn !== usedThisYear ? <p role="alert">{date.slice(0, 4)}년 건강검진 반차는 이미 신청했습니다 ({md(usedOn)}). 1년에 한 번만 쓸 수 있습니다.</p> : null}
          {usedOn && usedOn === usedThisYear ? <p role="alert">{thisYear}년 날짜는 고를 수 없습니다. {Number(thisYear) + 1}년 날짜를 골라 주세요.</p> : null}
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
                {ready && day === date ? <span className="menstrual-off">{shortName(name)} {half === "am" ? "오전" : "오후"} 건강검진</span> : null}
              </td>
            ))}</tr></tbody>
          </table>
        </aside>
      </div>
      <ApplicationFooter onBack={onBack} onReset={onBack} form="health-check-application" busy={saving} disabled={!ready} />
    </>
  );
}
