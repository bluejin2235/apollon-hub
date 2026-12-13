"use client";

// 병가 화면 (시안: Z:\13 Working\연차대장\UI설계\05_병가). 화면은 자료를 받아 그리기만 한다.
import Link from "next/link";
import { useState } from "react";
import { Calendar, Icon, Mark, Title, type CellView } from "./base";
import { dateFull, fmt, type AnnualOverview } from "@/lib/leave/annual";

const md = (d: string) => `${+d.slice(5, 7)}월 ${+d.slice(8, 10)}일`;
const holidayMap = (d: AnnualOverview): Map<string, string | null> => new Map(d.holidays.map((h) => [h.date, h.label]));
const SICK_KIND: Record<string, string> = { sick_work: "업무 관련", sick_other: "그 외" };
const FlowSteps = ({ names, at }: { names: string[]; at: number }) => (
  <div className="steps" aria-label="진행 단계">
    {names.map((n, i) => (
      <span key={n} style={{ display: "contents" }}>
        {i > 0 ? <span className="line" aria-hidden="true" /> : null}
        <span className={i < at ? "done" : i === at ? "current" : ""} aria-current={i === at ? "step" : undefined}>
          {i < at ? <Icon name="check" /> : null} {n}
        </span>
      </span>
    ))}
  </div>
);

/* ===== 01 병가 신청 ===== */
export function SickFormView(p: {
  data: AnnualOverview;
  ym: [number, number];
  onMonth: (y: number, m: number) => void;
  kind: "sick_work" | "sick_other";
  onKind: (k: "sick_work" | "sick_other") => void;
  start: string | null;
  end: string | null;
  phase: "start" | "end";
  onPhase: (v: "start" | "end") => void;
  onPick: (d: string) => void;
  days: number | null;
  reason: string;
  onReason: (v: string) => void;
  saving: boolean;
  error: string | null;
  onSend: () => void;
}) {
  const cell = (c: { date: string }): CellView => {
    const inRange = !!p.start && !!p.end && c.date >= p.start && c.date <= p.end;
    const endpoint = c.date === p.start || c.date === p.end;
    return { cls: inRange ? (endpoint ? "selected" : "range") : "", pressed: inRange, onClick: () => p.onPick(c.date) };
  };
  const selectedGuide = { background: "var(--tint)", borderColor: "var(--accent)" };
  return (
    <>
      <Title h="병가 신청" />
      <FlowSteps names={["종류", "기간", "확인"]} at={0} />
      <div className="grid">
        <form
          className="card stack"
          onSubmit={(e) => {
            e.preventDefault();
            p.onSend();
          }}
        >
          <section className="stack" aria-labelledby="kind-heading">
            <h2 id="kind-heading">병가 종류</h2>
            <div className="options">
              {(["sick_work", "sick_other"] as const).map((k) => (
                <label key={k} className="field">
                  <input name="kind" type="radio" value={k} checked={p.kind === k} onChange={() => p.onKind(k)} /> {SICK_KIND[k]}
                </label>
              ))}
            </div>
            <p>임직원이 업무상 질병 혹은 부상으로 정상 근로를 제공할 수 없을 때 요양기간 동안 휴가를 부여하고 급여 일부를 보상하는 제도다. 감기나 일반 질병은 연차를 쓴다.</p>
            <div className="units">
              <article className="details stack" style={p.kind === "sick_work" ? selectedGuide : undefined}>
                <h3>업무 관련 질병·부상</h3>
                <p><strong>기간</strong> 요양으로 정상 근로가 가능하다고 판단되는 시점까지</p>
                <p><strong>급여</strong> 통상임금의 70%. 산재보험으로 70% 이상 보전되면 회사 지급 없음, 70% 미만이면 차액 지급</p>
              </article>
              <article className="details stack" style={p.kind === "sick_other" ? selectedGuide : undefined}>
                <h3>그 외(업무 외) 질병·부상</h3>
                <p>원칙은 무급휴가. 단 「수술」(단순 미용 제외) 또는 1주일 이상 장기입원 + 진단서 제출 시 회사 판단으로 병가 처리. <strong>1회 연속 최대 2개월, 연 통합 60일</strong>. 잔여연차를 먼저 소진한 뒤 나머지를 병가로 신청하는 것이 원칙</p>
                <p><strong>급여</strong> 통상임금의 50%</p>
                <p>예: 3월에 수술로 연속 45일 병가 → 9월 재신청 시 연내 잔여 15일까지만 병가 (합산 60일).</p>
              </article>
            </div>
            <p>업무 연관성 이견이 있으면 근로자가 입증한다. <span className="muted">(취업규칙 제52조 2항)</span></p>
            <div className="stack">
              <h3>처리: 신청 → 대표 승인</h3>
              <p>병가라고 보기 어려운 개인 사유가 섞이면, 대표가 건마다 「연차 n일 + 병가 m일」로 <strong>나누어 고칠 수 있어야</strong> 한다 (예: 5일 → 연차 2 + 병가 3, 병가분은 급여 50%).</p>
              <p>나누는 과정·사유·급여 비율은 <strong>본인과 대표만</strong> 본다.</p>
              <p>전사 일정(노션 통합 캘린더)에는 나눈 대로 「연차 2일 + 병가 3일」로 표시한다.</p>
            </div>
          </section>
          <section className="stack rule compact" aria-labelledby="date-heading">
            <div className="between">
              <h2 id="date-heading">기간</h2>
              <span className="badge tint num">{p.days !== null ? fmt(p.days) : "-"}</span>
            </div>
            <div className="date-controls">
              <button type="button" className="btn alt" aria-pressed={p.phase === "start"} onClick={() => p.onPhase("start")}>
                시작일{p.start ? ` · ${md(p.start)}` : ""}
              </button>
              <button type="button" className="btn alt" aria-pressed={p.phase === "end"} onClick={() => p.onPhase("end")}>
                종료일{p.end ? ` · ${md(p.end)}` : ""}
              </button>
            </div>
            <Calendar year={p.ym[0]} month={p.ym[1]} onMonth={p.onMonth} today={p.data.asOf} holidays={holidayMap(p.data)} cellFor={cell} select />
          </section>
          <section className="stack rule">
            <div className="between">
              <h2>
                <label htmlFor="sick-reason">사유</label>
              </h2>
              <span className="small muted" id="sick-privacy">본인과 대표만 볼 수 있어요.</span>
            </div>
            <textarea className="field" id="sick-reason" required maxLength={300} aria-describedby="sick-privacy" placeholder="병가 사유를 입력해 주세요." value={p.reason} onChange={(e) => p.onReason(e.target.value)} />
          </section>
          {p.error ? (
            <p className="error" role="alert">
              {p.error}
            </p>
          ) : null}
          <div className="actions">
            <button className="btn" type="submit" disabled={!p.start || !p.end || p.days === null || !p.reason.trim() || p.saving}>
              {p.saving ? "신청하는 중" : "신청하기"}
            </button>
          </div>
        </form>
      </div>
    </>
  );
}

/* ===== 02 병가 신청 완료 ===== */
export function SickDoneView({ id, kind, startOn, endOn, days, reason, mail }: { id: string; kind: string; startOn: string; endOn: string; days: number; reason: string; mail: "sent" | "off" }) {
  const sent = mail === "sent";
  const step = (icon: "check" | "mail", h: string, s: string, ok: boolean, href?: string) => (
    <li key={h}>
      <Mark name={icon} tone={ok ? "good" : "warn"} />
      <div>
        <h3>{h}</h3>
        <span className={`${ok ? "success" : "warning"} small`}>{href ? <Link className="text-link" href={href}>{s}</Link> : s}</span>
      </div>
    </li>
  );
  return (
    <>
      <section className="done-hero">
        <Mark name="check" tone="good" />
        <div className="title">
          <div>
            <h1>병가가 확정됐어요</h1>
            <p className="muted">신청한 기간으로 병가 사용이 시작됩니다.</p>
          </div>
        </div>
      </section>
      <section className="card stack completion">
        <h2>처리 내역</h2>
        <ol className="flow complete">
          {step("check", "병가 확정", "확정됨", true)}
          {step("mail", "대표에게 신청 확인 메일", sent ? "발송됨" : "연차대장 오픈 뒤 발송 · 미리보기 단계", sent)}
          {step("mail", "본인에게 증명서 요청·결과 메일", sent ? "발송됨 · 메일 보기" : "연차대장 오픈 뒤 발송 · 메일 미리보기", sent, "/leave/annual/mail-preview?" + new URLSearchParams({ kind: "sick", id }))}
        </ol>
        <p className="small muted">병가가 끝나면 <Link className="text-link" href="/leave/annual/history">내 연차</Link>에서 진단서를 올려 주세요</p>
      </section>
      <section className="completion-summary">
        <div className="stack">
          <div className="between">
            <h2>신청 내용</h2>
            <span className="badge good">사용 확정</span>
          </div>
          <dl className="facts">
            <div>
              <dt>사용 기간</dt>
              <dd>{dateFull(startOn).replace(/ .요일$/, "")} ~ {md(endOn)}</dd>
            </div>
            <div>
              <dt>신청 일수</dt>
              <dd>{fmt(days)}</dd>
            </div>
            <div>
              <dt>병가 종류</dt>
              <dd>{SICK_KIND[kind] ?? kind}</dd>
            </div>
            <div>
              <dt>사유</dt>
              <dd className="private-reason">{reason}</dd>
            </div>
          </dl>
          <p className="small muted">사유는 본인과 대표만 볼 수 있어요.</p>
        </div>
      </section>
      <div className="actions">
        <Link className="btn alt" href="/leave/annual">
          전사 연차대장
        </Link>
        <Link className="btn" href="/leave/annual/history">
          내 내역
        </Link>
      </div>
    </>
  );
}
/* ===== 03·04 내 내역의 병가: 진행 상태 + 증명서 올리기 ===== */
export type MySick = {
  id: string;
  leave_type: string;
  start_on: string;
  end_on: string;
  days: number;
  annual_days: number | null;
  sick_days: number | null;
  reason: string | null;
  cert_path: string | null;
  sick_approved_at: string | null;
};
const STEP_NAMES = ["즉시 등록", "병가 사용 종료", "증명서 올리기", "대표 확인·상담", "최종 승인·일수 배분"];
const stageOf = (s: MySick, today: string): number => (s.sick_approved_at ? 5 : s.cert_path ? 3 : s.end_on < today ? 2 : 1);

export function SickHistory({ items, today, onUpload, uploading, message, embedded }: { embedded?: boolean; items: MySick[]; today: string; onUpload: (id: string, file: File | undefined) => void; uploading: string | null; message: string | null }) {
  const [pick, setPick] = useState<string | null>(null);
  if (items.length === 0) return null;
  return (
    <section className="stack" aria-label="병가 진행 상태" style={embedded ? undefined : { marginTop: 24 }}>
      {embedded ? null : <h2>병가 진행 상태</h2>}
      {message ? (
        <p className="toast" role="status">
          {message}
        </p>
      ) : null}
      {items.map((s) => {
        const at = stageOf(s, today);
        const canUpload = !s.sick_approved_at && s.end_on < today;
        const status = s.sick_approved_at ? "승인됨" : s.cert_path ? "대표 확인 대기" : canUpload ? "증명서 대기" : "병가 사용";
        const badge = <span className={"badge " + (s.sick_approved_at ? "good" : canUpload && !s.cert_path ? "warn" : "tint")}>{status}</span>;
        return (
          <article key={s.id} className={embedded ? "stack" : "card stack"}>
            {embedded ? <div className="details"><dl className="facts">
              <div><dt>종류</dt><dd>{SICK_KIND[s.leave_type] ?? "병가"}</dd></div>
              <div><dt>기간</dt><dd>{md(s.start_on)}{s.start_on !== s.end_on ? " ~ " + md(s.end_on) : ""}</dd></div>
              <div><dt>일수</dt><dd>{fmt(Number(s.days))}</dd></div>
              <div><dt>상태</dt><dd>{badge}</dd></div>
            </dl></div> : <div className="between">
              <h3>
                병가 · {SICK_KIND[s.leave_type] ?? ""} · {md(s.start_on)} ~ {md(s.end_on)} · {fmt(Number(s.days))}
              </h3>
              {badge}
            </div>}
            {s.reason ? <p className="private-reason">사유 {s.reason}</p> : null}
            <FlowSteps names={STEP_NAMES} at={at} />
            {s.sick_approved_at ? (
              <p className="notice">
                <Icon name="check" />
                연차 {fmt(Number(s.annual_days ?? 0))} + 병가 {fmt(Number(s.sick_days ?? 0))}
              </p>
            ) : null}
            {canUpload ? (
              <div className="stack">
                {pick === s.id ? (
                  <div className="upload-box stack">
                    <span className="mark">
                      <Icon name="list" />
                    </span>
                    <div>
                      <h3>증명서 파일을 골라 주세요</h3>
                      <p className="small muted">파일 형식은 피디에프 · 제이피지 · 피엔지, 용량은 10메가바이트 이하입니다. 증명서는 본인과 대표만 볼 수 있어요.</p>
                    </div>
                    <label className="btn alt file-label">
                      {uploading === s.id ? "올리는 중" : "파일 선택"}
                      <input type="file" hidden accept=".pdf,.jpg,.jpeg,.png" disabled={uploading === s.id} onChange={(e) => onUpload(s.id, e.target.files?.[0])} />
                    </label>
                  </div>
                ) : null}
                <div className="actions">
                  <button className={embedded ? "btn full" : "btn"} type="button" aria-expanded={pick === s.id} disabled={uploading === s.id} onClick={() => setPick(pick === s.id ? null : s.id)}>
                    {s.cert_path ? "증명서 다시 올리기" : "증명서 올리기"}
                  </button>
                </div>
              </div>
            ) : null}
          </article>
        );
      })}
      {embedded ? null : <p className="notice"><Icon name="info" />증명서와 사유는 본인과 대표만 볼 수 있습니다.</p>}
    </section>
  );
}
