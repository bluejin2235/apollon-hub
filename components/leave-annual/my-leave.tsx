"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { dateShort, fmt, LIST_TYPES, type AnnualOverview, type MyLeave, type PublicLeave } from "@/lib/leave/annual";
import type { LeaveType } from "@/lib/leave/rules";
import { congratsReason } from "@/lib/leave/congrats";
import type { LegacyYear } from "@/lib/leave/legacy";
import { Icon, Mark, Title } from "./base";
import { displayDays, leaveLabel, leaveResponse, LotBalanceDetail, RulesButton, shortPeriod, TimelineDate, YearSelect } from "./ledger-ui";
import { useLegacyRecords } from "./legacy-views";
import { MyLeaveDetail } from "./my-leave-detail";
import type { MySick } from "./sick-views";
import type { MyWeekend } from "./weekend-views";

type OwnRequest = MySick & { status: string; congrats_kind: string | null; decision_note?: string | null; change_requested?: boolean };
export type TimelineItem = Omit<PublicLeave, "days"> & {
  id: string;
  days: number | null;
  reason?: string | null;
  note?: string | null;
  status?: string;
  leave?: MyLeave;
  sick?: MySick;
  weekend?: MyWeekend;
};

const FILTERS = [
  ["annual", "연차"], ["half", "반차"], ["birthday_half", "생일 반차"], ["congrats", "경조 연차"],
  ["sick", "병가"], ["refresh", "리프레시"], ["weekend", "휴일 근무"]
] as const;

export function groupOf(kind: string) {
  if (["half_am", "half_pm", "half"].includes(kind)) return "half";
  if (kind.startsWith("sick")) return "sick";
  if (kind.startsWith("refresh")) return "refresh";
  return kind;
}

function Balance({ data, year, current, legacy, items, weekend }: { data: AnnualOverview; year: number; current: number; legacy?: LegacyYear; items: TimelineItem[]; weekend: MyWeekend[] }) {
  const balance = data.balance;
  const live = year === current;
  const remaining = live ? balance.remaining : legacy?.remaining;
  const carry = live ? balance.carryGiven ?? balance.carry : legacy?.carryIn;
  const used = live ? balance.used : legacy?.dailyOnly ? null : legacy?.used;
  const refresh = live ? balance.refreshRemaining : undefined;
  const refreshWork = live ? weekend.filter((row) => row.status === "done" && row.work_on.startsWith(String(year))) : [];
  const refreshDates = [...new Set(live ? balance.refreshExpires ?? refreshWork.flatMap((row) => row.expires_on ? [row.expires_on] : []) : legacy?.refreshRows.flatMap((row) => row.validTo ? [row.validTo] : []) ?? [])].sort();
  const refreshGiven = live ? balance.refreshGiven ?? refreshWork.reduce((sum, row) => sum + Number(row.refresh_days ?? 0), 0) : legacy?.refresh;
  const usedRefresh = live ? balance.refreshUsed : legacy?.daily.filter((row) => groupOf(row.kind) === "refresh").reduce((sum, row) => sum + row.days, 0);
  const sum = (type: string) => items.filter((item) => item.kind === type && (!item.status || item.status === "confirmed") && item.startOn <= data.asOf).reduce((total, item) => total + Number(item.days ?? 0), 0);
  return (
    <section className="card stack own-balance">
      <div className="row"><Mark name="calendar" /><h2>연차 현황 <span className="badge tint" aria-live="polite">{year}년</span></h2></div>
      <dl className="facts">
        <div><dt>전년 이월</dt><dd>{displayDays(carry)}{live ? <LotBalanceDetail used={balance.carryUsed} remaining={balance.carryRemain} expired={balance.carryExpired} expiry={carry ? "6/30" : undefined} /> : carry ? <><br /><small className="muted">{year}년 6월 30일까지</small></> : null}</dd></div>
        <div><dt>해당 연도 부여</dt><dd>{displayDays(live ? balance.grant : legacy?.grant)}{live ? <LotBalanceDetail used={balance.grantUsed} remaining={balance.grantRemain} /> : null}</dd></div>
      </dl>
      <div className="rule"><p className="muted">남은 연차</p><div className="big num">{remaining == null ? "—" : <>{remaining.toFixed(2)} <small>일</small></>}</div></div>
      <div className="rule"><dl className="facts">
        <div><dt>사용</dt><dd>{displayDays(used)}{live ? <><br /><small className="muted">지난 {fmt(balance.usedPast)} · 예정 {fmt(balance.usedPlanned)}</small></> : null}</dd></div>
      </dl></div>
      <details className="rule">
        <summary>리프레시{refresh != null ? " · 남은 " + fmt(refresh) : ""}{refreshDates.length === 1 ? " · " + refreshDates[0] + "까지" : ""}</summary>
        <dl className="facts">
          <div><dt>부여</dt><dd>{displayDays(refreshGiven)}</dd></div>
          <div><dt>사용</dt><dd>{displayDays(usedRefresh)}</dd></div>
          <div><dt>사용기한</dt><dd>{refreshDates.length ? refreshDates.join(" · ") : "—"}</dd></div>
        </dl>
      </details>
      <div className="rule"><dl className="facts">
        <div><dt>경조 연차</dt><dd>{fmt(sum("congrats"))} 사용</dd></div>
        <div><dt>생일 반차</dt><dd>{fmt(sum("birthday_half"))} 사용</dd></div>
      </dl></div>
      <div><RulesButton /></div>
    </section>
  );
}

async function loadYear<T>(url: string, field: "requests" | "mine", year: number, signal?: AbortSignal): Promise<T[]> {
  const rows: T[] = [];
  for (let page = 0; ; page++) {
    const params = new URLSearchParams({ year: String(year), page: String(page) });
    const result = await leaveResponse<Record<typeof field, T[]> & { hasMore: boolean }>(url + "?" + params, { signal });
    rows.push(...result[field]);
    if (!result.hasMore) return rows;
  }
}

const needsAction = (item: TimelineItem, today: string) => Boolean(
  (item.sick && !item.sick.sick_approved_at && (item.sick.cert_path || item.endOn < today)) ||
  (item.weekend && (item.weekend.status === "reported" || (item.weekend.status === "approved" && item.startOn <= today)))
);

export function MyLeaveView({ data, reload, initialKind, initialItem }: { data: AnnualOverview; reload: () => Promise<void>; initialKind: string; initialItem: string }) {
  const current = Number(data.asOf.slice(0, 4));
  const [selectedYear, setYear] = useState<number | null>(null);
  const [kind, setKind] = useState(initialKind);
  const [selected, setSelected] = useState(initialItem);
  const [source, setSource] = useState<{ year: number; linkedYear?: number; requests: OwnRequest[]; weekend: MyWeekend[]; failures: string[] }>();
  const year = selectedYear ?? source?.linkedYear ?? current;
  const { record } = useLegacyRecords();
  const loadNumber = useRef(0);
  const load = useCallback(async (signal?: AbortSignal) => {
    const number = ++loadNumber.current;
    const query = initialItem ? "?" + new URLSearchParams({ id: initialItem }) : "";
    const [requests, weekend, linkedRequest, linkedWeekend] = await Promise.allSettled([
      loadYear<OwnRequest>("/api/leave/requests", "requests", year, signal),
      loadYear<MyWeekend>("/api/leave/weekend", "mine", year, signal),
      query ? leaveResponse<{ requests: OwnRequest[] }>("/api/leave/requests" + query, { signal }) : undefined,
      query ? leaveResponse<{ mine: MyWeekend[] }>("/api/leave/weekend" + query, { signal }) : undefined
    ]);
    if (signal?.aborted || number !== loadNumber.current) return;
    const merge = <T extends { id: string },>(rows: T[], linked: T[]) => [...new Map([...rows, ...linked].map((row) => [row.id, row])).values()];
    const directRequests = linkedRequest.status === "fulfilled" ? linkedRequest.value?.requests ?? [] : [];
    const directWeekend = linkedWeekend.status === "fulfilled" ? linkedWeekend.value?.mine ?? [] : [];
    const linkedDate = directRequests[0]?.start_on ?? directWeekend[0]?.work_on;
    setSource((previous) => ({
      year, linkedYear: linkedDate ? Number(linkedDate.slice(0, 4)) : previous?.linkedYear,
      requests: merge(requests.status === "fulfilled" ? requests.value : [], directRequests),
      weekend: merge(weekend.status === "fulfilled" ? weekend.value : [], directWeekend),
      failures: [...(requests.status === "rejected" ? ["연차"] : []), ...(weekend.status === "rejected" ? ["휴일 근무"] : []),
        ...(linkedRequest.status === "rejected" || linkedWeekend.status === "rejected" ? ["메일로 연결된"] : [])]
    }));
  }, [initialItem, year]);
  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [load]);

  const items: TimelineItem[] = [];
  const mine = new Map(data.mine.map((item) => [item.id, item]));
  const pending = new Map(data.pending.map((item) => [item.id, item]));
  for (const row of source?.requests ?? []) {
    if (row.status === "cancelled" && row.id !== initialItem) {
      mine.delete(row.id);
      pending.delete(row.id);
      continue;
    }
    items.push({
      id: row.id, kind: row.leave_type, startOn: row.start_on, endOn: row.end_on, days: Number(row.days),
      status: row.status, reason: row.leave_type === "congrats" ? congratsReason(row.congrats_kind, row.reason) : row.reason,
      note: row.decision_note ?? pending.get(row.id)?.note,
      leave: row.status === "confirmed" && LIST_TYPES.includes(row.leave_type as LeaveType) ? {
        id: row.id, type: row.leave_type as LeaveType, startOn: row.start_on, endOn: row.end_on, days: Number(row.days),
        changeRequested: row.change_requested ?? mine.get(row.id)?.changeRequested ?? false
      } : undefined,
      sick: row.status === "confirmed" && row.leave_type.startsWith("sick") ? row : undefined
    });
    mine.delete(row.id);
    pending.delete(row.id);
  }
  for (const row of mine.values()) items.push({ ...row, kind: row.type, status: "confirmed", reason: row.requestReason, leave: row });
  for (const row of pending.values()) items.push({ ...row, kind: row.type, reason: row.requestReason });
  for (const row of source?.weekend ?? []) {
    if (row.status !== "cancelled" || row.id === initialItem) items.push({ id: row.id, kind: "weekend", startOn: row.work_on, endOn: row.work_on, days: row.refresh_days, status: row.status, weekend: row });
  }
  for (const row of data.refreshUses ?? []) items.push({ ...row, id: "리프레시-" + row.startOn });
  const active = items.find((item) => item.id === initialItem);
  const legacy = record?.years.find((entry) => entry.year === year);
  const keyOf = (item: PublicLeave) => [groupOf(item.kind), item.startOn, item.endOn, item.days].join("/");
  const keys = new Set(items.filter((item) => item.days != null).map((item) => keyOf({ ...item, days: Number(item.days) })));
  for (const [index, row] of (legacy?.daily ?? []).entries()) {
    if (year === current && ["annual", "half"].includes(groupOf(row.kind))) continue;
    if (!keys.has(keyOf(row))) items.push({ ...row, id: "기록-" + year + "-" + index, reason: row.title });
  }

  const overlapsYear = (item: TimelineItem) => item.startOn <= year + "-12-31" && item.endOn >= year + "-01-01";
  const annualItems = items.filter(overlapsYear);
  const visible = items.filter((item) =>
    (overlapsYear(item) || needsAction(item, data.asOf)) && item.status !== "cancelled" && (!kind || groupOf(item.kind) === kind)
  ).sort((a, b) => b.startOn.localeCompare(a.startOn));
  const upcoming = visible.filter((item) => item.startOn >= data.asOf);
  const past = visible.filter((item) => item.startOn < data.asOf);
  const detail = items.find((item) => item.id === selected);
  const refresh = async () => { await Promise.all([load(), reload()]); };
  const renderItem = (item: TimelineItem) => {
    const debit = item.startOn.startsWith(String(current))
      ? item.kind === "company_holiday"
        ? data.holidayDebits?.[item.startOn]
        : item.status === "confirmed" ? data.requestDebits?.[item.id] : undefined
      : undefined;
    const debitSources = debit ? [
      { label: "리프레시", days: debit.refresh },
      { label: "이월", days: debit.carry },
      { label: "올해", days: debit.grant }
    ].filter(({ days }) => days > 0) : [];
    const debitLabel = debitSources.length > 1
      ? debitSources.map(({ label, days }) => `${label} ${Number(days.toFixed(2))}`).join(" + ")
      : debit && (debit.carry > 0 ? "이월에서 차감" : "올해분에서 차감");
    const status = item.weekend ? (
      item.weekend.status === "approved" && item.startOn <= data.asOf ? ["근무 보고 대기", "tint"] :
      item.weekend.status === "reported" ? ["대표 확인 대기", "tint"] :
      item.weekend.status === "done" ? ["완료", "good"] :
      item.weekend.status === "rejected" ? ["반려", "warn"] :
      item.weekend.status === "approved" ? ["승인됨", "good"] : ["승인 대기", "tint"]
    ) : item.sick && !item.sick.sick_approved_at ? (
      item.sick.cert_path ? ["대표 확인 대기", "tint"] :
      item.endOn < data.asOf ? ["증명서 제출 대기", "warn"] : ["등록됨", "good"]
    ) : item.status === "rejected" ? ["반려", "warn"] :
      item.status === "requested" ? ["승인 대기", "tint"] :
      item.startOn >= data.asOf ? ["확정됨", "good"] : ["완료", "good"];
    return (
      <li className="history-entry" key={item.id}>
        <TimelineDate date={item.startOn} />
        <article className="history-event">
          <div className="stack">
            <div className="row ledger-controls">
              <h2><button type="button" className="text-link ledger-link-button" aria-haspopup="dialog" onClick={() => setSelected(item.id)}>{item.sick ? "병가" : leaveLabel(item.kind)}</button></h2>
              <span className={"badge " + status[1]}>{status[0]}</span>
              {debitLabel ? <span className="badge tint">{debitLabel}</span> : null}
            </div>
            <div><p>{shortPeriod(item.startOn, item.endOn)}</p>{item.days != null ? <strong>{fmt(item.days)}</strong> : null}</div>
          </div>
        </article>
      </li>
    );
  };
  return (
    <>
      <Title h="내 연차" p={[data.me.name, [data.me.dept, data.me.position].filter(Boolean).join(" ")].filter(Boolean).join(" · ")} right={<Link className="btn" href="/leave/annual/new"><Icon name="plus" />연차 신청</Link>} />
      <div className="grid overview-layout ledger-personal">
        <Balance data={data} year={year} current={current} legacy={legacy} items={annualItems} weekend={source?.weekend ?? []} />
        <section className="stack overview-team ledger-timeline">
          <div className="between ledger-controls">
            <h2>연차 타임라인</h2>
            <div className="row ledger-controls">
              <YearSelect year={year} current={current} onChange={(value) => { setYear(value); setSelected(""); }} />
              <select className="field ledger-select" aria-label="연차 종류 거르기" value={kind} onChange={(event) => setKind(event.target.value)}>
                <option value="">모든 종류</option>
                {FILTERS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </select>
            </div>
          </div>
          {!source || source.year !== year || (year !== current && record === undefined) ? <p role="status">연차 기록을 불러오는 중입니다.</p> : null}
          {source?.failures.length ? <p role="status">{source.failures.join("·")} 기록을 불러오지 못했습니다. <button className="text-link" type="button" onClick={() => void load()}>다시 불러오기</button></p> : null}
          {year !== current && record === null ? <p role="status">지난 연도 자료를 불러오지 못했습니다.</p> : null}
          {selected === initialItem && initialItem && source && !active ? <p role="status">해당 연차 기록을 찾지 못했습니다.</p> : null}
          <ul className="history-list stack">
            {upcoming.map(renderItem)}
            {year === current ? <li className="rule ledger-today"><span className="badge today-badge">오늘 · {dateShort(data.asOf)}</span></li> : null}
            {past.map(renderItem)}
          </ul>
          {!visible.length && source && (year === current || record) ? <p className="muted">선택한 조건의 연차 기록이 없습니다.</p> : null}
        </section>
      </div>
      {detail ? <MyLeaveDetail key={detail.id} item={detail} today={data.asOf} ceo={data.me.position === "대표"} openReport={initialItem === detail.id} onRefresh={refresh} onClose={() => setSelected("")} /> : null}
    </>
  );
}
