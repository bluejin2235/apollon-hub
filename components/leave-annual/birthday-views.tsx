"use client";

// 생일 반차 화면 (시안: Z:\13 Working\연차대장\UI설계\03_생일반차). 화면은 자료를 받아 그리기만 한다.
import Link from "next/link";
import { Calendar, Icon, Mark, type CellView } from "./base";
import { Steps } from "./views";
import { birthdayLabel } from "@/lib/leave/birthday";
import { dateFull, type AnnualOverview } from "@/lib/leave/annual";

const holidayMap = (d: AnnualOverview): Map<string, string | null> => new Map(d.holidays.map((h) => [h.date, h.label]));
const STEPS = ["종류", "신청 날짜", "완료"];
const Title =({ h, p }: { h: string; p?: string }) => (
  <div className="title">
    <div>
      <h1>{h}</h1>
      {p ? <p className="muted">{p}</p> : null}
    </div>
  </div>
);

/* ===== 01 규칙 안내 ===== */
export function BirthdayRuleView({ data, ruleDate, birthdayThisYear, birthdayInRuleYear, saving, error, onConfirm, onOther, onBack }: { data: AnnualOverview; ruleDate: string | null; birthdayThisYear: string | null; birthdayInRuleYear: string | null; saving: boolean; error: string | null; onConfirm: () => void; onOther: () => void; onBack: () => void }) {
  const bday = data.me.birthday;
  const year = ruleDate?.slice(0, 4);
  const showThisYear = birthdayThisYear && birthdayThisYear !== birthdayInRuleYear;
  return (
    <>
      <Steps at={1} names={STEPS} />
      <Title h={birthdayThisYear || birthdayInRuleYear ? "생일 반차 신청 내역" : "생일 반차를 신청하세요"} p={bday ? `등록된 생일은 ${birthdayLabel(bday)}입니다.` : "생일이 등록되지 않았습니다. 관리자에게 알려 주세요."} />
      <div className="grid">
        {showThisYear ? (
          <section className="card stack">
            <h2>{data.asOf.slice(0, 4)}년 생일 반차</h2>
            <p className="notice">이미 신청했어요 · {dateFull(birthdayThisYear)}</p>
          </section>
        ) : null}
        <section className="card stack">
          <div className="between">
            <h2>{year ? `${year}년 생일 반차` : "생일 반차"}</h2>
            {ruleDate && !birthdayInRuleYear ? <span className="badge good">바로 확정</span> : null}
          </div>
          {birthdayInRuleYear ? (
            <p className="notice">이미 신청했어요 · {dateFull(birthdayInRuleYear)}</p>
          ) : ruleDate ? (
            <>
              <div className="details stack">
                <strong className="birthday-rule-date">{dateFull(ruleDate)} 오후</strong>
                <div className="between">
                  <span>오후 반차</span>
                  <strong className="accent">0.50일</strong>
                </div>
              </div>
              {error ? <p className="warning small">{error}</p> : null}
              <div className="row">
                <button className="btn" type="button" disabled={saving} onClick={onConfirm}>
                  {saving ? "보내는 중" : "이 날짜로 신청하기"}
                </button>
                <button className="btn alt" type="button" onClick={onOther} disabled={saving}>
                  다른 날짜로 신청하기(대표 승인 필요)
                </button>
              </div>
            </>
          ) : (
            <p className="notice warn">생일이 등록되어 있지 않아 신청할 수 없습니다. 관리자에게 알려 주세요.</p>
          )}
          <button className="btn alt" type="button" onClick={onBack} disabled={saving}>
            종류 다시 고르기
          </button>
        </section>
      </div>
    </>
  );
}

/* ===== 02 예외 신청 ===== */
export function BirthdayExceptionView({
  data,
  ym,
  onMonth,
  ruleDate,
  date,
  onPick,
  isOff,
  reason,
  onReason,
  saving,
  error,
  onSend,
  onBack
}: {
  data: AnnualOverview;
  ym: [number, number];
  onMonth: (y: number, m: number) => void;
  ruleDate: string | null;
  date: string | null;
  onPick: (d: string) => void;
  isOff: (d: string) => boolean;
  reason: string;
  onReason: (v: string) => void;
  saving: boolean;
  error: string | null;
  onSend: () => void;
  onBack: () => void;
}) {
  const cell = (c: { date: string }): CellView => {
    if (isOff(c.date)) return {};
    const chosen = c.date === date;
    const isRule = c.date === ruleDate;
    return {
      cls: chosen ? "selected" : isRule ? "range" : "",
      pressed: chosen,
      content: isRule && !chosen ? <span className="small">규칙 날짜</span> : undefined,
      onClick: () => onPick(c.date)
    };
  };
  const canSend = !!date && date !== ruleDate && reason.trim().length > 0 && !saving;
  return (
    <>
      <Steps at={1} names={STEPS} />
      <Title h="다른 날짜로 생일 반차를 신청하세요" p="신청할 날짜를 달력에서 고르면 해당 날짜의 오후 반차로 요청합니다." />
      <div className="grid split">
        <section className="card stack">
          <Calendar year={ym[0]} month={ym[1]} onMonth={onMonth} today={data.asOf} holidays={holidayMap(data)} cellFor={cell} select />
          {ruleDate ? <p className="small muted">{dateFull(ruleDate)} 오후는 이전 화면에서 선택할 수 있습니다.</p> : null}
        </section>
        <aside className="card stack pick-summary">
          <div className="notice">
            <Icon name="info" />
            <div className="stack" style={{ gap: 4 }}>
              <strong>대표 승인이 필요한 신청입니다</strong>
              <span>이택진 대표에게 승인 요청 메일을 보냅니다. 승인 전에는 생일 반차가 확정되지 않습니다.</span>
            </div>
          </div>
          <div className="details stack">
            <strong>{date ? dateFull(date) : "선택 전"}</strong>
            <p>오후 반차 · 0.50일</p>
          </div>
          <label className="stack" style={{ gap: 6 }}>
            <strong className="small">신청 사유</strong>
            <input className="input" value={reason} onChange={(e) => onReason(e.target.value)} placeholder="예: 생일 당일에 팀 일정이 있어요" maxLength={200} />
          </label>
          {error ? <p className="warning small">{error}</p> : null}
          <button className="btn full" type="button" disabled={!canSend} onClick={onSend}>
            {saving ? "보내는 중" : "대표에게 승인 요청 보내기"}
          </button>
          <button className="btn alt" type="button" onClick={onBack} disabled={saving}>
            규칙 날짜로 돌아가기
          </button>
        </aside>
      </div>
    </>
  );
}

/* ===== 03 승인 요청 보냄 / 바로 확정 완료 ===== */
export function BirthdayDoneView({ id, date, reason, pending, mail, notion }: { id: string; date: string; reason: string; pending: boolean; mail: "sent" | "off"; notion: "created" | "failed" }) {
  const sent = mail === "sent";
  return (
    <>
      <section className={`done-hero${pending ? " pending-hero" : ""}`}>
        <Mark name={pending ? "calendar" : "check"} tone="good" />
        <div className="title">
          <div>
            <span className={pending ? "badge tint" : "badge good"}>{pending ? "대표 승인 대기" : "확정됨"}</span>
            <h1>{pending ? "대표 승인을 기다리고 있어요" : "생일 반차가 확정됐어요"}</h1>
            <p className="muted">{pending ? "대표 승인 요청을 접수했습니다." : notion === "created" ? "연차 일정이 노션 통합 캘린더에 등록되었습니다." : "노션 통합 캘린더에 일정을 등록하지 못했습니다."}</p>
          </div>
        </div>
      </section>
      {pending ? (
        <section className="card stack completion">
          <h2>처리 내역</h2>
          <ol className="flow complete">
            <li>
              <Mark name="check" tone="good" />
              <div>
                <h3>요청 보냄</h3>
                <span className="success small">생일 반차 예외 신청을 접수했습니다.</span>
              </div>
            </li>
            <li>
              <Mark name="mail" tone={sent ? "good" : "warn"} />
              <div>
                <h3>대표에게 메일</h3>
                <span className={`${sent ? "success" : "warning"} small`}><Link className="text-link" href={"/leave/annual/mail-preview?" + new URLSearchParams({ kind: "birthday", id })}>{sent ? "이택진 대표에게 승인·반려 요청을 보냈습니다." : "연차대장 오픈 뒤 발송 · 메일 미리보기"}</Link></span>
              </div>
            </li>
            <li>
              <Mark name="calendar" />
              <div>
                <h3>승인 결과 메일 대기</h3>
                <span className="small muted">처리가 끝나면 본인에게 결과를 보냅니다.</span>
              </div>
            </li>
          </ol>
        </section>
      ) : null}
      <section className="completion-summary">
        <div className="stack">
          <h2>{pending ? "보낸 요청" : "신청 내용"}</h2>
          <dl className="facts">
            <div>
              <dt>사용 날짜</dt>
              <dd>{dateFull(date)}</dd>
            </div>
            <div>
              <dt>연차 종류</dt>
              <dd>생일 반차 · 오후</dd>
            </div>
            <div>
              <dt>사용 일수</dt>
              <dd>0.50일</dd>
            </div>
            {reason ? (
              <div>
                <dt>신청 사유</dt>
                <dd>{reason}</dd>
              </div>
            ) : null}
          </dl>
        </div>
        <div className="stack">
          <h2>연차 잔여</h2>
          <div className="rule">
            <dl className="facts">
              <div>
                <dt>연차 차감</dt>
                <dd>0.00일</dd>
              </div>
            </dl>
          </div>
        </div>
      </section>
      {pending ? (
        <p className="muted small">
          <Icon name="info" /> 내 내역의 예정 목록에서는 대표 승인 대기 배지로 표시됩니다.
        </p>
      ) : null}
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
