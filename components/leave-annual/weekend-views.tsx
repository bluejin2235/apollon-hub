"use client";

import { weekendCancellation } from "@/lib/leave/rules";

// 휴일 근무·리프레시 화면 (시안: Z:\13 Working\연차대장\UI설계\06_휴일근무). 화면은 자료를 받아 그리기만 한다.
import Link from "next/link";
import { Calendar, Icon, Mark, type CellView } from "./base";
import { dateFull, fmt, type AnnualOverview } from "@/lib/leave/annual";

const md = (d: string) => `${+d.slice(5, 7)}월 ${+d.slice(8, 10)}일`;
const holidayMap = (d: AnnualOverview): Map<string, string | null> => new Map(d.holidays.map((h) => [h.date, h.label]));
export const POLICY35 = "취업규칙 제35조 2항: 휴일근무는 인정된 근무시간의 1.5배를 리프레시 휴가로 부여한다. 즉, 주말/휴일 근무시간은 휴식시간(식사시간 포함)을 제외하고 4시간이상 근무 시 0.75일, 8시간이상 근무 시 1.5일의 휴가와 그에 준한 임금으로 지급한다.";
const STEPS = ["종류", "신청", "확인"];
const Title = ({ h, p }: { h: string; p?: string }) => (
  <div className="title">
    <div>
      <h1>{h}</h1>
      {p ? <p className="muted">{p}</p> : null}
    </div>
  </div>
);
const FlowSteps = ({ names, at }: { names: string[]; at: number }) => (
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

export type ProjectRow = { id: string; code: string; name: string; status: string; sv_user_id: string | null; cd_user_id: string | null; sv_name: string; cd_name: string };

/* ===== 01 사전 신청 ===== */
export function WeekendFormView(p: {
  data: AnnualOverview;
  ym: [number, number];
  onMonth: (y: number, m: number) => void;
  date: string | null;
  onPick: (d: string) => void;
  canWork: (d: string) => boolean;
  projects: ProjectRow[];
  projectId: string;
  onProject: (id: string) => void;
  hours: string;
  onHours: (v: string) => void;
  reason: string;
  onReason: (v: string) => void;
  saving: boolean;
  error: string | null;
  onSend: () => void;
}) {
  const proj = p.projects.find((x) => x.id === p.projectId) ?? null;
  const cell = (c: { date: string }): CellView => {
    if (!p.canWork(c.date)) return {};
    return { cls: c.date === p.date ? "selected" : "range", pressed: c.date === p.date, onClick: () => p.onPick(c.date) };
  };
  return (
    <>
      <FlowSteps names={STEPS} at={1} />
      <Title h="휴일 근무 사전 신청" p="휴일에 근무하기 전에 대표 승인을 요청해 주세요." />
      <div className="grid split">
        <div className="stack">
          <section className="card stack">
            <Calendar year={p.ym[0]} month={p.ym[1]} onMonth={p.onMonth} today={p.data.asOf} holidays={holidayMap(p.data)} cellFor={cell} select />
            <p className="small muted">
              <span className="badge tint">신청 가능일</span> 토·일, 법정 공휴일·대체공휴일, 전사연휴
            </p>
            <p className="small muted">공휴일 기준은 취업규칙 제43조를 따릅니다.</p>
          </section>
          <section className="card stack">
            <h2>리프레시 부여 기준</h2>
            <p className="policy">「{POLICY35}」</p>
          </section>
        </div>
        <aside className="card stack pick-summary">
          <div className="between">
            <h2>신청 내용</h2>
            <span className="badge tint">휴일 근무</span>
          </div>
          <div className="details stack">
            <span className="small muted">선택한 근무일</span>
            <strong>{p.date ? dateFull(p.date) : "선택 전"}</strong>
          </div>
          <label className="stack" style={{ gap: 6 }}>
            <strong className="small">프로젝트</strong>
            <select className="input" value={p.projectId} onChange={(e) => p.onProject(e.target.value)}>
              <option value="">프로젝트를 골라 주세요</option>
              {p.projects.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.name}
                </option>
              ))}
            </select>
          </label>
          <dl className="facts">
            <div>
              <dt>에스브이</dt>
              <dd>{proj?.sv_name || "-"}</dd>
            </div>
            <div>
              <dt>시디</dt>
              <dd>{proj?.cd_name || "-"}</dd>
            </div>
          </dl>
          <label className="stack" style={{ gap: 6 }}>
            <strong className="small">예상 근무 시간</strong>
            <input className="input" inputMode="decimal" value={p.hours} onChange={(e) => p.onHours(e.target.value)} placeholder="예: 8" />
            <span className="small muted">시간 단위로 입력해 주세요.</span>
          </label>
          <label className="stack" style={{ gap: 6 }}>
            <strong className="small">사유</strong>
            <textarea className="field" value={p.reason} onChange={(e) => p.onReason(e.target.value)} maxLength={300} />
          </label>
          <div className="notice">
            <Icon name="mail" />
            <div>
              <strong>에스브이·시디·조직장에게 알림</strong>
              <p>대표가 승인하거나 반려하면 신청자, 에스브이, 시디, 조직장에게 결과 메일을 보냅니다.</p>
            </div>
          </div>
          {p.error ? <p className="warning small">{p.error}</p> : null}
          <button className="btn full" type="button" disabled={!p.date || !p.projectId || !p.reason.trim() || p.saving} onClick={p.onSend}>
            {p.saving ? "보내는 중" : "승인 요청 보내기"}
          </button>
        </aside>
      </div>
    </>
  );
}

/* ===== 02·04 완료 (사전 신청 / 보고) ===== */
export function WeekendDoneView({ id, mode, date, project, svcd, reason, hours, refresh, mail, ceo }: { id: string; mode: "request" | "report"; date: string; project: string; svcd: string; reason: string; hours: number | null; refresh: number | null; mail: "sent" | "off"; ceo?: boolean }) {
  const sent = mail === "sent";
  const request = mode === "request";
  return (
    <>
      <section className="done-hero pending-hero">
        <Mark name="calendar" />
        <div className="title">
          <div>
            <span className="badge tint">{ceo ? "기록됨" : "대표 승인 대기"}</span>
            <h1>{request ? (ceo ? "휴일 근무를 기록했어요" : "사전 신청을 보냈어요") : ceo ? "휴일 근무 보고를 기록했어요" : "휴일 근무 보고를 보냈어요"}</h1>
            <p className="muted">{request ? (ceo ? "대표 본인의 휴일 근무는 승인 없이 기록됩니다." : "대표 승인 대기 중입니다.") : "대표가 보고를 승인하면 리프레시가 자동으로 부여됩니다."}</p>
          </div>
        </div>
      </section>
      <section className="card stack completion">
        <h2>처리 내역</h2>
        <ol className="flow complete">
          <li>
            <Mark name="check" tone="good" />
            <div>
              <h3>{request ? "신청 접수" : "보고 접수"}</h3>
              <span className="success small">접수됨</span>
            </div>
          </li>
          <li>
            <Mark name="mail" tone={sent ? "good" : "warn"} />
            <div>
              <h3>{request ? "에스브이·시디·조직장 알림" : "대표에게 보고 알림"}</h3>
              <span className={`${sent ? "success" : "warning"} small`}><Link className="text-link" href={"/leave/annual/mail-preview?" + new URLSearchParams({ kind: "weekend", id })}>{sent ? "발송됨 · 메일 보기" : "연차대장 오픈 뒤 발송 · 메일 미리보기"}</Link></span>
            </div>
          </li>
          <li>
            <Mark name="calendar" />
            <div>
              <h3>대표 승인 대기</h3>
              <span className="muted small">{request ? "승인되면 결과 메일을 보냅니다." : "승인되면 리프레시가 부여됩니다."}</span>
            </div>
          </li>
        </ol>
      </section>
      <section className="completion-summary">
        <div className="stack">
          <h2>{request ? "신청 내용" : "보고 내용"}</h2>
          <dl className="facts">
            <div>
              <dt>근무일</dt>
              <dd>{dateFull(date)}</dd>
            </div>
            <div>
              <dt>프로젝트</dt>
              <dd>{project}</dd>
            </div>
            {svcd ? (
              <div>
                <dt>에스브이 · 시디</dt>
                <dd>{svcd}</dd>
              </div>
            ) : null}
            {hours !== null ? (
              <div>
                <dt>{request ? "예상 근무 시간" : "실제 근무 시간"}</dt>
                <dd>{hours}시간</dd>
              </div>
            ) : null}
            <div>
              <dt>{request ? "사유" : "업무 내용"}</dt>
              <dd>{reason}</dd>
            </div>
          </dl>
        </div>
        <div className="stack">
          <h2>리프레시</h2>
          <div className="rule">
            <p className="muted small">{request ? "근무한 다음 날까지 보고를 보내 주세요. 보고가 승인되면 리프레시가 자동 계산되어 부여됩니다." : "대표가 보고를 승인하면 리프레시가 자동으로 부여됩니다."}</p>
            {refresh !== null ? (
              <dl className="facts">
                <div>
                  <dt>예상 리프레시</dt>
                  <dd>{fmt(refresh)}</dd>
                </div>
              </dl>
            ) : null}
          </div>
        </div>
      </section>
      <div className="actions">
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

/* ===== 03 보고 ===== */
export function WeekendReportView(p: {
  date: string;
  project: string;
  start: string;
  onStart: (v: string) => void;
  end: string;
  onEnd: (v: string) => void;
  rest: string;
  onRest: (v: string) => void;
  note: string;
  onNote: (v: string) => void;
  hours: number | null;
  refresh: number;
  saving: boolean;
  error: string | null;
  onSend: () => void;
  embedded?: boolean;
}) {
  const tier = (label: string, v: number, on: boolean) => (
    <div className={`between ${on ? "badge tint" : ""}`} style={{ padding: "10px 12px", borderRadius: 8, background: on ? undefined : "var(--bg)" }}>
      <span>{label}</span>
      <strong>{fmt(v)}</strong>
    </div>
  );
  return (
    <>
      {p.embedded ? null : <Title h="휴일 근무 보고" p="휴식과 식사 시간을 제외한 실제 근무 시간을 확인해 주세요." />}
      <div className={p.embedded ? "stack" : "grid split"}>
        <section className="card stack">
          <div className="between">
            <h2>보고 내용</h2>
            <span className="badge tint">근무 다음 날</span>
          </div>
          <dl className="facts">
            <div>
              <dt>근무일</dt>
              <dd>{dateFull(p.date)}</dd>
            </div>
            <div>
              <dt>프로젝트</dt>
              <dd>{p.project}</dd>
            </div>
          </dl>
          <div className="grid columns">
            <label className="stack" style={{ gap: 6 }}>
              <strong className="small">시작 시각</strong>
              <input className="input" type="time" value={p.start} onChange={(e) => p.onStart(e.target.value)} />
            </label>
            <label className="stack" style={{ gap: 6 }}>
              <strong className="small">종료 시각</strong>
              <input className="input" type="time" value={p.end} onChange={(e) => p.onEnd(e.target.value)} />
            </label>
            <label className="stack" style={{ gap: 6 }}>
              <strong className="small">휴식·식사 시간(분)</strong>
              <input className="input" inputMode="numeric" value={p.rest} onChange={(e) => p.onRest(e.target.value)} />
            </label>
          </div>
          <p className="small muted">종료 시각이 시작 시각보다 이르면 다음 날 종료로 계산합니다.</p>
          <label className="stack" style={{ gap: 6 }}>
            <strong className="small">업무 내용</strong>
            <textarea className="field" value={p.note} onChange={(e) => p.onNote(e.target.value)} maxLength={500} />
          </label>
          {p.error ? <p className="warning small">{p.error}</p> : null}
          <div className="actions">
            <Link className="btn alt" href="/leave/annual/history">
              내 내역
            </Link>
            <button className="btn" type="button" disabled={p.hours === null || !p.note.trim() || p.saving} onClick={p.onSend}>
              {p.saving ? "보내는 중" : "보고 보내기"}
            </button>
          </div>
        </section>
        <aside className="card stack">
          <h2>리프레시 미리보기</h2>
          <div className="details stack">
            <span className="small muted">실제 근무 {p.hours === null ? "-" : `${p.hours}시간`}</span>
            <strong style={{ fontSize: 34 }}>{fmt(p.refresh)}</strong>
          </div>
          {tier("4시간 미만", 0, p.hours !== null && p.hours < 4)}
          {tier("4시간 이상 ~ 8시간 미만", 0.75, p.hours !== null && p.hours >= 4 && p.hours < 8)}
          {tier("8시간 이상", 1.5, p.hours !== null && p.hours >= 8)}
          <p className="small muted">대표가 보고를 승인하면 리프레시가 자동으로 부여됩니다.</p>
        </aside>
      </div>
    </>
  );
}

/* ===== 06 내 내역의 휴일 근무: 진행 단계 ===== */
export type MyWeekend = { id: string; work_on: string; reason: string; project: string | null; status: string; hours: number | null; work_note: string | null; refresh_days: number | null; expires_on: string | null; reject_note?: string | null; report_reject_note?: string | null };
const WSTEPS = ["사전 신청", "대표 승인", "근무", "근무 보고", "대표 확인", "리프레시 부여"];
const wStage = (w: MyWeekend, today: string): number => (w.status === "done" ? 6 : w.status === "reported" ? 4 : w.status === "approved" ? (w.work_on <= today ? 3 : 2) : w.status === "requested" ? 1 : 0);

export function WeekendHistory({ items, today, ceo = false, onCancel, onReport, embedded, busy }: { items: MyWeekend[]; today: string; ceo?: boolean; onCancel: (id: string) => void; onReport?: () => void; embedded?: boolean; busy?: boolean }) {
  const list = items.filter((w) => w.status !== "cancelled");
  return (
    <section className="stack" aria-label="휴일 근무" style={embedded ? undefined : { marginTop: 24 }}>
      {embedded ? null : <h2>휴일 근무</h2>}
      {list.length === 0 ? <p className="card muted">휴일 근무 내역이 없습니다.</p> : null}
      {list.map((w) => {
        const at = wStage(w, today);
        const rejected = w.status === "rejected";
        const canCancel = weekendCancellation(w.status, w.work_on, today, true, ceo) === "allowed";
        const canReport = w.status === "approved" && w.work_on <= today;
        const rejection = rejected ? w.reject_note : canReport ? w.report_reject_note : null;
        const badge = <span className={`badge ${rejected ? "warn" : w.status === "done" ? "good" : "tint"}`}>
          {w.status === "cancelled" ? "취소됨" : rejected ? "반려됨" : w.status === "done" ? "리프레시 부여됨" : w.status === "reported" ? "대표 확인 대기" : canReport ? "근무 보고 대기" : w.status === "approved" ? "승인됨" : "대표 승인 대기"}
        </span>;
        return (
          <article key={w.id} className={embedded ? "stack" : "card stack"}>
            {embedded ? <div className="details"><dl className="facts">
              <div><dt>근무일</dt><dd>{md(w.work_on)}</dd></div>
              <div><dt>프로젝트</dt><dd>{w.project || "—"}</dd></div>
              <div><dt>상태</dt><dd>{badge}</dd></div>
            </dl></div> : <div className="between">
              <div>
                <h3>휴일 근무</h3>
                <p className="muted small">
                  {dateFull(w.work_on)}
                  {w.project ? ` · ${w.project}` : ""}
                </p>
              </div>
              {badge}
            </div>}
            {embedded && w.reason ? <p className="private-reason">{w.reason}</p> : null}
            {embedded && rejection ? <p className="notice warn">{rejection}</p> : null}
            {embedded && w.work_note ? <p className="private-reason">{w.work_note}</p> : null}
            {embedded ? <FlowSteps names={["사전 신청", "승인(반려 시 재신청)", "근무", "보고", "확인(반려 시 재보고)"]} at={rejected ? 1 : at} /> : rejected ? null : (
              <ol className="flow complete stage-list">
                {WSTEPS.map((n, i) => (
                  <li key={n + i} data-state={i < at ? "done" : i === at ? "current" : ""}>
                    <Mark name={i < at ? "check" : "calendar"} tone={i < at ? "good" : undefined} />
                    <div>
                      <h3 className={i === at ? "accent" : ""}>{n}</h3>
                      <span className="small muted">{i < at ? "완료" : i === at ? "지금 단계" : "대기"}</span>
                    </div>
                  </li>
                ))}
              </ol>
            )}
            {w.status === "done" ? <p className="notice"><Icon name="check" />리프레시 {fmt(Number(w.refresh_days ?? 0))} 부여{w.expires_on ? ` · ${md(w.expires_on)}까지 사용` : ""}</p> : null}
            {canReport && !embedded ? (
              <div className="notice">
                <Icon name="info" />
                <div>
                  <strong>휴일 근무 보고를 보내 주세요</strong>
                  <p>근무 다음 날까지 보고가 없으면 본인에게 보고 요청 메일을 보냅니다.</p>
                </div>
              </div>
            ) : null}
            <div className="actions">
              {rejected ? <Link className="btn" href="/leave/annual/new?kind=weekend">다시 신청</Link> : null}
              {canCancel ? (
                <button className="btn danger-outline" type="button" disabled={busy} onClick={() => onCancel(w.id)}>
                  신청 취소
                </button>
              ) : null}
              {canReport ? onReport ? <button type="button" className={embedded ? "btn full" : "btn"} onClick={onReport} disabled={busy}>{w.report_reject_note ? "다시 보고하기" : "근무 보고"}</button> : (
                <Link className="btn" href={`/leave/annual/weekend?id=${w.id}`}>
                  보고하기
                </Link>
              ) : null}
            </div>
          </article>
        );
      })}
    </section>
  );
}
