"use client";

import { DepartureBadge } from "./departure-badge";

import { Fragment, useEffect, useState, type ReactNode } from "react";
import { type StaffBalance } from "@/lib/leave/annual";
import { YearSelect, leaveResponse } from "./ledger-ui";

import type { WeekendValues } from "@/lib/leave/weekend-ledger";
import { WeekendEditor } from "./weekend-editor";
import { useAnnual } from "./base";
import { openFetchedUrl } from "./open-url";

export type WeekendLedgerRow = WeekendValues & {
  id: string;
  version?: string;
  userId: string | null;
  name: string;
  departed?: boolean;
  project: string | null;
  pending?: boolean;
};

export type SickLedgerRow = {
  id: string;
  name: string;
  departed?: boolean;
  leave_type: string;
  start_on: string;
  end_on: string;
  days: number;
  annual_days: number | null;
  sick_days: number | null;
  reason: string | null;
  hasCert: boolean;
  sick_approved_at: string | null;
};

const weekendLabels = ["이름", "프로젝트명", "휴일 근무일", "보고 시간", "인정 시간", "리프레시(일)", "근무 장소", "사용 기간"];
const sickLabels = ["이름", "종류", "기간", "일수", "진단서", "대표 확인 상태", "연차 배분", "병가 일수", "사유"];
const hours = (value: number | null) => value == null ? "—" : value + "시간";
const days = (value: number | null) => value == null ? "—" : Number(value).toFixed(2) + "일";
const period = (from: string, to: string) => from === to ? from : (
  <><span className="company-ledger-date">{from} ~</span>{" "}<span className="company-ledger-date">{to}</span></>
);

function LedgerTable({ labels, rows, variant, edit }: {
  edit?: (index: number) => ReactNode;
  labels: string[];
  rows: { id: string; cells: ReactNode[]; note?: string | null }[];
  variant: "weekend" | "sick";
}) {
  return (
    <table className={"company-ledger-table company-ledger-" + variant} aria-label={variant === "weekend" ? "휴일근무 기록" : "병가 기록"}>
      <thead><tr>{edit && <th className="weekend-action" scope="col" aria-label="수정" />}{labels.map((label) => <th key={label} scope="col">{label}</th>)}</tr></thead>
      {rows.map(({ id, cells, note }, index) => (
        <tbody key={id}>
          <tr>
            {edit && <td className="weekend-action">{edit(index)}</td>}
            {cells.map((cell, i) => (
              <Fragment key={labels[i]}>
                {i === 0 ? <th scope="row">{cell}</th> : (
                  <td><span className="company-ledger-mobile-label" aria-hidden="true">{labels[i]}</span>{cell}</td>
                )}
              </Fragment>
            ))}
          </tr>
          {variant === "weekend" ? (
            <tr className="company-ledger-note"><td colSpan={labels.length + Number(!!edit)}><strong>근무 내용</strong> {note || "—"}</td></tr>
          ) : null}
        </tbody>
      ))}
    </table>
  );
}

export function WeekendLedgerTable({ rows, onEdit }: { rows: WeekendLedgerRow[]; onEdit?: (row: WeekendLedgerRow) => void }) {
  return <LedgerTable variant="weekend" edit={onEdit && ((index) => (
    <button type="button" disabled={rows[index].pending} aria-label={rows[index].name + " 휴일근무 수정"} onClick={() => onEdit(rows[index])}>수정</button>
  ))} labels={weekendLabels} rows={rows.map((row) => ({
    id: row.id,
    cells: [<span key="name">{row.name}{row.departed && <DepartureBadge />}</span>, row.project || "—", row.date ?? "—", row.reported == null ? null : hours(row.reported),
      row.pending ? "승인 대기" : row.recognized == null ? null : hours(row.recognized), row.refresh == null ? "—" : row.refresh.toFixed(2),
      row.place || "—", row.starts && row.ends ? period(row.starts, row.ends) : row.starts ?? row.ends ?? "—"],
    note: row.note
  }))} />;
}

export function SickLedgerTable({ rows, today, onCertificate }: {
  rows: SickLedgerRow[];
  today: string;
  onCertificate: (id: string) => void;
}) {
  return <LedgerTable variant="sick" labels={sickLabels} rows={rows.map((row) => ({
    id: row.id,
    cells: [<span key="name">{row.name || "이름 미등록"}{row.departed && <DepartureBadge />}</span>, row.leave_type === "sick_work" ? "업무 관련" : "그 외",
      period(row.start_on, row.end_on), days(row.days),
      row.hasCert ? <button key="certificate" className="ledger-link-button" type="button" onClick={() => onCertificate(row.id)}>진단서 보기</button> : "미제출",
      <span key="status" className={"badge " + (row.sick_approved_at ? "good" : row.hasCert ? "tint" : row.end_on < today ? "warn" : "good")}>
        {row.sick_approved_at ? "최종 승인" : row.hasCert ? "대표 확인 대기" : row.end_on < today ? "진단서 대기" : "병가 사용"}
      </span>,
      row.sick_approved_at ? days(row.annual_days) : "—", row.sick_approved_at ? days(row.sick_days) : "—", row.reason || "—"]
  }))} />;
}

type WeekendPage = { canEdit: boolean; rows: WeekendLedgerRow[]; hasMore: boolean };
type ListResult<T> = { data: T; error?: never } | { data?: never; error: string };

function useLedgerList<T>(url: string) {
  const [request, setRequest] = useState<{ url: string; result: ListResult<T> } | null>(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    void leaveResponse<T>(url, { signal: controller.signal, cache: "no-store" }).then(
      (data) => { if (!controller.signal.aborted) setRequest({ url, result: { data } }); },
      (error: Error) => { if (!controller.signal.aborted) setRequest({ url, result: { error: error.message } }); }
    );
    return () => controller.abort();
  }, [url, attempt]);
  return {
    result: request?.url === url ? request.result : null,
    retry: () => { setRequest(null); setAttempt((prev) => prev + 1); }
  };
}

function LedgerMessage({ error, retry }: { error?: string; retry: () => void }) {
  return error ? <div role="alert" className="row ledger-controls">
    <p>{error}</p><button type="button" className="btn alt" onClick={retry}>다시 불러오기</button>
  </div> : <p role="status">기록을 불러오는 중입니다.</p>;
}

export function WeekendLedger({ current, staff }: { current: number; staff: Pick<StaffBalance, "userId" | "name" | "departed">[] }) {
  const { reload, retryTeam } = useAnnual();
  const [editing, setEditing] = useState<WeekendLedgerRow | null>(null);
  const [year, setYear] = useState(current);
  const [employee, setEmployee] = useState("");
  const [page, setPage] = useState(0);
  const params = new URLSearchParams({ year: String(year), page: String(page), employee });
  const { result, retry } = useLedgerList<WeekendPage>("/api/leave/weekend/ledger?" + params);
  const employees = [...new Map(staff.filter(row => !row.departed).map(({ userId, name }) => [userId, name])).entries()]
    .sort((a, b) => a[1].localeCompare(b[1], "ko"));
  // 퇴사자 기록은 이 대장 화면에 보이지 않는다 (12-20 블루진 「아예 안 보이게」). 자료는 그대로.
  const weekendRows = result?.data?.rows.filter((row) => !row.departed) ?? [];
  return (
    <section className="card stack company-ledger" aria-labelledby="company-weekend-title">
      <h2 id="company-weekend-title">휴일근무 대장</h2>
      <div className="row ledger-controls company-ledger-filters">
        <YearSelect year={year} current={current} onChange={(value) => { setYear(value); setPage(0); }} />
        <label className="row">직원
          <select className="field ledger-select" value={employee} onChange={(event) => { setEmployee(event.target.value); setPage(0); }}>
            <option value="">모든 직원</option>
            {employees.map(([id, name]) => <option value={id} key={id}>{name}</option>)}
          </select>
        </label>
      </div>
      {!result?.data ? <LedgerMessage error={result?.error} retry={retry} /> : weekendRows.length
        ? <WeekendLedgerTable rows={weekendRows} onEdit={result.data.canEdit ? setEditing : undefined} />
        : <p className="muted">{result.data.rows.length ? "이 쪽에는 보여 줄 휴일근무 기록이 없습니다." : "해당하는 휴일근무 기록이 없습니다."}</p>}
      {editing && <WeekendEditor row={editing} onClose={() => setEditing(null)} onSaved={() => {
        setEditing(null);
        retry();
        retryTeam();
        void reload(true);
      }} />}
      {page > 0 || result?.data?.hasMore ? <div className="row">
        <button type="button" className="btn alt" disabled={page === 0} onClick={() => setPage(page - 1)}>이전</button>
        <span>{page + 1}쪽</span>
        <button type="button" className="btn alt" disabled={!result?.data?.hasMore} onClick={() => setPage(page + 1)}>다음</button>
      </div> : null}
    </section>
  );
}

export function SickLedger({ today }: { today: string }) {
  const { result, retry } = useLedgerList<{ sick: SickLedgerRow[] }>("/api/leave/admin/sick");
  const [error, setError] = useState("");
  // 퇴사자 기록은 이 대장 화면에 보이지 않는다 (12-20 블루진). 자료는 그대로.
  const sickRows = result?.data?.sick.filter((row) => !row.departed) ?? [];
  async function openCertificate(id: string) {
    setError("");
    try {
      await openFetchedUrl(async () => (await leaveResponse<{ url: string }>("/api/leave/sick-cert?" + new URLSearchParams({ id }), { cache: "no-store" })).url);
    } catch {
      setError("진단서를 열지 못했습니다.");
    }
  }
  return (
    <section className="card stack company-ledger" aria-labelledby="company-sick-title">
      <h2 id="company-sick-title">병가 대장</h2>
      {error ? <p role="alert">{error}</p> : null}
      {!result?.data ? <LedgerMessage error={result?.error} retry={retry} /> : sickRows.length
        ? <SickLedgerTable rows={sickRows} today={today} onCertificate={(id) => void openCertificate(id)} />
        : <p className="muted">등록된 병가 기록이 없습니다.</p>}
    </section>
  );
}
