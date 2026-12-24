"use client";

import { DepartureBadge } from "./departure-badge";

import { useState } from "react";
import { fmt, type StaffBalance } from "@/lib/leave/annual";
import type { LegacyDaily, LegacyRefreshRow, LegacyResponse, PublicLegacyResponse } from "@/lib/leave/legacy";
import { LedgerDialog, LotBalanceDetail, YearSelect, displayDays, grantWithMinus, leaveLabel, leaveResponse, shortPeriod, TimelineDate } from "./ledger-ui";
import { useLegacyRecords } from "./legacy-views";

export function StaffDrawer({ person, current, year, onClose }: {
  person: Pick<StaffBalance, "userId" | "name" | "dept" | "departed">;
  current: number;
  year: number;
  onClose: () => void;
}) {
  const [selectedYear, setYear] = useState(year);
  const [error, setError] = useState("");
  async function openCertificate(id: string | undefined) {
    if (!id) return;
    setError("");
    try {
      const { url } = await leaveResponse<{ url: string }>("/api/leave/sick-cert?" + new URLSearchParams({ id }));
      window.open(url, "_blank", "noopener");
    } catch {
      setError("사후 진단서를 열지 못했습니다.");
    }
  }
  const { record, retry } = useLegacyRecords<LegacyResponse | PublicLegacyResponse>(person.userId);
  const summary = record?.years.find((entry) => entry.year === selectedYear);
  const daily: (PublicLegacyResponse["years"][number]["daily"][number] | LegacyDaily)[] = (record?.years.flatMap((entry) => entry.daily) ?? [])
    .filter((row) => row.startOn <= selectedYear + "-12-31" && row.endOn >= selectedYear + "-01-01")
    .sort((a, b) => b.startOn.localeCompare(a.startOn));
  const refresh: (PublicLegacyResponse["years"][number]["refreshRows"][number] | LegacyRefreshRow)[] = summary?.refreshRows ?? [];
  return (
    <LedgerDialog title="직원 상세" onClose={onClose} drawer>
      <div className="between ledger-controls">
        <div><h3>{person.name}{person.departed && <DepartureBadge />}</h3><p className="small muted">{person.dept || "팀 미등록"}</p></div>
        <YearSelect year={selectedYear} current={current} onChange={setYear} />
      </div>
      {record === undefined ? <p role="status">기록을 불러오는 중입니다.</p> : record === null ? <div className="row ledger-controls"><p role="alert">기록을 불러오지 못했습니다.</p><button type="button" className="btn alt" onClick={retry}>다시 불러오기</button></div> : <>
        <dl className="lg-summary">
          {([
            ["이월", summary?.carryIn], ["부여", summary?.grant], ["리프레시", summary?.refresh],
            ["사용 합계", summary && "dailyOnly" in summary && summary.dailyOnly ? null : summary?.used],
            ["남은 연차", summary?.remaining]
          ] as const).map(([label, value]) => (
            <div className="card" key={label}>
              <dt className="small muted">{label}</dt>
              <dd>
                <strong className={label === "남은 연차" && typeof value === "number" && value < 0 ? "minus-text" : undefined}>{displayDays(value)}</strong>
                {label === "이월" ? <LotBalanceDetail used={summary?.carryUsed} remaining={summary?.carryRemain} expired={summary?.carryExpired} expiry={value ? "6/30" : undefined} /> : null}
                {label === "부여" ? <LotBalanceDetail used={grantWithMinus(summary?.grantUsed, summary?.grantRemain, summary?.remaining).used} remaining={grantWithMinus(summary?.grantUsed, summary?.grantRemain, summary?.remaining).remain} /> : null}
              </dd>
            </div>
          ))}
        </dl>
        <section className="stack">
          <h3>연차 타임라인</h3>
          {error ? <p role="alert">{error}</p> : null}
          {daily.length ? <ul className="history-list stack">{daily.map((item, index) => (
            <li className="history-entry" key={index}>
              <TimelineDate date={item.startOn} />
              <article className="history-event stack">
                <h3>{item.kind === "off" ? "보건 휴가" : leaveLabel(item.kind)}</h3>
                <div><p>{shortPeriod(item.startOn, item.endOn)}</p>{item.days != null ? <strong>{fmt(item.days)}</strong> : null}</div>
                {"title" in item && item.title ? <p>{item.title}</p> : null}
                {"certificateRequestId" in item && item.certificateRequestId ? <button type="button" className="text-link ledger-nowrap" onClick={() => void openCertificate(item.certificateRequestId)}>사후 진단서 보기</button> : null}
                {"note" in item && item.note ? <p className="small muted">{item.note}</p> : null}
              </article>
            </li>
          ))}</ul> : <p className="muted">연차 기록이 없습니다.</p>}
        </section>
        <section className="card stack">
          <h3>월별 사용</h3>
          {summary?.monthly && !("dailyOnly" in summary && summary.dailyOnly) ? <dl className="lg-months">{summary.monthly.map((days, i) => <div key={i}><dt>{i + 1}월</dt><dd>{fmt(days)}</dd></div>)}</dl> : <p className="muted">월별 집계 자료가 없습니다.</p>}
        </section>
        <section className="card stack">
          <h3>리프레시 기록</h3>
          {refresh.length ? <ul className="history-list stack">{refresh.map((item, index) => (
            <li className="details stack" key={index}>
              <dl className="facts">
                <div><dt>근무일</dt><dd>{item.workOn ?? "—"}</dd></div>
                {"hours" in item && item.hours != null ? <div><dt>근무 시간</dt><dd>{item.recognizedHours == null
                  ? `${item.hours}시간`
                  : item.hours === item.recognizedHours ? `인정 ${item.recognizedHours}시간`
                  : `보고 ${item.hours}시간 → 인정 ${item.recognizedHours}시간`}</dd></div> : null}
                <div><dt>일수</dt><dd>{displayDays(item.days)}</dd></div>
                <div><dt>사용기한</dt><dd>{item.validTo ?? "—"}</dd></div>
              </dl>
              {"project" in item ? <p>{[item.project, item.workNote, item.place, item.memo].filter(Boolean).join(" · ")}</p> : null}
            </li>
          ))}</ul> : <p className="muted">리프레시 기록이 없습니다.</p>}
        </section>
      </>}
    </LedgerDialog>
  );
}
