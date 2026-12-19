"use client";

import { DepartureBadge } from "./departure-badge";
import { visibleStaff } from "@/lib/leave/staff-list";

// 연차·반차 화면 12장 (시안: Z:\13 Working\연차대장\UI설계\01_연차반차). 화면은 자료를 받아 그리기만 한다.
import Link from "next/link";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Calendar, Icon, Mark, Title, type CellView } from "./base";
import {
  KIND_COST,
  KIND_TEXT,
  accrualDates,
  dateFull,
  dateShort,
  fmt,
  givenName,
  rangeFull,
  weekBarEdges,
  type AnnualKind,
  type AnnualOverview,
  type AnnualTeam,
  type MyLeave,
  type StaffBalance,
  type TeamEvent
} from "@/lib/leave/annual";
import { addDays } from "@/lib/leave/calc";
import { isWeekend, workdayRange } from "@/lib/leave/rules";

import { LedgerDialog, LotBalanceDetail, YearSelect, displayDays, leaveResponse } from "./ledger-ui";
import { StaffDrawer } from "./staff-drawer";

const holidayMap = (d: AnnualOverview): Map<string, string | null> => new Map(d.holidays.map((h) => [h.date, h.label]));
export function Steps({ at, minus, names: custom }: { at: 0 | 1 | 2 | 3; minus?: boolean; names?: string[] }) {
  const names = custom ?? (minus ? ["종류", "날짜", "공제 동의", "확인"] : ["종류", "날짜", "확인"]);
  return (
    <div className="steps" aria-label="신청 진행">
      {names.map((n, i) => (
        <span key={n} style={{ display: "contents" }}>
          {i > 0 ? <span className="line" /> : null}
          <span className={i < at ? "done" : i === at ? "current" : ""} aria-current={i === at ? "step" : undefined}>
            {i < at ? <Icon name="check" /> : null} {n}
          </span>
        </span>
      ))}
    </div>
  );
}
const Facts = ({ rows }: { rows: [string, ReactNode][] }) => (
  <dl className="facts">
    {rows.map(([k, v]) => (
      <div key={k}>
        <dt>{k}</dt>
        <dd>{v}</dd>
      </div>
    ))}
  </dl>
);

/* ===== 01 전사 연차대장 ===== */
const EVENT_LABEL = {
  whole: "연차",
  morning: "오전 반차",
  afternoon: "오후 반차",
  sick: "병가",
  congrats: "경조",
  birthday_half: "생일 반차 · 오후",
  other: "기타 연차",
  off: "보건 휴가",
  birthday: "생일"
} satisfies Record<Exclude<TeamEvent["kind"], "refresh"> | "birthday", string>;
type EventKind = keyof typeof EVENT_LABEL;
const EVENT_ORDER = Object.keys(EVENT_LABEL) as EventKind[];
type CalItem = { departed?: boolean; requestId?: string; fullName: string; days: number | null; key: string; start: string; end: string; lane: number; cls: EventKind; name: string; title: string };
/** 같은 신청의 날짜를 한 막대로 묶고, 기간이 겹치는 막대에 각각 줄을 배정한다. */
function buildCalItems(team: AnnualTeam, ym: [number, number], hol: Map<string, string | null>, filters: { dept: string; person: string; kind: string }): CalItem[] {
  const departed = new Map(team.formerStaff?.map((row) => [row.userId, row.lastYear]));
  const departments = new Map([...team.everyone, ...(team.formerStaff ?? [])].map((person) => [person.userId, person.dept]));
  const matches = (userId: string, kind: EventKind) =>
    (!filters.dept || departments.get(userId) === filters.dept) && (!filters.person || userId === filters.person) && (!filters.kind || kind === filters.kind);
  const groups = new Map<string, (TeamEvent & { kind: Exclude<EventKind, "birthday"> })[]>();
  for (const [index, event] of team.team.entries()) {
    if (departed.has(event.userId) && departed.get(event.userId) !== ym[0]) continue;
    if (event.kind === "refresh" || !matches(event.userId, event.kind) || (!event.startOn && event.kind === "whole" && hol.has(event.date))) continue;
    const key = event.requestId ? event.requestId + event.kind : event.kind === "whole" ? event.userId + event.kind : String(index);
    const group = groups.get(key) ?? [];
    group.push({ ...event, kind: event.kind });
    groups.set(key, group);
  }

  const raw: Omit<CalItem, "lane">[] = [];
  const holidays = new Set(hol.keys());
  const offDay = (date: string) => isWeekend(date) || holidays.has(date);
  for (const [key, events] of groups) {
    const { days, kind, name, startOn, endOn } = events[0];
    if (startOn && endOn) {
      const range = kind === "whole" ? workdayRange(startOn, endOn, holidays) : { first: startOn, last: endOn, days };
      if (!range) continue;
      const calendarDays = kind === "whole" && days != null && days % 1 === 0 ? range.days : days;
      raw.push({ requestId: events[0].requestId, departed: departed.has(events[0].userId), fullName: name, days: calendarDays ?? null, key, start: range.first, end: range.last, cls: kind, name: givenName(name), title: name + " " + EVENT_LABEL[kind] });
      continue;
    }
    const dates = [...new Set(events.map((event) => event.date))].sort();
    let startIndex = 0;
    const add = (endIndex: number) => {
      const start = dates[startIndex];
      const end = dates[endIndex];
      raw.push({ departed: departed.has(events[0].userId), fullName: name, days: days ?? (kind === "morning" || kind === "afternoon" || kind === "birthday_half" ? 0.5 : endIndex - startIndex + 1), key: key + start, start, end, cls: kind, name: givenName(name), title: name + " " + EVENT_LABEL[kind] });
    };
    for (let i = 1; i < dates.length; i++) {
      let next = addDays(dates[i - 1], 1);
      while (next < dates[i] && offDay(next)) next = addDays(next, 1);
      if (next === dates[i]) continue;
      add(i - 1);
      startIndex = i;
    }
    add(dates.length - 1);
  }
  for (const birthday of team.birthdays ?? []) {
    if (!matches(birthday.userId, "birthday")) continue;
    for (const year of [ym[0] - 1, ym[0], ym[0] + 1]) {
      const date = `${year}-${String(birthday.month).padStart(2, "0")}-${String(birthday.day).padStart(2, "0")}`;
      raw.push({ fullName: birthday.name, days: null, key: birthday.userId + date + "생일", start: date, end: date, cls: "birthday", name: givenName(birthday.name), title: birthday.name + " 생일" });
    }
  }
  raw.sort((a, b) => a.start.localeCompare(b.start) || b.end.localeCompare(a.end) || EVENT_ORDER.indexOf(a.cls) - EVENT_ORDER.indexOf(b.cls));
  const laneEnds: string[] = [];
  return raw.map((item) => {
    const free = laneEnds.findIndex((end) => end < item.start);
    const lane = free < 0 ? laneEnds.length : free;
    laneEnds[lane] = item.end;
    return { ...item, lane };
  });
}

const STAFF_METRICS = [
  ["전년 이월", "carryGiven"],
  ["올해 부여", "grant"],
  ["리프레시", "refreshGiven"],
  ["보건 휴가", "healthDays"],
  ["사용", "used"],
  ["남은 연차", "remaining"]
] as const;

function StaffBalances({ team, current, year, onYear, onPerson }: {
  team: AnnualTeam;
  current: number;
  year: number;
  onYear: (year: number) => void;
  onPerson: (row: StaffBalance) => void;
}) {
  // 퇴사자는 이 목록(PC 표 · 휴대폰 카드)에 보이지 않는다 (12-20 블루진). 자료는 그대로, 표시만 뺀다.
  const people = visibleStaff(team.everyone, team.formerStaff ?? [], year, current).filter((person) => !person.departed);
  const [openCards, setOpenCards] = useState<Set<string>>(() => new Set());
  const toggleCard = (userId: string) => setOpenCards((prev) => {
    const next = new Set(prev);
    if (next.has(userId)) next.delete(userId); else next.add(userId);
    return next;
  });
  const rows = people.map((person) => {
    if (year === current) return { person, ...person };
    const history = team.records?.[person.userId]?.years.find((entry) => entry.year === year);
    return { person, ...person, carryGiven: history?.carry, grant: history?.grant, refreshGiven: history?.refresh, used: history?.used, remaining: history?.remaining };
  });
  const renderMetric = (row: typeof rows[number], key: typeof STAFF_METRICS[number][1]) => (
    <>
      {key === "healthDays" ? (row.healthDays ? displayDays(row.healthDays[year] ?? 0) : "-") : displayDays(row[key])}
      {year === current && key === "carryGiven" ? <LotBalanceDetail used={row.carryUsed} remaining={row.carryRemain} expired={row.carryExpired} expiry={row.carryGiven ? "6/30" : undefined} /> : null}
      {year === current && key === "refreshGiven" ? <><br /><small className="muted">남음 {displayDays(row.refreshRemaining)}</small></> : null}
      {year === current && key === "grant" ? <LotBalanceDetail used={row.grantUsed} remaining={row.grantRemain} /> : null}
    </>
  );
  return (
    <section className="card stack ledger-staff" aria-labelledby="staff-balances-title">
      <div className="between"><h2 id="staff-balances-title">전 직원 연차 현황</h2><YearSelect year={year} current={current} onChange={onYear} /></div>
      {rows.length === 0 ? (
        <p className="muted">재직 중인 직원이 없습니다.</p>
      ) : (
        <>
          <table className="staff-balances-table" aria-labelledby="staff-balances-title">
            <thead>
              <tr>
                <th scope="col">이름</th>
                <th scope="col">팀</th>
                {STAFF_METRICS.map(([label]) => <th key={label} scope="col">{label}</th>)}
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.userId}>
                  <th scope="row"><button type="button" className="text-link ledger-link-button" aria-haspopup="dialog" onClick={() => onPerson(row.person)}>{row.name}</button></th>
                  <td>{row.dept || "미등록"}</td>
                  {STAFF_METRICS.map(([label, key]) => <td key={label}>{renderMetric(row, key)}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
          <ul className="staff-balances-cards staff-cards-b">
            {rows.map((row) => {
              const open = openCards.has(row.userId);
              const now = year === current;
              const health = row.healthDays ? row.healthDays[year] ?? 0 : null;
              const detail: [ReactNode, number | null | undefined, number | null | undefined, number | null | undefined][] = [
                [<>이월{row.carryGiven ? <small>6/30 만료</small> : null}</>, row.carryGiven, now ? row.carryUsed : null, now ? row.carryRemain : null],
                ["부여", row.grant, now ? row.grantUsed : null, now ? row.grantRemain : null],
                ["리프레시", row.refreshGiven, null, now ? row.refreshRemaining : null],
                ["보건 휴가", null, health, null]
              ];
              const panelId = `staff-card-${row.userId}`;
              return (
                <li key={row.userId}>
                  <div className="staff-card-summary">
                    <div className="staff-card-who">
                      <button type="button" className="staff-card-name" aria-haspopup="dialog" onClick={() => onPerson(row.person)}>
                        {row.name}<svg aria-hidden="true" viewBox="0 0 24 24"><path d="m9 6 6 6-6 6" /></svg>
                      </button>
                      <small>{row.dept || "미등록"}</small>
                    </div>
                    <div className="staff-card-balance">
                      <small>남은 연차</small>
                      <strong className={(row.remaining ?? 0) < 0 ? "negative" : undefined}>{displayDays(row.remaining)}</strong>
                    </div>
                  </div>
                  <button type="button" className="staff-card-fold" aria-expanded={open} aria-controls={panelId} onClick={() => toggleCard(row.userId)}>
                    <span className="staff-card-usage">사용 합계 <b>{displayDays(row.used)}</b></span>
                    <span className="staff-card-action">{open ? "상세 접기" : "상세 보기"}<svg aria-hidden="true" viewBox="0 0 24 24"><path d="m6 9 6 6 6-6" /></svg></span>
                  </button>
                  <div id={panelId} hidden={!open}>
                    <table className="staff-card-table" aria-label={`${row.name} 연차 내역`}>
                      <thead><tr><th scope="col">항목 (일)</th><th scope="col">부여</th><th scope="col">사용</th><th scope="col">남음</th></tr></thead>
                      <tbody>
                        {detail.map(([label, ...nums], index) => (
                          <tr key={index}>
                            <th scope="row" className={nums.every((n) => !n) ? "zero" : undefined}>{label}</th>
                            {nums.map((n, cell) => <td key={cell} className={n == null ? "empty" : n === 0 ? "zero" : undefined}>{n == null ? "-" : n.toFixed(2)}</td>)}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </li>
              );
            })}
          </ul>
        </>
      )}
    </section>
  );
}

export function OverviewView({ data, team, teamError, onRetryTeam, ym, onMonth, initialKind = "" }: { data: AnnualOverview; team: AnnualTeam | null; teamError: boolean; onRetryTeam: () => void; ym: [number, number]; onMonth: (y: number, m: number) => void; initialKind?: string }) {
  const current = Number(data.asOf.slice(0, 4));
  const [year, setYear] = useState(current);
  const [selected, setSelected] = useState<Pick<StaffBalance, "userId" | "name" | "dept" | "departed"> | null>(null);
  const [detail, setDetail] = useState<CalItem | null>(null);
  const [dept, setDept] = useState("");
  const [person, setPerson] = useState("");
  const [kind, setKind] = useState(initialKind === "refresh" ? "" : initialKind);
  const [monthYear, month] = ym;
  const hol = useMemo(() => new Map(data.holidays.map((h) => [h.date, h.label])), [data.holidays]);
  const monthKey = `${monthYear}-${String(month).padStart(2, "0")}`;
  const [calendar, setCalendar] = useState<{ month: string; events: TeamEvent[] | null }>();
  const [calendarAttempt, setCalendarAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    void leaveResponse<{ events: TeamEvent[] }>("/api/leave/annual/overview?scope=calendar&month=" + monthKey, { signal: controller.signal })
      .then(({ events }) => { if (!controller.signal.aborted) setCalendar({ month: monthKey, events }); })
      .catch(() => { if (!controller.signal.aborted) setCalendar({ month: monthKey, events: null }); });
    return () => controller.abort();
  }, [monthKey, calendarAttempt]);
  const monthEvents = calendar?.month === monthKey ? calendar.events : undefined;
  const items = useMemo(() => {
    if (!team || !monthEvents) return [];
    return buildCalItems({ ...team, team: monthEvents }, [monthYear, month], hol, { dept, person, kind });
  }, [team, monthEvents, monthYear, month, hol, dept, person, kind]);
  const departments = [...new Set((team?.everyone ?? []).flatMap((row) => row.dept ? [row.dept] : []) ?? [])].sort();
  const staff = team ? team.everyone.filter((row) => !dept || row.dept === dept) : [];
  const dialog = useRef<HTMLDialogElement>(null);
  const moreButton = useRef<HTMLButtonElement>(null);
  const [expanded, setExpanded] = useState<{ date: string; items: CalItem[] } | null>(null);
  useEffect(() => {
    const element = dialog.current;
    if (expanded && element && !element.open) element.showModal();
  }, [expanded]);
  const cell = (c: { date: string }): CellView => {
    const bars = items.filter((it) => it.start <= c.date && c.date <= it.end);
    const here = bars;
    const lanes0 = [0, 1].map((ln) => bars.find((it) => it.lane === ln));
    const lanes = lanes0.slice(0, lanes0[1] ? 2 : lanes0[0] ? 1 : 0);
    const hidden = here.filter((it) => it.lane >= 2).sort((a, b) => a.lane - b.lane);
    return {
      content: (
        <>
          {lanes.map((it, ln) => {
            if (!it) return <span key={`sp${ln}`} className="bar spacer" aria-hidden="true" />;
            const { first, last } = weekBarEdges(c.date, it.start, it.end);
            return (
              <button
                key={it.key}
                type="button"
                className={`bar ledger-bar ${it.departed ? "former" : it.cls}${first ? " first" : ""}${last ? " last" : ""}`}
                title={it.title}
                aria-label={it.title + (it.departed ? " 퇴사" : "")}
                aria-haspopup="dialog"
                tabIndex={first ? 0 : -1}
                onClick={() => setDetail(it)}
              >
                {first ? (
                  <span className="bar-label">
                    <i className="dot" aria-hidden="true" />
                    {it.name} {EVENT_LABEL[it.cls]}{it.departed && <DepartureBadge />}
                  </span>
                ) : null}
              </button>
            );
          })}
          {hidden.length > 0 ? (
            <button
              type="button"
              className="more-events"
              aria-haspopup="dialog"
              aria-label={dateShort(c.date) + " 일정 " + here.length + "건 모두 보기"}
              onClick={(event) => {
                moreButton.current = event.currentTarget;
                setExpanded({ date: c.date, items: here });
              }}
            >
              +{hidden.length}
            </button>
          ) : null}
        </>
      )
    };
  };
  return (
    <div className="overview">
      {data.balance.sample ? <p className="notice warn">예시 자료입니다.</p> : null}
      <div className="stack">
        <section className="card">
          <div className="between ledger-controls" style={{ marginBottom: 24 }}>
            <div><h2>전사 연차 달력</h2><p className="muted small">전 직원의 연차 일정과 생일</p></div>
            <div className="row ledger-controls">
              <select className="field ledger-select" aria-label="팀 거르기" value={dept} onChange={(event) => { setDept(event.target.value); setPerson(""); }}>
                <option value="">모든 팀</option>
                {departments.map((name) => <option key={name}>{name}</option>)}
              </select>
              <select className="field ledger-select" aria-label="직원 거르기" value={person} onChange={(event) => setPerson(event.target.value)}>
                <option value="">모든 직원</option>
                {staff.map((row) => <option key={row.userId} value={row.userId}>{row.name}</option>)}
              </select>
              <select className="field ledger-select" aria-label="연차 종류 거르기" value={kind} onChange={(event) => setKind(event.target.value)}>
                <option value="">모든 종류</option>
                {EVENT_ORDER.map((value) => <option key={value} value={value}>{EVENT_LABEL[value]}</option>)}
              </select>
              <button type="button" className="btn alt" onClick={() => onMonth(current, Number(data.asOf.slice(5, 7)))}>오늘</button>
            </div>
          </div>
            {team ? (
              <>
                <Calendar year={ym[0]} month={ym[1]} onMonth={onMonth} today={data.asOf} holidays={hol} cellFor={cell} minYear={2021} />
                {monthEvents === undefined ? <p role="status">일정을 불러오는 중입니다.</p> : null}
                {monthEvents === null ? <p role="status">일정을 불러오지 못했습니다. <button type="button" className="text-link" onClick={() => setCalendarAttempt((value) => value + 1)}>다시 불러오기</button></p> : null}
              </>
            ) : teamError ? (
              <div className="stack">
                <p role="status">전사 연차 자료를 불러오지 못했습니다.</p>
                <div><button type="button" className="btn alt" onClick={onRetryTeam}>다시 불러오기</button></div>
              </div>
            ) : <p role="status">전사 연차 자료를 불러오는 중</p>}
            <dialog ref={dialog} className="calendar-dialog" aria-labelledby="calendar-dialog-title" onClose={() => {
              setExpanded(null);
              moreButton.current?.focus();
            }}>
              <div className="between">
                <h2 id="calendar-dialog-title">{expanded ? dateFull(expanded.date) + " 일정" : "일정"}</h2>
                <form method="dialog"><button type="submit" className="btn alt">닫기</button></form>
              </div>
              <ul className="stack">
                {expanded?.items.map((it) => (
                  <li key={it.key}>
                    <button type="button" className={"event ledger-event-link " + (it.departed ? "former" : it.cls)} onClick={() => setDetail(it)}>
                      <i className="dot" aria-hidden="true" />
                      {it.title}{it.departed && <DepartureBadge />}
                    </button>
                  </li>
                ))}
              </ul>
            </dialog>
            <div className="calnote row muted small" aria-label="연차 종류">
              {EVENT_ORDER.map((kind) => (
                <span className={`event ${kind}`} key={kind}>
                  <i className="dot" aria-hidden="true" />
                  {EVENT_LABEL[kind]}
                </span>
              ))}
              <span>파란 칸은 휴일 · 회색 칸은 다른 달 날짜</span>
            </div>
          </section>
        {team ? <StaffBalances team={team} current={current} year={year} onYear={setYear} onPerson={setSelected} /> : null}
        {team?.formerStaff?.length ? <details className="card">
          <summary>퇴직 직원 기록</summary>
          <ul className="history-list stack">{team.formerStaff.map((row) => (
            <li key={row.userId}><button type="button" className="text-link ledger-link-button" aria-haspopup="dialog" onClick={() => setSelected(row)}>{row.name}<DepartureBadge />{row.dept ? " · " + row.dept : ""}</button></li>
          ))}</ul>
        </details> : null}
      </div>
      {detail ? (
        <CalendarDetail key={detail.key} detail={detail} onClose={() => setDetail(null)} />
      ) : null}
      {selected ? <StaffDrawer person={selected} current={current} year={year} onClose={() => setSelected(null)} /> : null}
    </div>
  );
}

/** 기간 문자열을 「~」 앞뒤에서만 줄이 바뀌도록 날짜 단위로 끊기지 않게 표시한다. */
function NoBreakRange({ text }: { text: string }) {
  const parts = text.split(" ~ ");
  return (
    <>
      {parts.map((part, index) => (
        <span key={index}>
          {index > 0 ? " ~ " : null}
          <span style={{ whiteSpace: "nowrap" }}>{part}</span>
        </span>
      ))}
    </>
  );
}

function CalendarDetail({ detail, onClose }: { detail: CalItem; onClose: () => void }) {
  const [reason, setReason] = useState<string | null>();
  const [failed, setFailed] = useState(false);
  const { requestId } = detail;
  useEffect(() => {
    if (!requestId) return;
    const controller = new AbortController();
    void leaveResponse<{ reason: string | null }>("/api/leave/requests?" + new URLSearchParams({ calendarId: requestId }), { signal: controller.signal })
      .then((result) => { if (!controller.signal.aborted) setReason(result.reason); })
      .catch(() => { if (!controller.signal.aborted) setFailed(true); });
    return () => controller.abort();
  }, [requestId]);
  const rows: [string, ReactNode][] = [["이름", <span key="name">{detail.fullName}{detail.departed && <DepartureBadge />}</span>], [detail.cls === "off" ? "상태" : "종류", EVENT_LABEL[detail.cls]], ["기간", <NoBreakRange key="range" text={rangeFull(detail.start, detail.end)} />]];
  if (detail.cls !== "off") rows.push(["일수", detail.days == null ? "해당 없음" : fmt(detail.days)]);
  if (reason) rows.push(["사유", reason]);
  return (
    <LedgerDialog title="일정 상세" onClose={onClose} compact>
      <div className="details calendar-event-details"><Facts rows={rows} /></div>
      {failed ? <p role="status">사유를 불러오지 못했습니다.</p> : null}
    </LedgerDialog>
  );
}

/* ===== 02 종류 고르기 ===== */
const ART: Record<AnnualKind, ReactNode> = {
  annual: (
    <>
      <rect x="46" y="23" width="67" height="48" rx="8" />
      <path d="M46 37h67M63 17v13m32-13v13M64 50h8m8 0h8m8 0h4M64 59h8m8 0h8" />
      <path d="M31 40v12m-6-6h12m84 12h10m-5-5v10" />
    </>
  ),
  half_am: (
    <>
      <path d="M43 62h74M55 57a25 25 0 0 1 50 0M80 16v9M51 25l7 8m51-8-7 8M36 44l9 3m79-3-9 3M62 72h36m-29 8h22" />
      <path d="m80 45 0-13m-5 5 5-5 5 5" />
    </>
  ),
  half_pm: (
    <>
      <path d="M41 62h78M56 57a24 24 0 0 1 48 0M80 16v9M51 25l7 8m51-8-7 8M37 44l9 3m77-3-9 3M62 72h36m-29 8h22" />
      <path d="M80 30v16m-5-5 5 5 5-5" />
    </>
  )
};
export function KindView({ onPick, onMenstrual, onCongrats, onSick, onWeekend, editing }: { onPick: (k: AnnualKind) => void; onMenstrual?: () => void; onCongrats?: () => void; onSick?: () => void; onWeekend?: () => void; editing: boolean }) {
  return (
    <>
      <Steps at={0} />
      <Title h={editing ? "어떤 연차로 바꿀까요?" : "어떤 연차를 신청할까요?"} p={editing ? undefined : "생일 반차는 매년 1월 1일에 자동 등록됩니다. 날짜 변경은 내 연차에서 요청할 수 있습니다."} />
      <div className="grid columns">
        {(["annual", "half_am", "half_pm"] as AnnualKind[]).map((k) => (
          <button key={k} type="button" className="card choice" onClick={() => onPick(k)}>
            <span className="choice-art">
              <svg className="illustration" viewBox="0 0 160 96" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                {ART[k]}
              </svg>
            </span>
            <div>
              <h2>{KIND_TEXT[k]}</h2>
            </div>
            <div className="between">
              <strong className="accent">차감 {fmt(KIND_COST[k])}</strong>
              <Icon name="right" />
            </div>
          </button>
        ))}
        {onMenstrual && !editing ? (
          <button type="button" className="card choice" onClick={onMenstrual}>
            <span className="choice-art">
              <svg className="illustration" viewBox="0 0 160 96" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <rect x="46" y="23" width="67" height="48" rx="8" />
                <path d="M46 37h67M63 17v13m32-13v13M73 52l5 5 10-10" />
              </svg>
            </span>
            <h2>생리 휴가</h2>
            <div className="between">
              <strong className="accent">차감 없음</strong>
              <Icon name="right" />
            </div>
          </button>
        ) : null}
        {onWeekend && !editing ? (
          <button type="button" className="card choice" onClick={onWeekend}>
            <span className="choice-art">
              <svg className="illustration" viewBox="0 0 160 96" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <rect x="46" y="23" width="67" height="48" rx="8" />
                <path d="M46 37h67M63 17v13m32-13v13M70 54h20m-10-8v16" />
              </svg>
            </span>
            <div>
              <h2>휴일 근무</h2>
            </div>
            <div className="between">
              <strong className="accent">SV · 대표 승인</strong>
              <Icon name="right" />
            </div>
          </button>
        ) : null}
        {onSick && !editing ? (
          <button type="button" className="card choice" onClick={onSick}>
            <span className="choice-art">
              <svg className="illustration" viewBox="0 0 160 96" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <rect x="52" y="26" width="56" height="44" rx="8" />
                <path d="M80 36v24M68 48h24" />
              </svg>
            </span>
            <div>
              <h2>병가</h2>
            </div>
            <div className="between">
              <strong className="accent">대표 승인</strong>
              <Icon name="right" />
            </div>
          </button>
        ) : null}
        {onCongrats && !editing ? (
          <button type="button" className="card choice" onClick={onCongrats}>
            <span className="choice-art">
              <svg className="illustration" viewBox="0 0 160 96" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M62 70c-8-10-8-22 0-28 6 6 6 18 0 28ZM98 70c8-10 8-22 0-28-6 6-6 18 0 28Z" />
                <path d="M62 70h36M80 36v-8m-6 4 6-4 6 4" />
              </svg>
            </span>
            <div>
              <h2>경조 휴가</h2>
            </div>
            <div className="between">
              <strong className="accent">차감 없음</strong>
              <Icon name="right" />
            </div>
          </button>
        ) : null}
      </div>
    </>
  );
}

/* ===== 03 날짜 + 실시간 일수 계산 ===== */
export function DateView(p: {
  data: AnnualOverview;
  kind: AnnualKind;
  ym: [number, number];
  onMonth: (y: number, m: number) => void;
  start: string | null;
  end: string | null;
  onPick: (date: string) => void;
  isOff: (d: string) => boolean;
  calc: { span: number; days: number | null } | null;
  before: number;
  over: boolean;
  editing: boolean;
}) {
  const { data, kind, start, end, calc } = p;
  const cost = calc?.days ?? 0;
  const inRange = (d: string) => !!start && !!end && d >= start && d <= end && !p.isOff(d);
  const cell = (c: { date: string; out: boolean }, isHol: boolean): CellView => {
    const off = p.isOff(c.date) || c.date < data.asOf;
    if (off) return { cls: c.date < data.asOf || isHol ? "" : "" };
    const chosen = inRange(c.date);
    const endpoint = c.date === start || c.date === end;
    return { cls: chosen ? (endpoint ? "selected" : "range") : "", pressed: chosen, onClick: () => p.onPick(c.date) };
  };
  return (
    <>
      <Steps at={1} />
      <Title h="연차 날짜를 골라 주세요" p="종일 연차는 시작일과 종료일을, 반차는 하루를 고릅니다." />
      <div className="grid split">
        <section className="card stack">
          <Calendar year={p.ym[0]} month={p.ym[1]} onMonth={p.onMonth} today={data.asOf} holidays={holidayMap(data)} cellFor={cell} select />
        </section>
        <aside className="card stack pick-summary">
          <span className="badge tint">
            <Icon name="calendar" />
            {KIND_TEXT[kind]}
          </span>
          <h2>신청 일수 계산</h2>
          <div className="details stack">
            <strong>{start ? rangeFull(start, kind === "annual" ? end ?? start : start) : "선택 전"}</strong>
            <p>
              {!start || !calc
                ? "날짜를 선택해 주세요."
                : kind === "annual"
                  ? `기간 ${fmt(calc.span)} − 주말·공휴일 ${fmt(calc.span - cost)} = ${fmt(cost)}`
                  : `반차 ${fmt(cost)}`}
            </p>
          </div>
          <div aria-live="polite">
            <Facts rows={[[`현재 남은 연차 (${data.asOf.slice(0, 4)}년 기준)`, fmt(p.before)], ["이번 신청", fmt(cost)]]} />
            {p.over ? (
              <p id="pick-warning" className="warning small">
                쓸 수 있는 연차를 넘는 기간입니다. 다음을 누르면 가능한 범위를 안내해 드려요.
              </p>
            ) : null}
          </div>
        </aside>
      </div>
    </>
  );
}

/* ===== 04 아직 안 생긴 연차 ===== */
export function BlockedView({ data, left, used, accrued, blockedDate, ym, onMonth }: { data: AnnualOverview; left: number; used: number; accrued: number; blockedDate: string; ym: [number, number]; onMonth: (y: number, m: number) => void }) {
  const hire = data.me.hireDate ?? data.asOf;
  const { done, next } = accrualDates(hire, data.asOf);
  const shown = done.slice(-5);
  const cell = (c: { date: string }): CellView => (c.date === blockedDate ? { cls: "blocked", content: <span className="small">신청 불가</span> } : {});
  return (
    <>
      <section className="accrual-hero stack">
        <svg className="illustration" viewBox="0 0 160 90" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <rect x="50" y="22" width="60" height="50" rx="7" />
          <path d="M50 38h60M64 16v12m32-12v12M70 57h20m-10-10v20M31 42v12m-6-6h12m90 1v12m-6-6h12" />
        </svg>
        <h1>아직 쓸 수 없는 연차예요</h1>
        <p>
          입사일 {dateFull(hire).replace(/ .요일$/, "")} · 입사 1년 미만
        </p>
        <p>
          다음 연차는 매달 입사일({+hire.slice(8, 10)}일)에 1.00일씩 생깁니다.{next ? ` 다음 발생일은 ${dateFull(next).replace(/ .요일$/, "")}입니다` : ""}
        </p>
      </section>
      <section className="card stack accrual">
        <div className="between">
          <h2>월별 연차 발생</h2>
          <span className="muted">
            발생 {fmt(accrued)} · 사용 {fmt(used)} · 잔여 {fmt(left)}
          </span>
        </div>
        <ol>
          {shown.map((d) => (
            <li key={d}>
              <span className="small muted">{d.slice(0, 4)}년</span>
              <strong>
                {+d.slice(5, 7)}월 {+d.slice(8, 10)}일
              </strong>
              <span>+1.00일</span>
            </li>
          ))}
          {next ? (
            <li className="next-accrual">
              <span className="small muted">{next.slice(0, 4)}년</span>
              <strong>
                {+next.slice(5, 7)}월 {+next.slice(8, 10)}일
              </strong>
              <span>발생 예정</span>
            </li>
          ) : null}
        </ol>
      </section>
      <section className="card stack blocked-calendar">
        <Calendar year={ym[0]} month={ym[1]} onMonth={onMonth} today={data.asOf} holidays={holidayMap(data)} cellFor={cell} select />
        <div className="between">
          <p className="warning">
            {dateShort(blockedDate)} 신청 불가 · 사용할 수 있는 연차 {fmt(left)}
          </p>
        </div>
      </section>
    </>
  );
}

/* ===== 05 겹치는 휴가 ===== */
export function ConflictView({ existing, kind, startOn, endOn, cost, before }: { existing: MyLeave; kind: AnnualKind; startOn: string; endOn: string; cost: number; before: number }) {
  const overlapDay = existing.startOn > startOn ? existing.startOn : startOn;
  return (
    <>
      <Steps at={1} />
      <Title h="이미 연차가 있는 날짜예요" p="겹친 날짜를 확인하고 다른 날짜를 골라 주세요." />
      <div className="notice warn">
        <Icon name="warn" />
        <strong>{dateFull(overlapDay)}에 두 연차가 겹칩니다.</strong>
      </div>
      <div className="grid comparison">
        <article className="card stack">
          <span className="badge good">기존 · 확정됨</span>
          <h2>{KIND_TEXT[existing.type]}</h2>
          <p>{rangeFull(existing.startOn, existing.endOn)}</p>
          <strong className="big">{fmt(existing.days)}</strong>
        </article>
        <article className="card stack conflict-request">
          <span className="badge warn">이번 신청 · 날짜 변경 필요</span>
          <h2>{KIND_TEXT[kind]}</h2>
          <p>{rangeFull(startOn, kind === "annual" ? endOn : startOn)}</p>
          <strong className="big">{fmt(cost)}</strong>
        </article>
      </div>
      <section className="card stack">
        <h3>날짜가 겹치지 않을 때의 연차 잔여</h3>
        <Facts rows={[["현재 남은 연차", fmt(before)], ["이번 신청", fmt(cost)], ["신청 뒤 남는 일수", fmt(before - cost)]]} />
      </section>
    </>
  );
}

/* ===== 06 확인 ===== */
/* ===== 마이너스 연차: 급여 공제 동의 ===== */
export function MinusView({ kind, startOn, endOn, before, balanceYear, balanceReason, cumulativeNegativeDays, minusDays, agreed, onAgree }: { kind: AnnualKind; startOn: string; endOn: string; before: number; balanceYear: string; balanceReason?: string; cumulativeNegativeDays: number; minusDays: number; agreed: boolean; onAgree: (v: boolean) => void }) {
  return (
    <>
      <Steps at={2} minus />
      <Title h="남은 연차가 부족해요" p="급여 공제에 동의해 신청한 뒤 대표이사가 승인하면 확정됩니다." />
      <div className="grid split">
        <section className="card stack balance-card">
          <div className="between">
            <h2>신청 일수 계산</h2>
            <span className="badge warn">잔여 부족</span>
          </div>
          <div className="details stack">
            <div className="between">
              <strong>{rangeFull(startOn, kind === "annual" ? endOn : startOn)}</strong>
              <span className="badge tint">{KIND_TEXT[kind]}</span>
            </div>
          </div>
          <Facts rows={[
            [`현재 남은 연차 (${balanceYear}년 기준)`, fmt(before)],
            ["이번 신청으로 늘어나는 마이너스", fmt(minusDays)],
            ["신청 뒤 누적 마이너스", fmt(cumulativeNegativeDays)],
            ...(balanceReason ? [["잔여 산정 이유", balanceReason] as [string, string]] : [])
          ]} />
        </section>
        <div className="card stack">
          <h2>급여 공제 동의</h2>
          <div className="notice warn">
            <Icon name="warn" />
            <div>
              <strong>이번 신청으로 늘어나는 마이너스는 급여에서 공제합니다</strong>
              <p>공제 대상은 부족한 {fmt(minusDays)}입니다.</p>
            </div>
          </div>
          <label className="details row">
            <input type="checkbox" className="consent-box" checked={agreed} onChange={(e) => onAgree(e.target.checked)} /> 이번 신청으로 늘어나는 마이너스의 급여 공제에 동의합니다.
          </label>
          <div className="stack">
            <p className="small muted" aria-live="polite">
              {agreed ? "동의한 시각이 기록됩니다." : "동의란에 체크해 주세요."}
            </p>
          </div>
        </div>
      </div>
    </>
  );
}

export function ConfirmView({ data, kind, startOn, endOn, cost, span, before, excluded, error, editing, balanceYear, balanceReason, cumulativeNegativeDays, minusDays = 0 }: { data: AnnualOverview; kind: AnnualKind; startOn: string; endOn: string; cost: number; span: number; before: number; excluded: string; error: string | null; editing: boolean; balanceYear: string; balanceReason?: string; cumulativeNegativeDays: number; minusDays?: number }) {
  return (
    <>
      <Steps at={minusDays > 0 ? 3 : 2} minus={minusDays > 0} />
      <Title h={editing ? "수정 내용을 확인해 주세요" : "신청 내용을 확인해 주세요"} p={minusDays > 0 ? "연차 날짜와 급여 공제 대상 일수를 확인해 주세요." : "연차 날짜와 차감 일수를 확인하세요."} />
      <div className="grid confirm-layout">
        <section className="card stack receipt">
          <div className="row">
            <Mark name="calendar" />
            <div>
              <h2>{editing ? "내 수정 영수증" : "내 신청 영수증"}</h2>
              <p className="muted">
                {data.me.name}
                {data.me.dept ? ` · ${data.me.dept}` : ""}
              </p>
            </div>
          </div>
          <Facts rows={[["사용 날짜", rangeFull(startOn, kind === "annual" ? endOn : startOn)], ["연차 종류", KIND_TEXT[kind]], ["사용 일수", fmt(cost)], ...(minusDays > 0 ? ([["이번 신청으로 늘어나는 마이너스", <span key="m" className="warning">{fmt(minusDays)}</span>], ["신청 뒤 누적 마이너스", fmt(cumulativeNegativeDays)]] as [string, ReactNode][]) : [])]} />
          <div className="rule">
            <Facts rows={[[`현재 남은 연차 (${balanceYear}년 기준)`, fmt(before)], ...(balanceReason ? [["잔여 산정 이유", balanceReason] as [string, string]] : []), ...(minusDays === 0 && startOn.startsWith(balanceYear) && endOn.startsWith(balanceYear) ? [["신청 뒤 남는 일수", fmt(before - cost)] as [string, string]] : [])]} />
          </div>
          {error ? <p className="warning">{error}</p> : null}
        </section>
        <aside className="confirm-flow stack">
          <h2>{editing ? "승인 없이 바로 반영됩니다" : minusDays > 0 ? "대표이사 승인 뒤 확정됩니다" : "승인 없이 바로 확정됩니다"}</h2>
          <ol className="flow">
            {!editing && minusDays > 0 ? (
              <li>
                <Mark name="check" />
                <div>
                  <h3>대표이사 승인</h3>
                  <p className="muted">대표이사가 신청 내용과 급여 공제 동의를 확인합니다.</p>
                </div>
              </li>
            ) : null}
            <li>
              <Mark name="check" />
              <div>
                <h3>연차 확정</h3>
                <p className="muted">신청한 날짜와 차감 일수가 확정됩니다.</p>
              </div>
            </li>
            <li>
              <Mark name="calendar" />
              <div>
                <h3>노션 통합 캘린더 등록</h3>
                <p className="muted">확정된 일정이 통합 캘린더에 표시됩니다.</p>
              </div>
            </li>
            <li>
              <Mark name="mail" />
              <div>
                <h3>본인 확인 메일</h3>
                <p className="muted">신청 내역과 남은 연차를 메일로 받습니다.</p>
              </div>
            </li>
          </ol>
        </aside>
      </div>
      {kind === "annual" ? (
        <section className="card stack range-example">
          <div className="between">
            <div>
              <h2>기간 일수 계산</h2>
              <p className="muted">{rangeFull(startOn, endOn)}</p>
            </div>
          </div>
          <div className="range-math">
            <div>
              <span>전체 기간</span>
              <strong>{fmt(span)}</strong>
            </div>
            <div>
              <span>제외 · {excluded}</span>
              <strong>−{fmt(span - cost)}</strong>
            </div>
            <div>
              <span>연차 차감</span>
              <strong>{fmt(cost)}</strong>
            </div>
          </div>
        </section>
      ) : null}
    </>
  );
}

/* ===== 07 완료 ===== */
export function DoneView({ kind, startOn, endOn, cost, before, notion, mail, editing, id, minusDays = 0, cumulativeNegativeDays = minusDays + Math.max(0, -before), balanceYear = startOn.slice(0, 4) }: { kind: AnnualKind; startOn: string; endOn: string; cost: number; before: number; notion: "created" | "skipped" | "failed"; mail: "sent" | "off"; editing: boolean; id: string; minusDays?: number; cumulativeNegativeDays?: number; balanceYear?: string }) {
  return (
    <>
      <section className="done-hero">
        <Mark name="check" tone="good" />
        <div className="title">
          <div>
            <h1>{editing ? "연차 수정이 확정됐어요" : kind === "annual" ? "연차 신청이 확정됐어요" : "반차 신청이 확정됐어요"}</h1>
          </div>
        </div>
      </section>
      <section className="card stack completion">
        <h2>처리 내역</h2>
        <ol className="flow complete">
          <li>
            <Mark name="check" tone="good" />
            <div>
              <h3>연차 확정</h3>
              <span className="success small">확정됨</span>
            </div>
          </li>
          <li>
            <Mark name="calendar" tone={notion === "created" ? "good" : "warn"} />
            <div>
              <h3>노션 통합 캘린더 등록</h3>
              <span className={`${notion === "created" ? "success" : "warning"} small`}>{notion === "created" ? (minusDays > 0 ? "연차·반차로 등록, 마이너스 표시 없음" : "등록됨") : notion === "failed" ? "노션 등록에 실패했습니다. 대표에게 알려 주세요." : "노션 등록은 오픈 뒤"}</span>
            </div>
          </li>
          <li>
            <Mark name="mail" tone={mail === "sent" ? "good" : "warn"} />
            <div>
              <h3>본인 확인 메일</h3>
              <span className={`${mail === "sent" ? "success" : "warning"} small`}>
                <Link className="text-link" href={minusDays > 0 ? `/leave/annual/mail-preview?kind=minus&id=${id}` : `/leave/annual/mail?${new URLSearchParams({ id, notion })}`}>
                  {mail === "sent" ? "발송됨 · 메일 보기" : "연차대장 오픈 뒤 발송 · 메일 미리보기"}
                </Link>
              </span>
            </div>
          </li>
        </ol>
      </section>
      <section className="completion-summary">
        <div className="stack">
          <h2>확정된 연차</h2>
          <Facts rows={[["사용 날짜", rangeFull(startOn, kind === "annual" ? endOn : startOn)], ["연차 종류", KIND_TEXT[kind]], ["사용 일수", fmt(cost)], ...(minusDays > 0 ? ([["이번 신청으로 늘어나는 마이너스", <span key="m" className="warning">{fmt(minusDays)}</span>], ["신청 뒤 누적 마이너스", fmt(cumulativeNegativeDays)]] as [string, ReactNode][]) : [])]} />
        </div>
        <div className="stack">
          <h2>연차 잔여</h2>
          <div className="rule">
            <Facts rows={minusDays > 0 ? [[`현재 남은 연차 (${balanceYear}년 기준)`, fmt(before)], ["이번에 사용한 연차", fmt(cost)]] : [["현재 남은 연차", fmt(before)], ["신청 뒤 남는 일수", fmt(before - cost)]]} />
          </div>
        </div>
      </section>
      <div className="actions ledger-result-actions">
        <Link className="btn alt" href="/leave/annual">
          전사 연차대장
        </Link>
        <Link className="btn" href="/leave/annual/history">
          내 내역 보기
        </Link>
      </div>
    </>
  );
}

/* ===== 08 본인 확인 메일 ===== */
export function MailView({ name, leave, remaining, notion }: { name: string; leave: MyLeave; remaining: number; notion?: "created" | "skipped" | "failed" }) {
  const notionMessage = notion === "created" ? "연차 일정은 노션 통합 캘린더에 등록되었습니다."
    : notion === "skipped" ? "노션 등록은 오픈 뒤"
      : notion === "failed" ? "노션 등록에 실패했습니다. 대표에게 알려 주세요." : null;
  return (
    <>
      <header className="mail-toolbar">
        <Icon name="mail" />
        <strong>사내 메일</strong>
        <span>{name}</span>
      </header>
      <main className="mail-workspace">
        <aside className="mail-inbox">
          <h1>받은메일함</h1>
          <div className="mail-selected" aria-current="true">
            <div className="between">
              <strong>연차대장</strong>
              <time>미리보기</time>
            </div>
            <p>연차 신청이 확정되었습니다</p>
          </div>
        </aside>
        <article className="mail-open">
          <header>
            <h2>연차 신청이 확정되었습니다</h2>
            <div className="between">
              <div>
                <p>
                  <strong>보낸 사람</strong> 아폴론이머시브웍스 연차대장
                </p>
                <p>
                  <strong>받는 사람</strong> {name}
                </p>
              </div>
            </div>
          </header>
          <div className="stack mail-letter">
            <p>
              {name}님, 안녕하세요.
              <br />
              신청하신 연차가 확정되어 안내드립니다.
            </p>
            <div className="details stack">
              <Facts rows={[["사용 날짜", rangeFull(leave.startOn, leave.endOn)], ["연차 종류", KIND_TEXT[leave.type]], ["사용 일수", fmt(leave.days)]]} />
              <div className="rule">
                <Facts rows={[["현재 남은 연차", fmt(remaining + leave.days)], ["신청 뒤 남는 일수", fmt(remaining)]]} />
              </div>
            </div>
            {notionMessage && <p>{notionMessage}</p>}
            <p className="muted small rule">아폴론이머시브웍스 · 사내 허브</p>
            <div>
              <Link className="btn alt" href={"/leave/annual/history?" + new URLSearchParams({ id: leave.id })}>
                내 연차 내역 보기
              </Link>
            </div>
          </div>
        </article>
      </main>
    </>
  );
}

/* ===== 09 미래 내역 / 11 지난 내역 / 12 요청 보냄 ===== */
function HistoryTabs({ tab, onTab }: { tab: "future" | "past"; onTab: (t: "future" | "past") => void }) {
  return (
    <nav className="history-tabs" aria-label="연차 내역">
      <a href="#future" aria-current={tab === "future" ? "page" : undefined} onClick={(e) => (e.preventDefault(), onTab("future"))}>
        예정된 연차
      </a>
      <a href="#past" aria-current={tab === "past" ? "page" : undefined} onClick={(e) => (e.preventDefault(), onTab("past"))}>
        지난 연차
      </a>
    </nav>
  );
}
const DateBlock = ({ d }: { d: string }) => (
  <div className="history-date">
    <span className="small muted">{d.slice(0, 4)}년</span>
    <strong>
      {+d.slice(5, 7)}월 {+d.slice(8, 10)}일
    </strong>
  </div>
);
function PastList({ items, onRequest, highlight }: { items: MyLeave[]; onRequest?: (m: MyLeave) => void; highlight?: string | null }) {
  return (
    <ol className="history-list past-list">
      {items.map((m) => (
        <li key={m.id} className={`history-entry ${highlight === m.id ? "request-highlight" : ""}`}>
          <DateBlock d={m.startOn} />
          <article className="history-event">
            <div>
              <div className="row">
                <h2>{KIND_TEXT[m.type]}</h2>
                <span className="badge warn">
                  <Icon name="lock" />
                  잠김
                </span>
              </div>
              <p>{rangeFull(m.startOn, m.endOn)}</p>
              <strong>{fmt(m.days)}</strong>
              {m.requestReason ? <p className="private-reason">신청 사유 {m.requestReason}</p> : null}
            </div>
            <div className="actions">
              {m.changeRequested ? (
                <span className="badge good">요청됨</span>
              ) : onRequest ? (
                <button className="btn alt" type="button" onClick={() => onRequest(m)}>
                  대표에게 요청
                </button>
              ) : null}
            </div>
          </article>
        </li>
      ))}
    </ol>
  );
}
export function HistoryView({ data, showEmpty, tab, onTab, toast, onCancel, onRequest, sent, onSentBack }: { data: AnnualOverview; showEmpty: boolean; tab: "future" | "past"; onTab: (t: "future" | "past") => void; toast: string | null; onCancel: (m: MyLeave) => void; onRequest: (m: MyLeave) => void; sent: string | null; onSentBack: () => void }) {
  const future = data.mine.filter((m) => m.startOn >= data.asOf);
  const past = data.mine.filter((m) => m.startOn < data.asOf).reverse();
  if (sent) {
    return (
      <>
        <Title h="대표에게 요청을 보냈어요" />
        <section className="request-status">
          <Mark name="mail" tone="good" />
          <div className="stack">
            <span className="badge good">요청됨</span>
            <h2>대표에게 메일이 갔습니다</h2>
            <Link className="text-link" href="/leave/annual/mail-preview?kind=change">메일 미리보기</Link>
            <p>대표가 요청을 처리하면 알려 드립니다.</p>
          </div>
        </section>
        <section className="request-history stack">
          <div className="between">
            <h2>지난 연차 기록</h2>
            <button className="btn alt" type="button" onClick={onSentBack}>
              지난 내역으로 돌아가기
            </button>
          </div>
          <PastList items={past} highlight={sent} />
        </section>
      </>
    );
  }
  return (
    <>
      <Title h="내 내역" p={[data.me.name, [data.me.dept, data.me.position].filter(Boolean).join(" ")].filter(Boolean).join(" · ")} />
      <HistoryTabs tab={tab} onTab={onTab} />
      {tab === "future" ? (
        <>
          {toast ? (
            <p className="toast" role="status">
              {toast}
            </p>
          ) : null}
          {data.pending.length > 0 ? (
            <ol className="history-list">
              {data.pending.map((m) => (
                <li key={m.id} className="history-entry">
                  <DateBlock d={m.startOn} />
                  <article className="history-event">
                    <div>
                      <div className="row">
                        <h2>{KIND_TEXT[m.type]}</h2>
                        <span className={m.status === "requested" ? "badge tint" : "badge warn"}>{m.status === "requested" ? "대표 승인 대기" : m.status === "cancelled" ? "취소됨" : "반려됨"}</span>
                      </div>
                      <p>{rangeFull(m.startOn, m.endOn)}</p>
                      <strong>{fmt(m.days)}</strong>
                      {m.requestReason ? <p className="private-reason">신청 사유 {m.requestReason}</p> : null}
                      {m.status === "rejected" && m.note ? <p className="muted small">반려 사유: {m.note}</p> : null}
                    </div>
                  </article>
                </li>
              ))}
            </ol>
          ) : null}
          {future.length > 0 ? (
            <ol className="history-list">
              {future.map((m) => (
                <li key={m.id} className="history-entry">
                  <DateBlock d={m.startOn} />
                  <article className="history-event">
                    <div>
                      <div className="row">
                        <h2>{KIND_TEXT[m.type]}</h2>
                        <span className="badge good">확정됨</span>
                      </div>
                      <p>{rangeFull(m.startOn, m.endOn)}</p>
                      <strong>{fmt(m.days)}</strong>
                      {m.requestReason ? <p className="private-reason">신청 사유 {m.requestReason}</p> : null}
                    </div>
                    <div className="actions">
                      {m.type === "birthday_half" ? null : (
                        <Link className="btn alt" href={`/leave/annual/new?edit=${m.id}`}>
                          수정
                        </Link>
                      )}
                      <button className="btn danger-outline" type="button" onClick={() => onCancel(m)}>
                        취소
                      </button>
                    </div>
                  </article>
                </li>
              ))}
            </ol>
          ) : showEmpty && data.pending.length === 0 ? <p className="card muted">예정된 연차가 없습니다.</p> : null}
        </>
      ) : (
        <>
          {past.length > 0 ? <PastList items={past} onRequest={onRequest} /> : showEmpty ? <p className="card muted" style={{ marginTop: 16 }}>지난 연차가 없습니다.</p> : null}
        </>
      )}
    </>
  );
}

/* ===== 10 취소 확인 (창) ===== */
export function CancelDialog({ target, busy, onKeep, onConfirm }: { target: MyLeave | null; busy: boolean; onKeep: () => void; onConfirm: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (target && !d.open) d.showModal();
    if (!target && d.open) d.close();
  }, [target]);
  return (
    <dialog ref={ref} className="card cancel-dialog" aria-labelledby="cancel-title" onClose={onKeep}>
      {target ? (
        <div className="stack">
          <Mark name="warn" tone="warn" />
          <h2 id="cancel-title">연차를 취소할까요?</h2>
          <div className="details">
            <strong>
              {KIND_TEXT[target.type]} · {fmt(target.days)}
            </strong>
            <p>{rangeFull(target.startOn, target.endOn)}</p>
          </div>
          <p>
            취소하면 차감 일수가 잔여 연차에 돌아옵니다.
            <br />
            <strong>취소는 되돌릴 수 없습니다.</strong>
          </p>
          <div className="actions">
            <button className="btn alt" type="button" onClick={onKeep} disabled={busy}>
              그대로 두기
            </button>
            <button className="btn danger" type="button" onClick={onConfirm} disabled={busy}>
              {busy ? "취소하는 중" : "취소하기"}
            </button>
          </div>
        </div>
      ) : null}
    </dialog>
  );
}

/* ===== 09 입사 1년 미만 · 당겨쓰기 막힘 ===== */
export function ShortView({ kind, startOn, endOn, cost, left }: { kind: AnnualKind; startOn: string; endOn: string; cost: number; left: number;  }) {
  const avail = Math.max(0, Math.round(left * 100) / 100);
  const lack = Math.max(0, Math.round((cost - avail) * 100) / 100);
  return (
    <>
      <Steps at={1} />
      <Title h="남은 연차가 부족해요" p="남은 연차 안에서 신청 날짜를 다시 골라 주세요." />
      <div className="grid split">
        <section className="card stack">
          <div className="between">
            <h2>신청 일수 계산</h2>
            <span className="badge warn">잔여 부족</span>
          </div>
          <div className="details between">
            <strong>{rangeFull(startOn, endOn)}</strong>
            <span className="badge tint">{KIND_TEXT[kind === "annual" ? "annual" : kind === "half_am" ? "half_am" : "half_pm"]}</span>
          </div>
          <div className="grid columns">
            <div className="details stack">
              <span className="muted">남은 연차</span>
              <div className="big num">{avail.toFixed(2)}<small>일</small></div>
            </div>
            <div className="details stack">
              <span className="muted">신청 일수</span>
              <div className="big num">{cost.toFixed(2)}<small>일</small></div>
            </div>
            <div className="details stack warn">
              <span className="muted">부족 일수</span>
              <div className="big num">{lack.toFixed(2)}<small>일</small></div>
            </div>
          </div>
        </section>
        <aside className="card stack">
          <h2>신청 가능 범위</h2>
          <div className="notice warn">
            <Icon name="warn" />
            <strong>입사 1년 미만은 마이너스 연차를 신청할 수 없어요</strong>
          </div>
          <div className="between details">
            <strong>신청 가능한 최대 일수</strong>
            <span className="accent">{fmt(avail)}</span>
          </div>
        </aside>
      </div>
    </>
  );
}
