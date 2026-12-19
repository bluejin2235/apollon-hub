"use client";

import { fetchReadJson } from "@/components/leave-annual/fetch-timeout";
import { useEffect, useState } from "react";
import { formatLegacyCheckNote, type LegacyDaily, type LegacyRefreshRow, type LegacyResponse, type PublicLegacyResponse, type LegacyYear } from "@/lib/leave/legacy";

export function useLegacyRecords<T extends LegacyResponse | PublicLegacyResponse = LegacyResponse>(userId = "", enabled = true) {
  const [result, setResult] = useState<{ userId: string; data: T | null }>();
  const [attempt, setAttempt] = useState(0);
  const [people, setPeople] = useState<LegacyResponse["people"]>();

  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    const query = userId ? `?userId=${encodeURIComponent(userId)}` : "";
    async function load() {
      try {
        const data = await fetchReadJson<T>(`/api/leave/annual/legacy${query}`, {
          credentials: "same-origin",
          signal: controller.signal
        });
        if (controller.signal.aborted) return;
        setPeople("people" in data ? data.people : undefined);
        setResult({ userId, data });
      } catch {
        if (!controller.signal.aborted) setResult({ userId, data: null });
      }
    }
    void load();
    return () => controller.abort();
  }, [userId, attempt, enabled]);

  return { record: result?.userId === userId ? result.data : undefined, people, retry: () => { setResult(undefined); setAttempt((value) => value + 1); } };
}

const numberFormat = new Intl.NumberFormat("ko-KR", { maximumFractionDigits: 10 });
const amount = (value: number | null, unit = "일") => value == null ? "-" : `${numberFormat.format(value)}${unit}`;

const refreshLabels = ["프로젝트", "휴일 근무 내용", "근무일", "시간", "리프레시 일수", "사용기한", "장소", "메모"];

function RefreshRecords({ rows }: { rows: LegacyRefreshRow[] }) {
  const records = rows.map((row) => [
    row.project || "-",
    row.workNote || "-",
    row.workOn || "-",
    row.recognizedHours == null ? amount(row.hours, "시간") : row.hours === row.recognizedHours
      ? `인정 ${amount(row.recognizedHours, "시간")}`
      : `보고 ${amount(row.hours, "시간")} → 인정 ${amount(row.recognizedHours, "시간")}`,
    amount(row.days),
    row.validFrom || row.validTo ? `${row.validFrom || "-"} ~ ${row.validTo || "-"}` : "-",
    row.place || "-",
    row.memo || "-"
  ]);

  return (
    <section className="lg-stack">
      <h2>리프레시 기록</h2>
      <div className="card lg-refresh-table">
        <table aria-label="리프레시 기록">
          <thead>
            <tr>{refreshLabels.map((label) => <th key={label} scope="col">{label}</th>)}</tr>
          </thead>
          <tbody>
            {records.map((values, index) => (
              <tr key={index}>{values.map((value, column) => <td key={refreshLabels[column]}>{value}</td>)}</tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="lg-refresh-cards">
        {records.map((values, index) => (
          <dl className="card lg-refresh-card" key={index}>
            {values.map((value, column) => (
              <div key={refreshLabels[column]}>
                <dt className="small muted">{refreshLabels[column]}</dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>
        ))}
      </div>
    </section>
  );
}

const dailyKinds: Record<string, string> = { annual: "연차", half_am: "오전 반차", half_pm: "오후 반차", half: "반차", birthday_half: "생일 반차", congrats: "경조", sick: "병가", sick_work: "업무상 병가", sick_other: "그 외 병가", menstrual: "보건 휴가", refresh_use: "리프레시 사용", health_check: "건강검진", company_holiday: "전사 휴일", carried_debt: "이월 차감", other: "기타" };

function DailyRecords({ rows, current }: { rows: LegacyDaily[]; current: boolean }) {
  const dailyLabels = current ? ["종류", "날짜", "일수", "사유"] : ["종류", "날짜", "일수", "제목(플로우 원문)", "확인 필요"];
  const records = rows.map((row) => [
    dailyKinds[row.kind] ?? "기타",
    row.startOn === row.endOn ? row.startOn : `${row.startOn} ~ ${row.endOn}`,
    row.kind === "company_holiday" ? amount(row.holidayDays) : amount(row.days),
    row.title || "-",
    ...(current ? [] : [formatLegacyCheckNote(row.note, row.needsCheck) ?? "-"])
  ]);

  return (
    <section className="lg-stack">
      <h2>날짜별 기록</h2>
      {current ? null : <p className="notice">플로우(옛 캘린더)에서 옮긴 날짜별 기록입니다. 일수는 주말·공휴일·전사 휴일을 뺀 값입니다.</p>}
      <div className="card lg-refresh-table">
        <table aria-label="날짜별 기록">
          <thead>
            <tr>{dailyLabels.map((label) => <th key={label} scope="col">{label}</th>)}</tr>
          </thead>
          <tbody>
            {records.map((values, index) => (
              <tr key={index}>{values.map((value, column) => <td className={column === 3 ? "private-reason" : undefined} key={dailyLabels[column]}>{value}</td>)}</tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="lg-refresh-cards">
        {records.map((values, index) => (
          <dl className="card lg-refresh-card" key={index}>
            {values.map((value, column) => (
              <div key={dailyLabels[column]}>
                <dt className="small muted">{dailyLabels[column]}</dt>
                <dd className={column === 3 ? "private-reason" : undefined}>{value}</dd>
              </div>
            ))}
          </dl>
        ))}
      </div>
    </section>
  );
}

function YearRecord({ year }: { year: LegacyYear }) {
  const summary: [string, number | null][] = [
    ["이월", year.carryIn],
    ["부여", year.grant],
    ["전사연휴", year.companyHoliday],
    ["리프레시", year.refresh],
    ["사용 합계", year.used],
    ["남은 연차", year.remaining]
  ];
  if (year.extra) summary.splice(2, 0, ["추가", year.extra]);

  return (
    <>
      {year.source === "legacy" && (
        <p className="notice">이전 연차대장(엑셀·플로우)에서 옮겨 온 지난 기록입니다. 지금 잔여 계산에는 들어가지 않습니다.</p>
      )}
      <dl className="lg-summary" aria-label="연차 요약">
        {summary.map(([label, value]) => (
          <div className="card" key={label}>
            <dt className="small muted">{label}</dt>
            <dd className={label === "남은 연차" && value != null && value < 0 ? "warning" : undefined}>
              <strong>{amount(value)}</strong>
            </dd>
          </div>
        ))}
      </dl>
      <section className="card lg-stack">
        <h2>월별 사용</h2>
        <dl className="lg-months">
          {Array.from({ length: 12 }, (_, index) => {
            const used = year.monthly[index] ?? 0;
            return (
              <div key={index}>
                <dt className="small muted">{index + 1}월</dt>
                <dd className={used === 0 ? "muted" : undefined}>{amount(used)}</dd>
              </div>
            );
          })}
        </dl>
      </section>
      {year.memo && <p className="notice lg-memo">{year.memo}</p>}
      {year.daily.length > 0 && <DailyRecords rows={year.daily} current={year.source === "current"} />}
      {year.refreshRows.length > 0 && <RefreshRecords rows={year.refreshRows} />}
    </>
  );
}

export function LegacyYearsView({ record }: { record: LegacyResponse | null | undefined }) {
  const [selectedYear, setSelectedYear] = useState<number>();
  if (record === undefined) return <p className="notice" role="status">연차 기록을 불러오는 중입니다.</p>;
  if (record === null) return <p className="notice warn" role="alert">연차 기록을 불러오지 못했습니다.</p>;

  const { years } = record;
  const year = years.find((entry) => entry.year === selectedYear) ?? years[0];
  if (!year) return <p className="notice">등록된 지난 연도 기록이 없습니다.</p>;

  return (
    <div className="lg-stack">
      <div className="row lg-years" role="group" aria-label="연도 선택">
        {years.map((entry) => (
          <button key={entry.year} type="button" className="btn alt" aria-pressed={entry === year} onClick={() => setSelectedYear(entry.year)}>
            {entry.year}{entry.source === "current" ? " (올해)" : ""}
          </button>
        ))}
      </div>
      <YearRecord year={year} />
    </div>
  );
}
