"use client";

import { annualPhase } from "@/lib/leave/in-progress-edit";
import { FOUNDATION_DAY_LABEL } from "@/lib/leave/holidays";
import { useCallback, useEffect, useRef, useState } from "react";
import { forecastBalance, dateShort, fmt, type AnnualOverview, type PublicLeave } from "@/lib/leave/annual";
import { AUTO_BIRTHDAY_REASON } from "@/lib/leave/birthday";
import { activeLeaveStatus, activeWeekendStatus, canRequestChange } from "@/lib/leave/edit";
import type { MenstrualPortion } from "@/lib/leave/menstrual";
import { congratsReason } from "@/lib/leave/congrats";
import type { LegacyResponse, LegacyYear } from "@/lib/leave/legacy";
import { LeaveApplyButton, Mark, Title } from "./base";
import { displayDays, leaveLabel, leaveResponse, shortPeriod, TimelineDate } from "./ledger-ui";
import { useLegacyRecords } from "./legacy-views";
import { MyLeaveDetail, type LeaveAction } from "./my-leave-detail";
import type { MySick } from "./sick-views";
import { sickProgress } from "@/lib/leave/sick-progress";
import { weekendApprovalStatus, type MyWeekend } from "./weekend-views";

type OwnWeekend = MyWeekend & { change_requested?: boolean; change_reject_note?: string | null };
type OwnRequest = MySick & { status: string; congrats_kind: string | null; menstrual_portion?: MenstrualPortion; decision_note?: string | null; change_requested?: boolean; change_reject_note?: string | null };
export type TimelineItem = Omit<PublicLeave, "days"> & {
  id: string;
  days: number | null;
  reason?: string | null;
  note?: string | null;
  changeRejectNote?: string | null;
  status?: string;
  editable?: boolean;
  changeRequested?: boolean;
  menstrualPortion?: MenstrualPortion;
  birthSpouse?: boolean;
  sick?: MySick;
  weekend?: OwnWeekend;
};

const FILTERS = [
  ["annual", "연차"], ["half", "반차"], ["birthday_half", "생일 반차"], ["congrats", "경조 휴가"],
  ["menstrual", "보건 휴가"], ["health_check", "건강검진 반차"], ["sick", "병가"], ["refresh", "리프레시"], ["weekend", "휴일 근무"]
] as const;

export function groupOf(kind: string) {
  if (["half_am", "half_pm", "half"].includes(kind)) return "half";
  if (kind === "health_am" || kind === "health_pm") return "health_check";
  if (kind.startsWith("sick")) return "sick";
  if (kind.startsWith("refresh")) return "refresh";
  return kind;
}

function BalanceEntry({ label, days, direction }: { label: string; days?: number | null; direction: "add" | "subtract" }) {
  const value = days == null ? "—" : Math.abs(days) < 0.005 ? "0.00" : ((direction === "add") === (days >= 0) ? "+" : "−") + Math.abs(days).toFixed(2);
  return (
    <tr>
      <th scope="row">{label}</th>
      <td className="num success">{direction === "add" ? value : null}</td>
      <td className="num">{direction === "subtract" ? value : null}</td>
    </tr>
  );
}

function Balance({ data, year, current, legacy, items, weekend }: { data: AnnualOverview; year: number; current: number; legacy?: LegacyYear; items: TimelineItem[]; weekend: OwnWeekend[] }) {
  const balance = data.balance;
  const live = year === current;
  const forecast = year === current + 1 && data.nextYearBalance
    ? forecastBalance(data.me.hireDate, year, data.nextYearBalance) : undefined;
  const remaining = forecast ? forecast.remaining : live ? balance.remaining : legacy?.remaining;
  const carry = live ? balance.carryGiven ?? balance.carry : legacy?.carryIn;
  const holiday = live ? data.companyHolidayUsed : undefined;
  const previous = live ? balance.previousYearAdvance : undefined;
  const previousUsed = (previous?.carry ?? 0) + (previous?.grant ?? 0) + (previous?.refresh ?? 0);
  const nextYearUsed = live ? balance.nextYearUsed ?? 0 : 0;
  const holidayApplied = holiday ? holiday.carry + holiday.grant + holiday.refresh : 0;
  const carryUsed = live ? balance.carryUsed - (holiday?.carry ?? 0) - (previous?.carry ?? 0) : legacy?.carryUsed;
  const carryExpired = live ? balance.carryExpired : legacy?.carryExpired;
  const grant = live ? balance.grant : legacy?.grant;
  const grantUsed = live ? balance.grantUsed - (holiday?.grant ?? 0) - (previous?.grant ?? 0) : legacy?.grantUsed;
  const refreshWork = live ? weekend.filter((row) => row.status === "done" && row.work_on.startsWith(String(year))) : [];
  const refreshCount = live
    ? refreshWork.filter((row) => Number(row.refresh_days) > 0).length
    : legacy?.refreshRows.filter((row) => (row.days ?? 0) > 0).length ?? 0;
  const refreshGiven = live ? balance.refreshGiven ?? refreshWork.reduce((sum, row) => sum + Number(row.refresh_days ?? 0), 0) : legacy?.refresh;
  const usedRefresh = live ? balance.refreshUsed : legacy?.daily.filter((row) => groupOf(row.kind) === "refresh").reduce((sum, row) => sum + row.days, 0);
  const otherRefreshUsed = usedRefresh == null ? undefined : usedRefresh - (holiday?.refresh ?? 0) - (previous?.refresh ?? 0);
  const refreshRemaining = live ? balance.refreshRemaining : undefined;
  const refreshExpired = live && usedRefresh != null
    ? Math.max(0, (refreshGiven ?? 0) - usedRefresh - balance.refreshRemaining)
    : 0;
  const archivedUsed = !live && legacy && !legacy.dailyOnly && carryUsed == null && grantUsed == null ? legacy.used : undefined;
  const showCarry = Boolean(carry || carryUsed || carryExpired);
  const showRefresh = Boolean(refreshGiven || usedRefresh || refreshRemaining || refreshExpired);
  const refreshLabel = refreshCount ? `리프레시 부여 (${refreshCount}건)` : "리프레시 부여";
  // 각 행과 상단 잔액에 표시되는 소수 둘째 자리 기준으로 차이를 맞춘다.
  const cents = (days?: number | null) => Math.round(Number((days ?? 0).toFixed(2)) * 100);
  const added = cents(carry) + cents(grant) + cents(refreshGiven);
  const subtracted = cents(carryExpired) + cents(refreshExpired) + cents(holidayApplied) + cents(previousUsed) + cents(nextYearUsed) +
    (archivedUsed == null ? cents(carryUsed) + cents(grantUsed) + cents(otherRefreshUsed) : cents(archivedUsed));
  const adjustment = remaining == null ? 0 : (cents(remaining) - added + subtracted) / 100;
  const sum = (type: string) => items.filter((item) => item.kind === type && (!item.status || item.status === "confirmed") && (type === "birthday_half" || item.startOn <= data.asOf)).reduce((total, item) => total + Number(item.days ?? 0), 0);
  return (
    <section className="card stack own-balance">
      <div className="row"><Mark name="calendar" /><h2>연차 현황</h2><span className="badge tint" aria-live="polite">{year}년</span></div>
      <div>
        <p className="muted">{forecast ? "예상 남은 연차" : "남은 연차"}</p>
        <div className={`big num ${remaining != null && remaining < 0 ? "minus-text" : "accent"}`}>{remaining == null ? "—" : <>{remaining.toFixed(2)}<small>일</small></>}</div>
      </div>
      {forecast ? (
        <table className="ledger-entries small" aria-label="부여 전 연차 명세">
          <thead><tr><th scope="col">항목</th><th scope="col">더하기 (+)</th><th scope="col">빼기 (−)</th></tr></thead>
          <tbody>
            {forecast.refresh > 0 && <BalanceEntry label="리프레시" days={forecast.refresh} direction="add" />}
            <BalanceEntry label="전년 이월 예정" days={forecast.carry} direction="add" />
            <BalanceEntry label={`${year}년 부여 예정`} days={forecast.grant} direction="add" />
            <BalanceEntry label={`${year}년 사용 예정(합계)`} days={forecast.used} direction="subtract" />
          </tbody>
          <tfoot><tr><th scope="row">예상 남은 연차</th><td className={`num${(forecast.remaining ?? 0) < 0 ? " minus-text" : ""}`} colSpan={2}>{displayDays(forecast.remaining)}</td></tr></tfoot>
        </table>
      ) : (
        <table className="ledger-entries small" aria-label="연차 명세">
          <thead><tr><th scope="col">항목</th><th scope="col">더하기 (+)</th><th scope="col">빼기 (−)</th></tr></thead>
          {showCarry ? (
            <tbody>
              <BalanceEntry label="전년 이월 부여" days={carry} direction="add" />
              <BalanceEntry label="전년 이월 사용" days={carryUsed} direction="subtract" />
              <BalanceEntry label="전년 이월 소멸" days={carryExpired} direction="subtract" />
            </tbody>
          ) : null}
          <tbody>
            <BalanceEntry label="해당 연도 부여" days={grant} direction="add" />
            <BalanceEntry label={archivedUsed == null ? "해당 연도 사용" : "보관된 사용량"} days={archivedUsed ?? grantUsed} direction="subtract" />
          </tbody>
          {showRefresh ? (
            <tbody>
              <BalanceEntry label={refreshLabel} days={refreshGiven} direction="add" />
              {archivedUsed == null ? <BalanceEntry label="리프레시 사용" days={otherRefreshUsed} direction="subtract" /> : null}
              {cents(refreshExpired) > 0 ? <BalanceEntry label="리프레시 소멸" days={refreshExpired} direction="subtract" /> : null}
            </tbody>
          ) : null}
          {holidayApplied ? <tbody><BalanceEntry label="전사 휴일" days={holidayApplied} direction="subtract" /></tbody> : null}
          {previousUsed ? <tbody><BalanceEntry label="전년도 초과 사용분" days={previousUsed} direction="subtract" /></tbody> : null}
          {nextYearUsed ? <tbody><BalanceEntry label="다음 해에서 미리 쓴 연차" days={nextYearUsed} direction="subtract" /></tbody> : null}
          {adjustment !== 0 ? (
            <tbody>
              <BalanceEntry label="기타 장부 차이" days={Math.abs(adjustment)} direction={adjustment > 0 ? "add" : "subtract"} />
            </tbody>
          ) : null}
          <tfoot><tr><th scope="row">남은 연차</th><td className={`num${remaining != null && remaining < 0 ? " minus-text" : ""}`} colSpan={2}>{displayDays(remaining)}</td></tr></tfoot>
        </table>
      )}
      <dl className="small extra-leave" aria-label="기타 연차 사용">
        <div><dt>경조 휴가 사용</dt><dd className="num">{fmt(sum("congrats"))}</dd></div>
        <div><dt>생일 반차 사용</dt><dd className="num">{fmt(sum("birthday_half"))}</dd></div>
        {sum("health_am") + sum("health_pm") > 0 && <div><dt>건강검진 반차 사용</dt><dd className="num">{fmt(sum("health_am") + sum("health_pm"))}</dd></div>}
        {data.me.showHealth && <div><dt>보건 휴가 사용</dt><dd className="num">{fmt(sum("menstrual"))}</dd></div>}
      </dl>
      <div className="small muted balance-notes">
        <p>· 전년 이월은 해당 연도 6월 30일까지 쓸 수 있고, 쓰지 않으면 소멸</p>
        <p>· 리프레시는 부여받은 이후 3개월 안에 써야 하며 기간이 지나면 소멸</p>
      </div>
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
  (item.sick && !item.sick.sick_approved_at && (item.sick.cert_path || item.sick.end_on < today)) ||
  (item.weekend && (item.weekend.status === "reported" || (item.weekend.status === "approved" && item.startOn <= today)))
);

export function MyLeaveView({ data, reload, initialKind, initialItem }: { data: (AnnualOverview & { historyLegacy?: LegacyResponse | null }) | null; reload: () => Promise<void>; initialKind: string; initialItem: string }) {
  const current = Number((data?.asOf ?? new Date(Date.now() + 9 * 3600 * 1000).toISOString()).slice(0, 4));
  const [selectedYear, setYear] = useState<number | null>(null);
  const [kind, setKind] = useState(initialKind);
  const [selected, setSelected] = useState(initialItem);
  const [action, setAction] = useState<LeaveAction | null>(null);
  const openDetail = (id: string, mode: LeaveAction | null = null) => { setAction(mode); setSelected(id); };
  const [source, setSource] = useState<{ year: number; linkedYear?: number; requests: OwnRequest[]; weekend: OwnWeekend[]; failures: string[] }>();
  const year = selectedYear ?? source?.linkedYear ?? current;
  const { record: fallbackRecord, retry: retryLegacy } = useLegacyRecords("", data?.historyLegacy === null);
  const record = data?.historyLegacy ?? fallbackRecord;
  const loadNumber = useRef(0);
  const load = useCallback(async (signal?: AbortSignal) => {
    const number = ++loadNumber.current;
    const query = initialItem ? "?" + new URLSearchParams({ id: initialItem }) : "";
    const [requests, weekend, linkedRequest, linkedWeekend] = await Promise.allSettled([
      loadYear<OwnRequest>("/api/leave/requests", "requests", year, signal),
      loadYear<OwnWeekend>("/api/leave/weekend", "mine", year, signal),
      query ? leaveResponse<{ requests: OwnRequest[] }>("/api/leave/requests" + query, { signal }) : undefined,
      query ? leaveResponse<{ mine: OwnWeekend[] }>("/api/leave/weekend" + query, { signal }) : undefined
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

  if (!data) return null;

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
      id: row.id, kind: row.leave_type, startOn: row.start_on, endOn: row.end_on, days: mine.get(row.id)?.days ?? Number(row.days),
      status: row.status, reason: row.leave_type === "congrats" ? congratsReason(row.congrats_kind, row.reason) : row.reason,
      note: row.decision_note ?? pending.get(row.id)?.note,
      changeRejectNote: row.change_reject_note,
      editable: activeLeaveStatus(row.status),
      changeRequested: row.change_requested ?? mine.get(row.id)?.changeRequested ?? false,
      menstrualPortion: row.menstrual_portion,
      birthSpouse: row.congrats_kind === "birth_spouse",
      sick: row.status === "confirmed" && row.leave_type.startsWith("sick") ? row : undefined
    });
    mine.delete(row.id);
    pending.delete(row.id);
  }
  for (const row of mine.values()) items.push({ ...row, kind: row.type, status: "confirmed", reason: row.requestReason, editable: true, changeRequested: row.changeRequested });
  for (const row of pending.values()) items.push({ ...row, kind: row.type, editable: activeLeaveStatus(row.status), reason: row.requestReason });
  for (const row of source?.weekend ?? []) {
    if (row.status !== "cancelled" || row.id === initialItem) items.push({ id: row.id, kind: "weekend", startOn: row.work_on, endOn: row.work_on, days: row.refresh_days, status: row.status, weekend: row, editable: activeWeekendStatus(row.status), changeRequested: row.change_requested, changeRejectNote: row.change_reject_note });
  }
  for (const row of data.refreshUses ?? []) items.push({ ...row, id: "리프레시-" + row.startOn });
  const active = items.find((item) => item.id === initialItem);
  const legacy = record?.years.find((entry) => entry.year === year);
  const itemYears = items.flatMap((item) => [Number(item.startOn.slice(0, 4)), Number(item.endOn.slice(0, 4))]);
  const years = [...new Set([
    ...Array.from({ length: current - 2021 + 2 }, (_, index) => current + 1 - index),
    ...(data.ledgerYears ?? []),
    ...(record?.years.map((entry) => entry.year) ?? []),
    ...itemYears,
    year
  ])].sort((a, b) => b - a);
  const keyOf = (item: PublicLeave) => [groupOf(item.kind), item.startOn, item.endOn, item.days].join("/");
  const originalsById = new Map(items.map((item) => [item.id, item]));
  const keys = new Set(items.filter((item) => item.days != null).map((item) => keyOf({ ...item, days: Number(item.days) })));
  const splitRequestIds = new Set(record?.years.flatMap((entry) =>
    entry.daily.flatMap((row) => row.splitUse && row.requestId ? [row.requestId] : [])));
  const splitUses = new Map<string, Pick<TimelineItem, "startOn" | "endOn"> & { days: number }>();
  for (const [index, row] of (legacy?.daily ?? []).entries()) {
    if (row.splitUse && row.requestId && originalsById.has(row.requestId)) {
      const use = splitUses.get(row.requestId);
      splitUses.set(row.requestId, {
        startOn: use && use.startOn < row.startOn ? use.startOn : row.startOn,
        endOn: use && use.endOn > row.endOn ? use.endOn : row.endOn,
        days: (use?.days ?? 0) + row.days
      });
      continue;
    }
    if (row.requestId ? originalsById.has(row.requestId) : keys.has(keyOf(row))) continue;
    if (!row.requestId && year === current && ["annual", "half"].includes(groupOf(row.kind))) continue;
    items.push({ ...row, id: "기록-" + year + "-" + index, reason: row.title });
  }

  const timelineItems = items.flatMap((item) => {
    if (!splitRequestIds.has(item.id) || item.status !== "confirmed") return [item];
    const use = splitUses.get(item.id);
    return use ? [{ ...item, ...use }] : [];
  });
  const overlapsYear = (item: TimelineItem) => item.startOn <= year + "-12-31" && item.endOn >= year + "-01-01";
  const annualItems = timelineItems.filter(overlapsYear);
  const visible = timelineItems.filter((item) =>
    (overlapsYear(item) || needsAction(item, data.asOf)) && item.status !== "cancelled" && (!kind || groupOf(item.kind) === kind)
  ).sort((a, b) => b.startOn.localeCompare(a.startOn));
  const upcoming = visible.filter((item) => item.startOn >= data.asOf);
  const past = visible.filter((item) => item.startOn < data.asOf);
  const detail = items.find((item) => item.id === selected);
  const refresh = async () => { await Promise.all([load(), reload()]); };
  const renderItem = (item: TimelineItem) => {
    const original = originalsById.get(item.id) ?? item;
    const ongoing = annualPhase(original, data.asOf) === "ongoing";
    const canEditDirectly = !ongoing && item.kind !== "birthday_half" && original.startOn >= data.asOf;
    const debit = year === current && item.startOn <= current + "-12-31" && item.endOn >= current + "-01-01"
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
      : debit && (debit.carry > 0 ? "이월에서 차감" : debit.grant > 0 ? "올해분에서 차감" : "리프레시에서 차감");
    const sick = item.sick && sickProgress({ startOn: item.sick.start_on, endOn: item.sick.end_on, hasCert: !!item.sick.cert_path, approved: !!item.sick.sick_approved_at }, data.asOf);
    const status = item.weekend ? (
      item.weekend.status === "approved" && item.startOn <= data.asOf ? ["근무 보고 대기", "tint"] :
      item.weekend.status === "reported" ? [weekendApprovalStatus(item.weekend) || "보고 승인 대기", "tint"] :
      item.weekend.status === "done" ? ["완료", "good"] :
      item.weekend.status === "rejected" ? ["반려", "warn"] :
      item.weekend.status === "approved" ? ["승인됨", "good"] : [weekendApprovalStatus(item.weekend) || "사전 승인 대기", "tint"]
    ) : item.status === "cancelled" ? ["취소", ""] : item.status === "rejected" ? ["반려", "warn"] :
      sick ? [sick.status, sick.tone] :
      item.status === "requested" ? ["대표 승인 대기", "tint"] :
      ongoing ? ["진행 중", "tint"] : item.startOn >= data.asOf ? ["확정됨", "good"] : ["완료", "good"];
    return (
      <li className="history-entry" key={item.id}>
        <TimelineDate date={item.startOn} />
        <article className="history-event">
          <div className="stack">
            <div className="row ledger-controls">
              <h2><button type="button" className="text-link ledger-link-button" aria-haspopup="dialog" onClick={() => openDetail(item.id)}>{item.sick ? "병가" : item.kind === "company_holiday" && item.reason === FOUNDATION_DAY_LABEL ? FOUNDATION_DAY_LABEL : leaveLabel(item.kind)}</button></h2>
              <span className={"badge " + status[1]}>{status[0]}</span>
              {debitLabel ? <span className="badge tint">{debitLabel}</span> : null}
            </div>
            <div><p>{shortPeriod(item.startOn, item.endOn)}{item.kind === "birthday_half" ? " · 오후 · 연차 차감 없음" : item.kind === "health_am" ? " · 오전 · 연차 차감 없음" : item.kind === "health_pm" ? " · 오후 · 연차 차감 없음" : ""}</p>{item.kind === "birthday_half" && item.reason === AUTO_BIRTHDAY_REASON ? <p className="small muted">자동 등록됨</p> : null}{item.days != null ? <strong>{fmt(item.days)}</strong> : null}</div>
          </div>
          {item.editable && (canEditDirectly || canRequestChange(item.status, !!item.weekend)) ? <div className="actions">
            {canEditDirectly ? <>
              <button type="button" className="btn alt" aria-haspopup="dialog" onClick={() => openDetail(item.id, "edit")}>수정</button>
              <button type="button" className="btn danger-outline" aria-haspopup="dialog" onClick={() => openDetail(item.id, "cancel")}>취소</button>
            </> : item.changeRequested ? <span className="small muted">수정 요청 처리 대기</span> :
              <button type="button" className="btn alt" aria-haspopup="dialog" onClick={() => openDetail(item.id, "request")}>수정 요청</button>}
          </div> : null}
        </article>
      </li>
    );
  };
  return (
    <>
      <Title h="내 연차" p={[data.me.name, [data.me.dept, data.me.position].filter(Boolean).join(" ")].filter(Boolean).join(" · ")} right={<LeaveApplyButton remaining={data.balance.remaining} />} />
      <div className="grid overview-layout ledger-personal">
        <Balance data={data} year={year} current={current} legacy={legacy} items={annualItems} weekend={source?.weekend ?? []} />
        <section className="stack overview-team ledger-timeline">
          <div className="between ledger-controls">
            <h2>연차 타임라인</h2>
            <div className="row ledger-controls">
              <select className="field ledger-select" aria-label="연도 선택" value={year} onChange={(event) => { setYear(Number(event.target.value)); setSelected(""); }}>
                {years.map((option) => <option key={option} value={option}>{option}년</option>)}
              </select>
              <select className="field ledger-select" aria-label="연차 종류 거르기" value={kind} onChange={(event) => setKind(event.target.value)}>
                <option value="">모든 종류</option>
                {FILTERS.filter(([value]) => value !== "menstrual" || data.me.showHealth).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </select>
            </div>
          </div>
          {!source || source.year !== year || (year !== current && record === undefined) ? <p role="status">연차 기록을 불러오는 중입니다.</p> : null}
          {source?.failures.length ? <p role="status">{source.failures.join("·")} 기록을 불러오지 못했습니다. <button className="text-link" type="button" onClick={() => void load()}>다시 불러오기</button></p> : null}
          {year !== current && record === null ? <p role="alert">지난 연도 자료를 불러오지 못했습니다. <button className="text-link" type="button" onClick={retryLegacy}>다시 불러오기</button></p> : null}
          {selected === initialItem && initialItem && source && !active ? <p role="status">해당 연차 기록을 찾지 못했습니다.</p> : null}
          <ul className="history-list stack">
            {upcoming.map(renderItem)}
            {year === current ? <li className="rule ledger-today"><span className="badge today-badge">오늘 · {dateShort(data.asOf)}</span></li> : null}
            {past.map(renderItem)}
          </ul>
          {!visible.length && source && (year === current || record) ? <p className="muted">선택한 조건의 연차 기록이 없습니다.</p> : null}
        </section>
      </div>
      {detail ? <MyLeaveDetail key={detail.id} item={detail} today={data.asOf} remaining={data.balance.remaining} holidays={new Set(data.holidays.map((h) => h.date))} initialMode={action} openReport={initialItem === detail.id} onRefresh={refresh} onClose={() => setSelected("")} /> : null}
    </>
  );
}
