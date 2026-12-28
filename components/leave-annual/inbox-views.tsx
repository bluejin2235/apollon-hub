"use client";

import { DepartureBadge } from "./departure-badge";

import { sickProgress } from "@/lib/leave/sick-progress";
import Link from "next/link";
import { isWeekend } from "@/lib/leave/rules";
import { useState, type ReactNode } from "react";
import { refreshDaysForHours } from "@/lib/leave/calc";
import { WEEKEND_RECOGNITION_NOTICE } from "./weekend-views";
import { Calendar, Icon, Mark, type CellView } from "./base";
import { canRequestChange } from "@/lib/leave/edit";
import { lockedEnd } from "@/lib/leave/in-progress-edit";
import { ANNUAL_KIND_LABEL, HALF_OF, annualChangeDays, isAnnualKind, kindForHalf, type AnnualKind } from "@/lib/leave/ongoing-change";
import { extendedHalf, canChangeHalf, CHANGE_HALF_LABEL, type ChangeHalf, type ChangeResult, type ChangeTarget } from "@/lib/leave/change-request";
import { dateFull, fmt, type AnnualOverview } from "@/lib/leave/annual";

const md = (d: string) => `${+d.slice(5, 7)}월 ${+d.slice(8, 10)}일`;
const mdw = (d: string) => dateFull(d).replace(/^\d+년 /, "");
const KIND: Record<string, string> = { annual: "연차", half_am: "오전 반차", half_pm: "오후 반차", sick_work: "업무상 병가", sick_other: "그 외 병가", menstrual: "보건 휴가", birthday_half: "생일 반차", congrats: "경조 휴가", weekend: "휴일 근무", health_am: "건강검진 반차", health_pm: "건강검진 반차" };

export type Person = { departed?: boolean; name: string; title: string };
export type BirthdayItem = Person & { id: string; startOn: string; days: number; reason: string };
export type CongratsItem = Person & { id: string; startOn: string; endOn: string; days: number; reason: string };
export type NegativeItem = CongratsItem & { leaveType: string; balance: import("@/lib/leave/ledger-db").AnnualRequestApproval | null };
export type SickItem = CongratsItem & { leaveType: string; hasCert: boolean; overLimit: boolean };
type WeekendStage = { stage?: "pre" | "first" | "final"; stageLabel?: string; approverName?: string; combinedReview?: boolean };
export type WeekendReqItem = Person & WeekendStage & { id: string; workOn: string; project: string; reason: string };
export type WeekendRepItem = Person & WeekendStage & { id: string; workOn: string; project: string; hours: number | null; note: string; workPlace?: string | null; refreshDays: number | null; expiresOn: string | null };
export type ChangeItem = Person & { consentDays?: number; id: string; requestId: string; originalStatus: string; reason: string; requestedAt: string; leaveType: string; startOn: string; endOn: string; days: number; portion?: ChangeHalf } & ChangeTarget;
export type InboxData = { negative: NegativeItem[]; birthday: BirthdayItem[]; sick: SickItem[]; congrats: CongratsItem[]; weekendRequest: WeekendReqItem[]; weekendReport: WeekendRepItem[]; changes: ChangeItem[] };
export const WEEKEND_TABS = ["weekendRequest", "weekendReport"] as const;
export type InboxTab = Exclude<keyof InboxData, "congrats">;
export const TAB_NAMES: Record<InboxTab, string> = { negative: "마이너스 신청", birthday: "기존 생일 반차 신청", sick: "병가", weekendRequest: "휴일 근무 사전", weekendReport: "휴일 근무 보고", changes: "수정 요청" };
export const TAB_ORDER: InboxTab[] = ["negative", "changes", "sick", "weekendRequest", "weekendReport", "birthday"];
export const countOf = (d: InboxData, t: InboxTab): number => d[t].length;

const Head = ({ h, p, right, onBack }: { h: string; p?: string; right?: ReactNode; onBack?: () => void }) => (
  <>
    {onBack ? (
      <button type="button" className="text-link back" onClick={onBack}>
        <Icon name="left" /> 메시지함 목록
      </button>
    ) : null}
    <div className="title">
      <div>
        <h1>{h}</h1>
        {p ? <p className="muted">{p}</p> : null}
      </div>
      {right}
    </div>
  </>
);
const Row = ({ k, v }: { k: string; v: ReactNode }) => (
  <div>
    <dt>{k}</dt>
    <dd className={k.includes("사유") ? "private-reason" : undefined}>{v}</dd>
  </div>
);
const who = (p: Person) => <>{p.name}{p.departed && <DepartureBadge />}{p.title && " · " + p.title}</>;

/* ===== 01 목록 ===== */
export function InboxListView({ data, today, weekendOnly = false, loadFailed, onRetry, tab, onTab, onOpen }: { data: InboxData; today: string; weekendOnly?: boolean; loadFailed: boolean; onRetry: () => void; tab: InboxTab; onTab: (t: InboxTab) => void; onOpen: (id: string) => void }) {
  if (loadFailed) {
    return (
      <>
        <Head h="메시지함" p="연차대장에 들어온 승인 요청을 확인하고 처리하세요." />
        <div className="card row ledger-controls"><p role="alert">메시지함을 불러오지 못했습니다.</p><button type="button" className="btn alt" onClick={onRetry}>다시 불러오기</button></div>
      </>
    );
  }
  const tabs = weekendOnly ? WEEKEND_TABS : TAB_ORDER;
  const total = tabs.reduce((a, t) => a + countOf(data, t), 0);
  if (weekendOnly && total === 0) {
    return <><Head h="메시지함" /><p className="card muted">처리할 메시지가 없습니다</p></>;
  }
  const sickRows = data.sick.map((item) => ({ item, progress: sickProgress(item, today) }));
  const noCert = sickRows.filter(({ progress }) => progress.tone === "warn").length;
  const upcoming = sickRows.filter(({ progress }) => progress.at === 0).length;
  const rows: { id: string; p: Person; date: string; core: string; badge: string; warn?: boolean; overLimit?: boolean }[] =
    tab === "negative"
      ? data.negative.map((r) => ({ id: r.id, p: r, date: r.startOn === r.endOn ? mdw(r.startOn) : `${md(r.startOn)} ~ ${md(r.endOn)}`, core: `${KIND[r.leaveType]} · ${fmt(r.days)}`, badge: "대표 승인 대기" }))
      : tab === "birthday"
      ? data.birthday.map((r) => ({ id: r.id, p: r, date: mdw(r.startOn), core: `오후 반차 · ${fmt(r.days)}`, badge: "대표 승인 대기" }))
      : tab === "sick"
        ? sickRows.map(({ item: r, progress }) => ({ id: r.id, p: r, date: r.startOn === r.endOn ? mdw(r.startOn) : `${md(r.startOn)} ~ ${md(r.endOn)}`, core: `${KIND[r.leaveType] ?? "병가"} · ${fmt(r.days)}`, badge: progress.status, warn: progress.tone === "warn", overLimit: r.overLimit }))
        : tab === "weekendRequest"
          ? data.weekendRequest.map((r) => ({ id: r.id, p: r, date: mdw(r.workOn), core: r.project || "프로젝트 없음", badge: [r.stageLabel ?? "사전 승인 대기", r.approverName].filter(Boolean).join(" · ") }))
          : tab === "weekendReport"
            ? data.weekendReport.map((r) => ({ id: r.id, p: r, date: mdw(r.workOn), core: `${r.project} · 보고 ${r.hours ?? 0}시간`, badge: [r.stageLabel ?? "최종 승인 대기", r.approverName].filter(Boolean).join(" · ") }))
            : data.changes.map((r) => ({ id: r.id, p: r, date: r.startOn ? mdw(r.startOn) : "", core: r.leaveType === "weekend" ? "휴일 근무" : `${KIND[r.leaveType] ?? "연차"} · ${fmt(r.days)}`, badge: "대표 승인 대기" }));
  return (
    <>
      <Head h="메시지함" p="연차대장에 들어온 승인 요청을 확인하고 처리하세요." right={weekendOnly ? null : <Link className="text-link" href="/leave/annual?kind=congrats">달력에서 경조 보기</Link>} />
      <div className="notice summary row">
        <Icon name="inbox" />
        <p>
          <strong>전체 대기 {total}건</strong> · 승인 대기 {total - noCert - upcoming}건{upcoming ? ` · 사용 예정·중 ${upcoming}건` : ""}{noCert ? ` · 사후 진단서 제출 대기 ${noCert}건` : ""}
        </p>
      </div>
      <nav className="history-tabs inbox-tabs" aria-label="메시지함 종류">
        {tabs.map((t) => (
          <button key={t} type="button" role="tab" aria-selected={tab === t} onClick={() => onTab(t)}>
            {TAB_NAMES[t]} <span className="badge">{countOf(data, t)}</span>
          </button>
        ))}
      </nav>
      {rows.length === 0 ? (
        <p className="card muted">처리할 요청이 없습니다.</p>
      ) : (
        <>
          <div className="queue-row queue-head small muted">
            <span>신청자</span>
            <span>날짜</span>
            <span>핵심 내용</span>
            <span>상태</span>
            <span />
          </div>
          <ul className="history-list">
            {rows.map((r) => (
              <li key={r.id} className="history-event queue-row">
                <div>
                  <strong>{r.p.name}{r.p.departed && <DepartureBadge />}</strong>
                  <p className="small muted">{r.p.title}</p>
                </div>
                <span>{r.date}</span>
                <span>{r.core}{r.overLimit ? <> <span className="badge warn">연 60일 초과</span></> : null}</span>
                <span className={`badge ${r.warn ? "warn" : "tint"}`}>{r.badge}</span>
                <button className="btn alt" type="button" onClick={() => onOpen(r.id)}>
                  처리하기
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
    </>
  );
}

/* ===== 승인·반려 공통 칸 ===== */
function DecideBox({ children, mail, note, onNote, busy, error, onApprove, onReject, approveLabel = "승인", approveDisabled = false }: { children?: ReactNode; mail: string; note: string; onNote: (v: string) => void; busy: boolean; error: string | null; onApprove: () => void; onReject: () => void; approveLabel?: string; approveDisabled?: boolean }) {
  return (
    <aside className="card stack">
      <h2>승인 처리</h2>
      {children}
      <div className="notice">
        <Icon name="mail" />
        <div>
          <strong>결과 메일을 보냅니다</strong>
          <p>{mail}</p>
        </div>
      </div>
      <label className="stack input-label">
        반려 사유
        <textarea className="field" value={note} onChange={(e) => onNote(e.target.value)} maxLength={300} placeholder="반려할 때 사유를 입력해 주세요." />
        {!note.trim() ? <span className="small muted">반려 사유를 적어 주세요</span> : null}
      </label>
      {error ? <p className="warning small">{error}</p> : null}
      <div className="actions">
        <button className="btn danger-outline" type="button" disabled={busy || !note.trim()} onClick={onReject}>
          반려
        </button>
        <button className="btn" type="button" disabled={busy || approveDisabled} onClick={onApprove}>
          {approveLabel}
        </button>
      </div>
    </aside>
  );
}

/* ===== 02 생일 반차 예외 ===== */
export function BirthdayReviewView(p: { item: BirthdayItem | NegativeItem; note: string; onNote: (v: string) => void; busy: boolean; error: string | null; onApprove: () => void; onReject: () => void; onBack: () => void }) {
  const i = p.item;
  const negative = "leaveType" in i ? i : null;
  return (
    <>
      <Head h={negative ? "마이너스 신청 승인" : "생일 반차 예외 승인"} p={negative ? "급여 공제에 동의한 신청입니다. 승인하면 잔여에 반영됩니다." : "생일 규칙을 벗어난 신청입니다. 사유를 확인하고 승인 또는 반려하세요."} onBack={p.onBack} />
      <div className="grid split review">
        <section className="card stack">
          <div className="between">
            <h2>신청 내용</h2>
            <span className="badge tint">대표 승인 대기</span>
          </div>
          <dl className="facts">
            <Row k="신청자" v={who(i)} />
            <Row k="신청 날짜" v={negative && negative.endOn !== i.startOn ? dateFull(i.startOn) + " ~ " + dateFull(negative.endOn) : dateFull(i.startOn)} />
            <Row k="종류" v={negative ? KIND[negative.leaveType] : "생일 반차 · 오후"} />
            <Row k="사용 일수" v={fmt(i.days)} />
            {negative?.balance ? <>
              <Row k={`현재 남은 연차 (${negative.balance.balanceYear}년 기준)`} v={fmt(negative.balance.remainingBefore)} />
              <Row k="이번 신청으로 늘어나는 마이너스" v={fmt(negative.balance.negativeDays)} />
              <Row k="신청 뒤 누적 마이너스" v={fmt(negative.balance.cumulativeNegativeDays)} />
              {negative.balance.balanceReason ? <Row k="잔여 산정 이유" v={negative.balance.balanceReason} /> : null}
            </> : negative ? <Row k="급여 공제" v="일수 확인 불가" /> : null}
            <Row k="신청 사유" v={i.reason || "-"} />
          </dl>
        </section>
        <DecideBox mail="승인·반려 결과를 본인에게 메일로 안내합니다." note={p.note} onNote={p.onNote} busy={p.busy} error={p.error} onApprove={p.onApprove} onReject={p.onReject} />
      </div>
    </>
  );
}

/* ===== 03 병가 최종 승인 ===== */
export function SickReviewView(p: { item: SickItem; today: string; note: string; onNote: (v: string) => void; onReject: () => void; sickDays: string; onSick: (v: string) => void; annualDays: string; onAnnual: (v: string) => void; met: boolean; onMet: (v: boolean) => void; busy: boolean; error: string | null; onViewCert: () => void; onApprove: () => void; onBack: () => void }) {
  const i = p.item;
  const progress = sickProgress(i, p.today);
  const sum = (Number(p.sickDays) || 0) + (Number(p.annualDays) || 0);
  const ok = p.met && i.hasCert && Math.abs(sum - i.days) < 0.001;
  return (
    <>
      <Head h="병가 최종 승인" p="대표이사 면담 결과와 사후 진단서를 확인하고 사용 일수를 확정하세요." onBack={p.onBack} />
      <div className="grid split review">
        <section className="card stack">
          <div className="between">
            <h2>신청 내용</h2>
            <div className="row">
              {i.overLimit ? <span className="badge warn">연 60일 초과</span> : null}
              <span className={`badge ${progress.tone}`}>{progress.status}</span>
            </div>
          </div>
          <dl className="facts">
            <Row k="신청자" v={who(i)} />
            <Row k="사용 기간" v={i.startOn === i.endOn ? dateFull(i.startOn) : `${dateFull(i.startOn)} ~ ${md(i.endOn)}`} />
            <Row k="신청 일수" v={fmt(i.days)} />
            <Row k="병가 종류" v={KIND[i.leaveType] ?? "병가"} />
            <Row k="사유" v={i.reason || "-"} />
          </dl>
          <div className="between rule ledger-controls">
            <div className="row">
              <Mark name="file" />
              <div>
                <strong>사후 진단서</strong>
                <p className="small muted">{i.hasCert ? "사후 진단서가 올라왔습니다. 대표만 열람할 수 있습니다." : "사후 진단서가 아직 올라오지 않았습니다. 올라오면 승인할 수 있어요."}</p>
              </div>
            </div>
            <button className="btn alt ledger-nowrap" type="button" disabled={!i.hasCert} onClick={p.onViewCert}>
              사후 진단서 보기
            </button>
          </div>
        </section>
        <DecideBox mail="승인·반려 결과를 본인에게 메일로 안내합니다." note={p.note} onNote={p.onNote} busy={p.busy} error={p.error} approveDisabled={!ok} approveLabel="최종 승인" onApprove={p.onApprove} onReject={p.onReject}>
          <h3>면담 결과</h3>
          <p className="muted small">상담 결과에 따라 신청 일수를 0.50일 단위로 나눠 입력하세요.</p>
          <div className="units">
            <label className="stack input-label">
              병가 일수
              <input className="field" inputMode="decimal" value={p.sickDays} onChange={(e) => p.onSick(e.target.value)} />
            </label>
            <label className="stack input-label">
              연차 일수
              <input className="field" inputMode="decimal" value={p.annualDays} onChange={(e) => p.onAnnual(e.target.value)} />
            </label>
          </div>
          <label className="row">
            <input type="checkbox" checked={p.met} onChange={(e) => p.onMet(e.target.checked)} /> 면담을 마쳤습니다
          </label>
          <div className="between details">
            <strong>입력 합계</strong>
            <span className="num">{fmt(sum)}</span>
          </div>
          {!i.hasCert ? <p className="small muted">사후 진단서가 올라오면 최종 승인 단추가 켜집니다.</p> : sum !== i.days ? <p className="small muted">병가와 연차 합계가 신청 일수 {fmt(i.days)}와 같아야 합니다.</p> : !p.met ? <p className="small muted">면담을 마친 뒤 확인해 주세요.</p> : null}
        </DecideBox>
      </div>
    </>
  );
}

/* ===== 04 휴일 근무 (사전/보고) ===== */
export function WeekendReviewView(p: { kind: "request" | "report"; item: WeekendReqItem | WeekendRepItem; note: string; onNote: (v: string) => void; busy: boolean; error: string | null; onApprove: (recognizedHours?: number) => void; onReject: () => void; onBack: () => void }) {
  const i = p.item;
  const rep = p.kind === "report" ? (i as WeekendRepItem) : null;
  const req = p.kind === "request" ? (i as WeekendReqItem) : null;
  const final = !!rep && i.stage !== "first";
  const [input, setInput] = useState(String(rep?.hours ?? 0));
  const recognizedHours = Number(input);
  const validHours = input.trim() !== "" && Number.isFinite(recognizedHours) &&
    recognizedHours >= 0 && recognizedHours <= 24 && recognizedHours === Number(recognizedHours.toFixed(2));
  return (
    <>
      <Head h="휴일 근무 승인" p="휴일 근무 사전 신청과 근무 보고를 검토하세요." onBack={p.onBack} />
      {final ? <p className="notice">{WEEKEND_RECOGNITION_NOTICE}</p> : null}
      <nav className="history-tabs" aria-label="휴일 근무">
        <a aria-current={p.kind === "request" ? "page" : undefined}>사전 신청</a>
        <a aria-current={p.kind === "report" ? "page" : undefined}>근무 보고</a>
      </nav>
      <div className="grid split review">
        <section className="card stack">
          <div className="between">
            <h2>{rep ? "휴일 근무 보고" : "휴일 근무 사전 신청"}</h2>
            <span className="badge tint">{i.stageLabel ?? (rep ? "최종 승인 대기" : "사전 승인 대기")}</span>
          </div>
          <dl className="facts">
            <Row k="신청자" v={who(i)} />
            <Row k="승인자" v={i.approverName ?? "대표이사"} />
            <Row k="근무일" v={dateFull(i.workOn)} />
            <Row k="프로젝트" v={i.project} />
            {req ? <Row k="사유" v={req.reason} /> : null}
            {rep ? <Row k="보고 근무 시간" v={`${rep.hours ?? 0}시간`} /> : null}
            {rep ? <Row k="업무 내용" v={rep.note} /> : null}
            {rep?.workPlace ? <Row k="근무 장소" v={rep.workPlace} /> : null}
          </dl>
          {final ? <>
            <label className="stack input-label">
              인정 근무 시간
              <input className="field" type="number" min={0} max={24} step={0.01} value={input} onChange={(e) => setInput(e.target.value)} disabled={p.busy} aria-invalid={!validHours} />
            </label>
            <p className={validHours ? "small muted" : "warning small"} aria-live="polite">
              {validHours ? `부여할 리프레시 ${fmt(refreshDaysForHours(recognizedHours, i.workOn))}` : "0~24시간 사이에서 소수 둘째 자리까지 입력해 주세요."}
            </p>
          </> : null}
        </section>
        <DecideBox mail={final ? "승인하면 인정 근무 시간으로 리프레시를 확정합니다." : rep ? "1차 승인하면 대표이사에게 최종 승인 요청을 보냅니다." : "신청자와 관련 담당자에게 결과를 보냅니다."} note={p.note} onNote={p.onNote} busy={p.busy} error={p.error} approveDisabled={final && !validHours} approveLabel={i.combinedReview ? "1차·최종 한 번에 승인" : final ? "최종 승인" : rep ? "1차 승인" : "사전 승인"} onApprove={() => p.onApprove(final ? recognizedHours : undefined)} onReject={p.onReject} />
      </div>
    </>
  );
}

/* ===== 05 휴가 수정 요청 처리 ===== */
export function ChangeReviewView(p: { item: ChangeItem; data: AnnualOverview; ym: [number, number]; onMonth: (y: number, m: number) => void; start: string; end: string; half: ChangeHalf | null; onStart: (d: string) => void; onEnd: (d: string) => void; onHalf: (half: ChangeHalf) => void; note: string; onNote: (v: string) => void; busy: boolean; error: string | null; onSubmit: (result: ChangeResult) => void; onBack: () => void }) {
  const i = p.item;
  const cancel = i.requestKind === "cancel";
  const weekend = i.leaveType === "weekend";
  const eligible = canRequestChange(i.originalStatus, weekend);
  const birthday = i.leaveType === "birthday_half";
  // 연차 · 반차 수정 요청은 대표 승인으로 종류와 날짜(이미 쓴 날 포함)를 바꾼다 (12-24 시안)
  const annual = isAnnualKind(i.leaveType);
  const locked = annual ? null : lockedEnd({ ...i, kind: i.leaveType }, p.data.asOf, i.requestedAt);
  const multiple = annual || !!locked || extendedHalf(i.leaveType, i.startOn, i.endOn) || i.leaveType === "annual" || i.leaveType.startsWith("sick") ||
    (i.leaveType === "congrats" && (i.startOn !== i.endOn || i.newStartOn !== i.newEndOn));
  const cell = (c: { date: string }, holiday: boolean): CellView => {
    if (birthday && (holiday || isWeekend(c.date) || c.date.slice(0, 4) !== i.startOn.slice(0, 4))) return { cls: "off" };
    const pick = () => { if (!p.busy) p.onStart(c.date); };
    if (c.date === p.start || c.date === p.end) return { cls: "selected", pressed: true, onClick: pick };
    return { onClick: pick };
  };
  const shortRange = (start: string, end: string) => start === end ? start : start + " ~ " + end;
  const original = i.startOn ? shortRange(i.startOn, i.endOn || i.startOn) : "—";
  const period = p.start && p.end ? shortRange(p.start, p.end) : "날짜 선택";
  const changed = cancel ? "취소" : p.half ? period + " · " + CHANGE_HALF_LABEL[p.half] : period;
  const nextKind = annual ? kindForHalf(p.half, i.leaveType as AnnualKind) : null;
  const kindChanged = !!nextKind && nextKind !== i.leaveType;
  const datesChanged = !cancel && (p.start !== i.startOn || p.end !== i.endOn);
  const how = cancel ? "취소 (이 연차를 없앱니다)" : kindChanged && datesChanged ? "종류 · 날짜 바꾸기" : kindChanged ? "종류 바꾸기" : "날짜 · 기간 바꾸기";
  const holidaySet = new Set(p.data.holidays.map((h) => h.date));
  const nextDays = cancel ? 0 : nextKind && p.start && p.end ? annualChangeDays(nextKind, p.start, p.end, holidaySet, { kind: i.leaveType, startOn: i.startOn, endOn: i.endOn, days: i.days }) : null;
  return (
    <>
      <Head h={birthday ? "생일 반차 수정 요청" : weekend ? "지난 휴일 근무 수정 처리" : "연차 수정 처리"} onBack={p.onBack} />
      <div className="grid split review">
        <section className="card stack">
          <h2>수정 요청 내용</h2>
          <dl className="facts">
            <Row k="신청자" v={who(i)} />
            <Row k="종류" v={KIND[i.leaveType] ?? "연차"} />
            <div className="change-dates"><dt>변경</dt><dd>{original + " → " + changed}</dd></div>
            {annual && i.requestKind ? <Row k="바꾸는 방법" v={how} /> : null}
            {annual && kindChanged ? <Row k="종류 변경" v={ANNUAL_KIND_LABEL[i.leaveType as AnnualKind] + " → " + ANNUAL_KIND_LABEL[nextKind!]} /> : null}
            {annual && nextDays != null ? <Row k="일수 변화" v={`${fmt(i.days)} → ${fmt(nextDays)} (${nextDays - i.days > 0 ? "+" : ""}${(nextDays - i.days).toFixed(2)})`} /> : !weekend ? <Row k="기존 사용 일수" v={fmt(i.days)} /> : null}
            {i.consentDays ? <Row k="마이너스 · 급여 공제 동의" v={"추가 마이너스 연차 " + fmt(i.consentDays) + " · 직원 동의함 (승인하면 마이너스 확정)"} /> : null}
            <Row k="요청일" v={dateFull(i.requestedAt.slice(0, 10))} />
          </dl>
          <div className="details stack"><h3>요청 사유</h3><p>{i.reason || "등록된 사유가 없습니다."}</p></div>
          {!cancel ? <>
            {locked ? <p className="notice">시작일과 종류는 고정됩니다. {dateFull(locked)}부터 종료일을 선택할 수 있습니다.</p> :
              <Calendar year={p.ym[0]} month={p.ym[1]} onMonth={p.onMonth} today={p.data.asOf} holidays={new Map(p.data.holidays.map((h) => [h.date, h.label]))} cellFor={cell} select />}
            {multiple ? <label className="stack input-label">종료일
              <input className="field" type="date" value={p.end} min={locked || p.start} onChange={(e) => p.onEnd(e.target.value)} disabled={p.busy} />
            </label> : null}
            {annual ? <label className="stack input-label">종류
              <select className="field" value={p.half ?? HALF_OF[i.leaveType as AnnualKind]} onChange={(e) => p.onHalf(e.target.value as ChangeHalf)} disabled={p.busy}>
                <option value="full">연차(종일)</option><option value="am">오전 반차</option><option value="pm">오후 반차</option>
              </select>
            </label> : null}
            {!annual && !locked && canChangeHalf(i.leaveType) ? <label className="stack input-label">사용 시간
              <select className="field" value={p.half ?? ""} onChange={(e) => p.onHalf(e.target.value as ChangeHalf)} disabled={p.busy}>
                <option value="am">오전</option><option value="pm">오후</option>
                {i.leaveType === "menstrual" ? <option value="full">종일</option> : null}
              </select>
            </label> : null}
          </> : null}
        </section>
        <section className="card stack">
          <h2>승인 또는 반려</h2>
          <p className="small muted">처리 결과를 신청자에게 알립니다.</p>
          <div className="actions">
            <button className="btn" type="button" disabled={p.busy || !(eligible || (cancel && i.originalStatus === "cancelled")) || (!cancel && (!p.start || !p.end || p.end < p.start))} onClick={() => p.onSubmit(cancel ? "cancelled" : "changed")}>
              {cancel ? "취소 승인" : "승인"}
            </button>
            {!i.requestKind ? <button className="btn danger-outline" type="button" disabled={p.busy || !(eligible || i.originalStatus === "cancelled")} onClick={() => p.onSubmit("cancelled")}>기록 취소 승인</button> : null}
          </div>
          <form className="stack" onSubmit={(event) => { event.preventDefault(); if (!p.busy && p.note.trim()) p.onSubmit("rejected"); }}>
            <label className="stack input-label">반려 사유
              <textarea className="field" value={p.note} onChange={(e) => p.onNote(e.target.value)} maxLength={300} required disabled={p.busy} />
            </label>
            <div className="actions"><button className="btn alt" type="submit" disabled={p.busy || !p.note.trim()}>반려</button></div>
          </form>
          {p.error ? <p role="alert" className="warning small">{p.error}</p> : null}
        </section>
      </div>
    </>
  );
}

/* ===== 06 처리 완료 ===== */
export function InboxDoneView({ rejected, title, sub, steps, onBack }: { rejected: boolean; title: string; sub: string; steps: { h: string; s: string; ok: boolean }[]; onBack: () => void }) {
  return (
    <>
      <section className={`done-hero${rejected ? " rejected" : ""}`}>
        <Mark name={rejected ? "warn" : "check"} tone={rejected ? "warn" : "good"} />
        <div className="title">
          <div>
            <span className={`badge ${rejected ? "warn" : "good"}`}>{rejected ? "반려됨" : "처리됨"}</span>
            <h1>{title}</h1>
            <p className="muted">{sub}</p>
          </div>
        </div>
      </section>
      <section className="card stack completion">
        <h2>처리 내역</h2>
        <ol className={`flow complete${steps.length === 4 ? " inbox-four-steps" : ""}`}>
          {steps.map((s) => (
            <li key={s.h}>
              <Mark name={s.ok ? "check" : "mail"} tone={s.ok ? "good" : "warn"} />
              <div>
                <h3>{s.h}</h3>
                <span className={`${s.ok ? "success" : "warning"} small`}>{s.s}</span>
              </div>
            </li>
          ))}
        </ol>
      </section>
      <div className="actions ledger-result-actions">
        <button className="btn" type="button" onClick={onBack}>
          메시지함으로 돌아가기
        </button>
        <Link className="btn alt" href="/leave/annual">
          전사 연차대장
        </Link>
      </div>
    </>
  );
}
