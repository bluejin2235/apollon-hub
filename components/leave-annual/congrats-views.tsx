"use client";

// 경조 휴가 화면 (시안: Z:\13 Working\연차대장\UI설계\04_경조휴가). 화면은 자료를 받아 그리기만 한다.
import Link from "next/link";
import { Calendar, Icon, Mark, type CellView } from "./base";
import { Steps } from "./views";
import { CONGRATS_TABLE, BIRTH_DEADLINE_DAYS, BIRTH_MAX_SPLITS, type CongratsRow } from "@/lib/leave/congrats";
import { dateFull, type AnnualOverview } from "@/lib/leave/annual";

const holidayMap = (d: AnnualOverview): Map<string, string | null> => new Map(d.holidays.map((h) => [h.date, h.label]));
const Title = ({ h, p }: { h: string; p?: string }) => (
  <div className="title">
    <div>
      <h1>{h}</h1>
      {p ? <p className="muted">{p}</p> : null}
    </div>
  </div>
);
const md = (d: string) => `${+d.slice(5, 7)}월 ${+d.slice(8, 10)}일`;
const STEPS = ["종류", "경조사", "확인"];
const GROUPS = ["결혼", "칠순", "출산", "사망"];

/* ===== 01 종류·일수표 ===== */
export function CongratsPickView({ picked, onPick, onNext }: { picked: CongratsRow | null; onPick: (r: CongratsRow) => void; onNext: () => void; onBack?: () => void }) {
  return (
    <>
      <Steps at={0} names={STEPS} />
      <Title h="경조 휴가 종류를 골라 주세요" p="취업규칙 제50조 제2항에 따른 경조 휴가 일수입니다." />
      <div className="notice" style={{ marginBottom: 16 }}>
        <Icon name="info" />
        <div className="stack" style={{ gap: 4 }}>
          <strong>연차에서 차감되지 않습니다</strong>
          <span>경조 휴가는 별도로 사용하며, 신청하면 바로 확정됩니다.</span>
        </div>
      </div>
      <div className="grid split">
        <section className="card grid" aria-label="경조 휴가 일수표">
          <div className="grid leave-tables">
            {GROUPS.map((g) => (
              <table key={g} className="leave-table">
                <caption>
                  <h3>{g}</h3>
                </caption>
                <thead>
                  <tr>
                    <th scope="col">경조 해당자</th>
                    <th scope="col">일수</th>
                  </tr>
                </thead>
                <tbody>
                  {CONGRATS_TABLE.filter((r) => r.event === g).map((r) => (
                    <tr key={r.kind}>
                      <td colSpan={2}>
                        <button type="button" aria-pressed={picked?.kind === r.kind} onClick={() => onPick(r)}>
                          <span>{r.who}</span>
                          <strong>{r.days}일</strong>
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ))}
          </div>
          <p className="small muted">1일 휴가는 경조사일이 평일일 때 쓸 수 있습니다.</p>
        </section>
        <aside className="card stack pick-summary">
          <h2>선택한 휴가</h2>
          <div className="details stack">
            <strong>{picked ? `${picked.event} · ${picked.who} ${picked.days}일` : "일수표에서 종류를 골라 주세요"}</strong>
          </div>
          <p className="muted small">경조 사유와 세부 종류는 본인과 대표만 볼 수 있습니다.</p>
          <button className="btn full" type="button" disabled={!picked} onClick={onNext}>
            다음
          </button>
        </aside>
      </div>
    </>
  );
}

/* ===== 02 경조사일 확인 (일반) ===== */
export function CongratsDateView({
  data,
  row,
  ym,
  onMonth,
  eventOn,
  onPick,
  startOn,
  endOn,
  weekendDays,
  holidayDays,
  error,
  saving,
  onSend,
  onBack
}: {
  data: AnnualOverview;
  row: CongratsRow;
  ym: [number, number];
  onMonth: (y: number, m: number) => void;
  eventOn: string | null;
  onPick: (d: string) => void;
  startOn: string | null;
  endOn: string | null;
  weekendDays: number;
  holidayDays: number;
  error: string | null;
  saving: boolean;
  onSend: () => void;
  onBack: () => void;
}) {
  const cell = (c: { date: string }): CellView => {
    const inRange = !!startOn && !!endOn && c.date >= startOn && c.date <= endOn;
    return { cls: c.date === eventOn ? "selected" : inRange ? "range" : "", pressed: c.date === eventOn, onClick: () => onPick(c.date) };
  };
  return (
    <>
      <Steps at={1} names={STEPS} />
      <Title h="경조사일을 골라 주세요" p="경조사일부터 정해진 일수만큼 이어서 사용합니다." />
      <div className="grid split">
        <section className="card stack">
          <Calendar year={ym[0]} month={ym[1]} onMonth={onMonth} today={data.asOf} holidays={holidayMap(data)} cellFor={cell} select />
        </section>
        <aside className="card stack pick-summary">
          <span className="badge tint">{row.event} · {row.who} {row.days}일</span>
          <h2>휴가 기간 계산</h2>
          <div className="details stack">
            <strong>{eventOn ? dateFull(eventOn) : "선택 전"}</strong>
            {startOn && endOn ? <p>{md(startOn)} ~ {md(endOn)}</p> : <p>경조사일을 선택해 주세요.</p>}
          </div>
          <dl className="facts">
            <div>
              <dt>휴가 일수</dt>
              <dd>{row.days}일</dd>
            </div>
            <div>
              <dt>포함된 주말</dt>
              <dd>{weekendDays}일</dd>
            </div>
            <div>
              <dt>포함된 공휴일</dt>
              <dd>{holidayDays}일</dd>
            </div>
          </dl>
          <p className="notice">
            <Icon name="info" />
            주말·공휴일도 휴가 일수로 셉니다
          </p>
          <dl className="facts">
            <div>
              <dt>연차 차감</dt>
              <dd>0.00일</dd>
            </div>
          </dl>
          {error ? <p className="warning small">{error}</p> : null}
          <button className="btn full" type="button" disabled={!startOn || saving} onClick={onSend}>
            {saving ? "신청하는 중" : "신청하기"}
          </button>
          <button className="btn alt" type="button" onClick={onBack}>
            종류 다시 고르기
          </button>
        </aside>
      </div>
    </>
  );
}

/* ===== 04 배우자 출산 ===== */
export function BirthSpouseView({
  eventOn,
  onEvent,
  startOn,
  onStart,
  want,
  onWant,
  usage,
  endOn,
  deadline,
  error,
  saving,
  onSend,
  onBack
}: {
  eventOn: string;
  onEvent: (v: string) => void;
  startOn: string;
  onStart: (v: string) => void;
  want: number;
  onWant: (n: number) => void;
  usage: { days: number; count: number } | null;
  endOn: string | null;
  deadline: string | null;
  error: string | null;
  saving: boolean;
  onSend: () => void;
  onBack: () => void;
}) {
  const left = usage ? Math.max(0, 10 - usage.days) : 0;
  const opts = Array.from({ length: Math.max(0, left) }, (_, i) => i + 1);
  return (
    <>
      <Steps at={1} names={STEPS} />
      <Title h="배우자 출산 휴가를 신청하세요" p="출산일과 시작일을 확인하고 이번에 쓸 일수를 골라 주세요." />
      <div className="grid split">
        <section className="card stack">
          <div className="between">
            <h2>출산일과 사용 기간</h2>
            <span className="badge tint">출산 · 배우자 10일</span>
          </div>
          <div className="grid columns">
            <label className="stack" style={{ gap: 6 }}>
              <strong className="small">출산일</strong>
              <input className="input" type="date" value={eventOn} onChange={(e) => onEvent(e.target.value)} />
            </label>
            <label className="stack" style={{ gap: 6 }}>
              <strong className="small">이번 시작일</strong>
              <input className="input" type="date" value={startOn} onChange={(e) => onStart(e.target.value)} />
            </label>
          </div>
          <label className="stack" style={{ gap: 6 }}>
            <strong className="small">이번에 쓸 일수</strong>
            <select className="input" value={usage && left > 0 ? want : ""} disabled={!usage || left === 0} onChange={(e) => onWant(Number(e.target.value))}>
              {!usage || left === 0 ? <option value="">선택할 일수 없음</option> : null}
              {opts.map((n) => (
                <option key={n} value={n}>
                  {n}일
                </option>
              ))}
            </select>
          </label>
          <dl className="facts">
            <div>
              <dt>이번 휴가 기간</dt>
              <dd>{startOn && endOn ? `${md(startOn)} ~ ${md(endOn)}` : "-"}</dd>
            </div>
            <div>
              <dt>이번 사용 일수</dt>
              <dd>{want}일</dd>
            </div>
            <div>
              <dt>시작 기한</dt>
              <dd>{deadline ? `${+deadline.slice(0, 4)}년 ${md(deadline)}까지` : "-"}</dd>
            </div>
          </dl>
          <p className="notice">
            <Icon name="info" />
            <span>
              <strong>평일만 휴가 일수로 셉니다</strong>
              <br />
              주말과 공휴일은 제외합니다. 출산일로부터 {BIRTH_DEADLINE_DAYS}일 안에 시작할 수 있습니다.
            </span>
          </p>
        </section>
        <aside className="card stack pick-summary">
          <h2>배우자 출산 휴가 사용 현황</h2>
          <dl className="facts">
            <div>
              <dt>이미 사용</dt>
              <dd>{usage ? `${usage.days}일 · ${usage.count}회` : "-"}</dd>
            </div>
            <div>
              <dt>남은 일수</dt>
              <dd>{usage ? `${left}일` : "-"}</dd>
            </div>
            <div>
              <dt>남은 사용 횟수</dt>
              <dd>{usage ? `${Math.max(0, BIRTH_MAX_SPLITS - usage.count)}회 · 최대 ${BIRTH_MAX_SPLITS}회` : "-"}</dd>
            </div>
            <div>
              <dt>연차 차감</dt>
              <dd>0.00일</dd>
            </div>
          </dl>
          {error ? <p className="warning small">{error}</p> : null}
          <button className="btn full" type="button" disabled={!endOn || saving || left <= 0} onClick={onSend}>
            {saving ? "신청하는 중" : "신청하기"}
          </button>
          <button className="btn alt" type="button" onClick={onBack}>
            종류 다시 고르기
          </button>
        </aside>
      </div>
    </>
  );
}

/* ===== 03 완료 ===== */
export function CongratsDoneView({ row, startOn, endOn, days, notion, mail }: { row: CongratsRow; startOn: string; endOn: string; days: number; notion: "created" | "failed"; mail: "sent" | "off" }) {
  const sent = mail === "sent";
  return (
    <>
      <Steps at={3} names={STEPS} />
      <section className="done-hero">
        <Mark name="check" tone="good" />
        <div className="title">
          <div>
            <h1>경조 휴가가 확정됐어요</h1>
            <p className="muted">연차 차감 없이 경조 휴가로 등록되었습니다.</p>
          </div>
        </div>
      </section>
      <section className="card stack completion">
        <h2>처리 내역</h2>
        <ol className="flow complete">
          <li>
            <Mark name="check" tone="good" />
            <div>
              <h3>휴가 확정</h3>
              <span className="success small">확정됨</span>
            </div>
          </li>
          <li>
            <Mark name="calendar" tone={notion === "created" ? "good" : "warn"} />
            <div>
              <h3>노션 통합 캘린더 등록</h3>
              <span className={`${notion === "created" ? "success" : "warning"} small`}>{notion === "created" ? "등록됨" : "등록 대기 (확정은 끝났습니다)"}</span>
            </div>
          </li>
          <li>
            <Mark name="mail" tone={sent ? "good" : "warn"} />
            <div>
              <h3>본인 확인 메일</h3>
              <span className={`${sent ? "success" : "warning"} small`}>{sent ? "발송됨" : "연차대장 오픈 뒤 발송 · 미리보기 단계"}</span>
            </div>
          </li>
        </ol>
      </section>
      <section className="completion-summary">
        <div className="stack">
          <h2>확정된 휴가</h2>
          <dl className="facts">
            <div>
              <dt>휴가 종류</dt>
              <dd>{row.event} · {row.who}</dd>
            </div>
            <div>
              <dt>휴가 기간</dt>
              <dd>{md(startOn)} ~ {md(endOn)}</dd>
            </div>
            <div>
              <dt>휴가 일수</dt>
              <dd>{days}일</dd>
            </div>
            <div>
              <dt>연차 차감</dt>
              <dd>0.00일</dd>
            </div>
          </dl>
        </div>
        <div className="stack">
          <h2>공개 범위</h2>
          <p>경조 사유와 세부 종류는 본인과 대표만 볼 수 있습니다.</p>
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
