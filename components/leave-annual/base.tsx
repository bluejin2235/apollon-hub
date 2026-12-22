"use client";

import { fetchReadJson, fetchWithTimeout } from "@/components/leave-annual/fetch-timeout";
// 연차대장 공통 부품 (시안: UI설계/01_연차반차/00_디자인시스템). 스타일은 app/leave/annual/leave-ui.css (.lv 안에서만 적용).
import Link from "next/link";
import { supabase } from "@/lib/supabase/client";
import { canAccessLeave } from "@/lib/leave/preview";
import { MobileSubNav } from "@/components/portal/MobileSubNav";
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { WEEK, dateFull, fmt, monthGrid, type AnnualOverview, type AnnualTeam, type CalCell } from "@/lib/leave/annual";

/* ---------- 아이콘 (시안과 같은 선 아이콘) ---------- */
const P = {
  overview: <path d="M4 4h6v6H4z M14 4h6v6h-6z M4 14h6v6H4z M14 14h6v6h-6z" />,
  plus: <path d="M12 5v14M5 12h14" />,
  list: <path d="M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01" />,
  calendar: <path d="M4 6h16v14H4zM8 3v6m8-6v6M4 11h16" />,
  check: <path d="m5 12 4 4L19 6" />,
  right: <path d="m10 6 6 6-6 6" />,
  left: <path d="m14 6-6 6 6 6" />,
  info: <path d="M12 11v5m0-8h.01M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20Z" />,
  warn: <path d="M12 4 3 20h18L12 4Zm0 6v5m0 3h.01" />,
  mail: <path d="M3 5h18v14H3zM3 6l9 7 9-7" />,
  lock: (
    <>
      <rect x="5" y="10" width="14" height="10" rx="2" />
      <path d="M8 10V7a4 4 0 0 1 8 0v3" />
    </>
  ),
  more: <path d="M4 12h16M4 6h16M4 18h16" />,
  inbox: <path d="M4 13 6 5h12l2 8M4 13v6h16v-6M4 13h4l1 2h6l1-2h4" />,
  file: <path d="M7 3h7l4 4v14H7zM14 3v5h4M10 13h5M10 17h5" />,
  pencil: <path d="m14 6 4 4M4 20l4-.8L20 7l-4-4L4 15z" />,
  trash: <path d="M4 7h16M10 11v6m4-6v6M6 7l1 13h10l1-13M9 7V4h6v3" />
};
export type IconName = keyof typeof P;
export function Icon({ name }: { name: IconName }) {
  return (
    <svg className="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {P[name]}
    </svg>
  );
}
export function Mark({ name, tone }: { name: IconName; tone?: "good" | "warn" }) {
  return (
    <span className={`mark ${tone ?? ""}`}>
      <Icon name={name} />
    </span>
  );
}

export const Title = ({ h, p, right }: { h: string; p?: string; right?: ReactNode }) => (
  <div className="title">
    <div>
      <h1>{h}</h1>
      {p ? <p className="muted">{p}</p> : null}
    </div>
    {right}
  </div>
);

export function LeaveApplyButton({ remaining, href = "/leave/annual/new", className = "btn" }: {
  remaining?: number | null;
  href?: string;
  className?: string;
}) {
  return (
    <Link className={className} href={href}>
      <Icon name="plus" />
      <span>연차 신청{remaining != null && <> <span className="max-sm:text-xs">(남은 연차 {fmt(remaining)})</span></>}</span>
    </Link>
  );
}

/* ---------- 자료 (한 번 불러 모든 화면이 나눠 쓴다) ---------- */
type AnnualData = AnnualOverview & { historyLegacy?: import("@/lib/leave/legacy").LegacyResponse | null };

type Ctx = {
  data: AnnualData | null;
  error: string | null;
  reload: (keepCurrentOnError?: boolean) => Promise<void>;
  team: AnnualTeam | null;
  teamError: boolean;
  retryTeam: () => void;
  crumb: string;
  setCrumb: (c: string) => void;
};
const AnnualCtx = createContext<Ctx | null>(null);
export const useAnnual = (): Ctx => {
  const c = useContext(AnnualCtx);
  if (!c) throw new Error("AnnualProvider 밖에서 쓸 수 없습니다");
  return c;
};
/** 화면 위쪽 이동 경로 글자 */
export function useCrumb(text: string) {
  const { setCrumb } = useAnnual();
  useEffect(() => setCrumb(text), [setCrumb, text]);
}

export function AnnualProvider({ children, preset, loadTeam, loadHistory, loadApplication }: { children: (ctx: Ctx) => ReactNode; preset?: AnnualOverview; loadTeam?: boolean; loadHistory?: boolean; loadApplication?: boolean }) {
  const [data, setData] = useState<AnnualData | null>(preset ?? null);
  const [error, setError] = useState<string | null>(null);
  const [crumb, setCrumb] = useState("");
  const requestId = useRef(0);
  const [team, setTeam] = useState<AnnualTeam | null>(null);
  const [teamError, setTeamError] = useState(false);
  const [teamAttempt, setTeamAttempt] = useState(0);
  const reload = async (keepCurrentOnError = false) => {
    if (preset) return;
    const id = ++requestId.current;
    setError(null);
    try {
      const { status, result } = await fetchWithTimeout("/api/leave/annual/overview?scope=" + (loadHistory ? "history" : "personal"), { credentials: "same-origin" }, async (res) => {
        if (res.status === 403) return { status: res.status, result: null };
        if (!res.ok) throw new Error();
        return { status: res.status, result: await res.json() as AnnualData };
      });
      if (status === 403) {
        if (!keepCurrentOnError && id === requestId.current) setError("이 화면을 볼 수 있는 계정이 아닙니다.");
        return;
      }
      if (id !== requestId.current) return;
      setData(result);
      setError(null);
    } catch {
      if (!keepCurrentOnError && id === requestId.current) setError("내 연차 자료를 불러오지 못했습니다.");
    }
  };
  useEffect(() => {
    void reload();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loadHistory, loadApplication]);
  useEffect(() => {
    if (!loadTeam) return;
    const controller = new AbortController();
    void (async () => {
      try {
        const result = await fetchReadJson<AnnualTeam>("/api/leave/annual/overview?scope=team", { signal: controller.signal });
        if (controller.signal.aborted) return;
        setTeam(result);
        setTeamError(false);
      } catch {
        if (controller.signal.aborted) return;
        setTeam(null);
        setTeamError(true);
      }
    })();
    return () => controller.abort();
  }, [loadTeam, teamAttempt]);
  const retryTeam = () => {
    setTeamError(false);
    setTeamAttempt((attempt) => attempt + 1);
  };
  const ctx: Ctx = { data, error, reload, team, teamError, retryTeam, crumb, setCrumb };
  return <AnnualCtx.Provider value={ctx}>{children(ctx)}</AnnualCtx.Provider>;
}

/* ---------- 껍데기: 왼쪽 메뉴 + 위 줄 + 본문 ---------- */
export type NavKey = "overview" | "new" | "history" | "inbox" | "rules";
export function Shell({ active, data, crumb, children }: { active: NavKey | null; data: AnnualOverview | null; crumb: string; children: ReactNode }) {
  const [menuVisit, setMenuVisit] = useState(0);
  const resetMenu = () => setMenuVisit((visit) => visit + 1);
  const [inboxCount, setInboxCount] = useState(0);
  // 대표 관리 메뉴: 대표 화면(/leave/admin)과 같은 기준(운영 기준 허용 메일)으로만 보인다. 실제 접근은 서버가 다시 막는다.
  const [showAdmin, setShowAdmin] = useState(false);
  useEffect(() => {
    let alive = true;
    void supabase.auth.getSession().then(({ data }) => {
      if (alive) setShowAdmin(canAccessLeave({ email: data.session?.user?.email }, "production"));
    }).catch(() => undefined);
    return () => { alive = false; };
  }, []);
  useEffect(() => {
    if (window.location.pathname.startsWith("/leave-preview")) return;
    let controller: AbortController | undefined;
    const refresh = async () => {
      controller?.abort();
      const current = new AbortController();
      controller = current;
      const result = await fetchReadJson<{ count: number }>("/api/leave/admin/inbox?scope=count", { credentials: "same-origin", signal: current.signal, cache: "no-store" }).catch(() => null);
      if (!current.signal.aborted) setInboxCount(result?.count ?? 0);
    };
    void refresh();
    window.addEventListener("leave-inbox-updated", refresh);
    return () => {
      controller?.abort();
      window.removeEventListener("leave-inbox-updated", refresh);
    };
  }, [active]);
  return (
    <div className="shell">
      <MobileSubNav
        onNavigate={resetMenu}
        items={[
          { href: "/leave/annual", label: "전사 연차대장", icon: <Icon name="overview" /> },
          { href: "/leave/annual/new", label: "연차 신청", icon: <Icon name="plus" /> },
          { href: "/leave/annual/history", label: "내 연차", icon: <Icon name="list" /> },
          { href: "/leave/annual/inbox", label: inboxCount > 0 ? `메시지함 ${inboxCount}건` : "메시지함", icon: <Icon name="inbox" /> },
          { href: "/leave/annual/rules", label: "연차 규정", icon: <Icon name="file" /> },
          ...(showAdmin ? [{ href: "/leave/admin", label: "대표 관리", icon: <Icon name="check" /> }] : [])
        ]}
      />
      <aside className="side">
        <div className="brand">
          <i className="ti ti-calendar-event" aria-hidden="true" />
          <h2>연차대장</h2>
        </div>
        <nav className="nav" aria-label="연차대장">
          <Link href="/leave/annual" onNavigate={resetMenu} className={active === "overview" ? "active" : ""}>
            <Icon name="overview" />
            전사 연차대장
          </Link>
          <Link href="/leave/annual/new" onNavigate={resetMenu} className={active === "new" ? "active" : ""}>
            <Icon name="plus" />
            연차 신청
          </Link>
          <Link href="/leave/annual/history" onNavigate={resetMenu} className={active === "history" ? "active" : ""}>
            <Icon name="list" />내 연차
          </Link>
          <Link href="/leave/annual/inbox" onNavigate={resetMenu} className={active === "inbox" ? "active" : ""} aria-current={active === "inbox" ? "page" : undefined}>
            <Icon name="inbox" />
            메시지함
            {inboxCount > 0 ? <span className="badge tint">{inboxCount} 건</span> : null}
          </Link>
          <Link href="/leave/annual/rules" onNavigate={resetMenu} className={active === "rules" ? "active" : ""} aria-current={active === "rules" ? "page" : undefined}>
            <Icon name="file" />
            연차 규정
          </Link>
          {showAdmin ? (
            <Link href="/leave/admin" onNavigate={resetMenu}>
              <Icon name="check" />
              대표 관리
            </Link>
          ) : null}
        </nav>
      </aside>
      <div>
        <header className="top">
          <div>
            <Link className="text-link" href="/leave/annual" onNavigate={resetMenu}>연차대장</Link>
            {crumb ? <b> &gt; {crumb}</b> : null}
          </div>
          {data ? <span className="row muted small">
            <Icon name="calendar" />
            {dateFull(data.asOf)}
          </span> : null}
        </header>
        <main className="content" key={menuVisit}>{children}</main>
      </div>
    </div>
  );
}

export function ApplicationFooter({ onBack, onReset, onNext, form, disabled, busy, nextLabel = "다음" }: {
  onBack: () => void;
  onReset?: () => void;
  onNext?: () => void;
  form?: string;
  nextLabel?: string;
  disabled?: boolean;
  busy?: boolean;
}) {
  return <div className="application-footer">
    <button className="btn alt" type="button" onClick={onBack} disabled={busy}>이전</button>
    <div className="actions">
      <button className="btn alt" type="button" onClick={onReset} disabled={busy || !onReset}>종류 다시 고르기</button>
      <button className="btn" type={form ? "submit" : "button"} form={form} onClick={onNext} disabled={busy || disabled || (!form && !onNext)}>{busy ? "보내는 중" : nextLabel}</button>
    </div>
  </div>;
}

/* ---------- 달력 ---------- */
export type CellView = { cls?: string; content?: ReactNode; onClick?: () => void; pressed?: boolean; title?: string };
export function Calendar({
  year,
  month,
  onMonth,
  today,
  holidays,
  cellFor,
  minYear,
  select
}: {
  year: number;
  month: number;
  onMonth: (y: number, m: number) => void;
  today: string;
  holidays: Map<string, string | null>;
  cellFor: (c: CalCell, isHoliday: boolean) => CellView;
  minYear?: number;
  select?: boolean;
}) {
  const prev = month === 1 ? [year - 1, 12] : [year, month - 1];
  const next = month === 12 ? [year + 1, 1] : [year, month + 1];
  // 휴대폰 폭에서는 칸 안 공휴일 이름을 숨기고(낭독기용으로만 남김) 달력 바로 아래 한 줄로 모은다 (2. UI 디자인 12-23 검수표 §6).
  const monthKey = `${year}-${String(month).padStart(2, "0")}-`;
  const monthHolidays = [...holidays].filter(([date, label]) => label && date.startsWith(monthKey)).sort(([a], [b]) => a.localeCompare(b));
  return (
    <div>
      <div className="calhead between">
        <h2>
          {year}년 {month}월
        </h2>
        <span className="row">
          <button type="button" className="btn alt month-button" aria-label="이전 달" disabled={minYear != null && prev[0] < minYear} onClick={() => onMonth(prev[0], prev[1])}>
            <Icon name="left" />
          </button>
          <span className="badge">{+today.slice(5, 7)}월 {+today.slice(8, 10)}일 기준</span>
          <button type="button" className="btn alt month-button" aria-label="다음 달" onClick={() => onMonth(next[0], next[1])}>
            <Icon name="right" />
          </button>
        </span>
      </div>
      <div className="week">
        {WEEK.map((w) => (
          <span key={w}>{w}</span>
        ))}
      </div>
      <div className="days">
        {monthGrid(year, month).map((c) => {
          const isHol = holidays.has(c.date);
          const v = cellFor(c, isHol);
          const cls = ["day", select ? "selcal" : "", c.out ? "out" : "", !c.out && (c.weekend || isHol) ? "holiday" : "", !c.out && holidays.get(c.date) ? "named-holiday" : "", c.date === today ? "today" : "", v.cls ?? ""].filter(Boolean).join(" ");
          const holidayLabel = holidays.get(c.date);
          const holiday = holidayLabel ? <span className="small holiday-name">{holidayLabel}</span> : null;
          const inner = (
            <>
              {c.date === today ? <span className="date-row"><span className="date">{c.day}</span><span className="today-tag">오늘</span></span> : <span className="date">{c.day}</span>}
              {select && holiday}
              {v.content}
              {!select && holiday}
            </>
          );
          return v.onClick ? (
            <button key={c.date} type="button" className={cls} aria-pressed={v.pressed ?? false} onClick={v.onClick} title={v.title}>
              {inner}
            </button>
          ) : (
            <div key={c.date} className={cls} aria-disabled={select || undefined} title={v.title}>
              {inner}
            </div>
          );
        })}
      </div>
      {monthHolidays.length ? (
        <p className="holiday-month small" aria-hidden="true">이 달 공휴일 · {monthHolidays.map(([date, label]) => `${+date.slice(8, 10)}일 ${label}`).join(" · ")}</p>
      ) : null}
    </div>
  );
}
