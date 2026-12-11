"use client";

// 연차 사용 촉진 화면 (시안: Z:\13 Working\연차대장\UI설계\07_연차촉진). 취업규칙 48조 1항 ①.
import Link from "next/link";
import { Icon } from "./base";
import { dateFull, dateShort, fmt, type AnnualOverview } from "@/lib/leave/annual";

export type PromoMode = "jul" | "jan";
const KIND_TEXT: Record<string, string> = { annual: "연차", half_am: "오전 반차", half_pm: "오후 반차" };

export const promoDeadline = (year: number, mode: PromoMode): string => `${year}-${mode === "jul" ? "07" : "01"}-11`;
export const promoRemaining = (d: AnnualOverview, mode: PromoMode): number => (mode === "jan" ? d.balance.carry : Math.max(0, d.balance.remaining - d.balance.carry));
const what = (m: PromoMode) => (m === "jan" ? "이월 연차" : "올해 연차");

/* ===== 03·04 사용 시기 알리기 (기한이 지나면 04 모양) ===== */
export function PromotionView({ data, mode, onMode }: { data: AnnualOverview; mode: PromoMode; onMode: (m: PromoMode) => void }) {
  const year = +data.asOf.slice(0, 4);
  const deadline = promoDeadline(year, mode);
  const overdue = data.asOf > deadline;
  const left = Math.max(0, Math.round((Date.parse(`${deadline}T00:00:00Z`) - Date.parse(`${data.asOf}T00:00:00Z`)) / 86400000));
  const remain = promoRemaining(data, mode);
  const total = mode === "jan" ? data.balance.carry : data.balance.grant;
  const used = Math.max(0, total - remain);
  const planned = data.mine.filter((m) => m.startOn >= data.asOf);
  return (
    <>
      <div className="title">
        <h1>{overdue ? "기한 지남 알림" : "사용 시기 알리기"}</h1>
      </div>
      <nav className="history-tabs" aria-label="촉진 시기">
        <a href="#jul" aria-current={mode === "jul" ? "page" : undefined} onClick={(e) => (e.preventDefault(), onMode("jul"))}>
          7월 올해 연차
        </a>
        <a href="#jan" aria-current={mode === "jan" ? "page" : undefined} onClick={(e) => (e.preventDefault(), onMode("jan"))}>
          1월 이월 연차
        </a>
      </nav>
      <div className={overdue ? "notice warn" : "notice"}>
        <Icon name={overdue ? "info" : "calendar"} />
        <div>
          <h2>{overdue ? "기한이 지났어요. 지금 날짜를 골라 신청해 주세요" : `사용 시기를 ${dateShort(deadline)}까지 알려 주세요`}</h2>
          <p>{mode === "jan" ? "이월 연차는 6월 30일에 소멸해요." : `남은 ${what(mode)}를 쓸 날짜를 정해 주세요.`}</p>
        </div>
      </div>
      <div className="completion-summary">
        <div className="stack">
          <h2>남은 {what(mode)}</h2>
          <p className="big num accent">{fmt(remain)}</p>
          <dl className="facts">
            <div>
              <dt>총 발생</dt>
              <dd>{fmt(total)}</dd>
            </div>
            <div>
              <dt>사용</dt>
              <dd>{fmt(used)}</dd>
            </div>
            <div>
              <dt>남은</dt>
              <dd>{fmt(remain)}</dd>
            </div>
          </dl>
        </div>
        <div className="stack">
          <div className="between">
            <h2>사용 시기 알리기</h2>
            <span className="badge tint">{overdue ? "기한 지남" : `${left}일 남음`}</span>
          </div>
          <dl className="facts">
            <div>
              <dt>알리는 기한</dt>
              <dd>{dateShort(deadline)}</dd>
            </div>
            {mode === "jan" ? (
              <div>
                <dt>소멸일</dt>
                <dd>6월 30일</dd>
              </div>
            ) : null}
          </dl>
          <div className="rule">
            <Link className="btn" href="/leave/annual/new">
              날짜 골라 신청하기
            </Link>
          </div>
        </div>
      </div>
      {planned.length > 0 ? (
        <section className="card stack completion">
          <div className="between">
            <h2>예정 휴가</h2>
            <span className="badge good">
              <Icon name="check" />이미 신청했어요
            </span>
          </div>
          {planned.slice(0, 5).map((m) => (
            <div key={m.id} className="between rule">
              <div className="row">
                <strong>{dateFull(m.startOn).replace(/^\d+년 /, "")}</strong>
                <span className="muted">{KIND_TEXT[m.type] ?? "휴가"}</span>
              </div>
              <span className="num">{fmt(m.days)}</span>
            </div>
          ))}
        </section>
      ) : null}
      <div className="actions" style={{ marginTop: 16 }}>
        <Link className="btn alt" href={`/leave/annual/promotion/mail?mode=${mode}`}>
          촉진 메일 보기
        </Link>
      </div>
    </>
  );
}
/* ===== 01·02 촉진 메일 미리보기 ===== */
export function PromotionMailView({ data, mode }: { data: AnnualOverview; mode: PromoMode }) {
  const year = +data.asOf.slice(0, 4);
  const deadline = promoDeadline(year, mode);
  const remain = promoRemaining(data, mode);
  const title = `[연차 사용 촉진] ${what(mode)} ${fmt(remain)} 남았습니다`;
  return (
    <>
      <header className="mail-toolbar">
        <Icon name="mail" />
        <strong>사내 메일</strong>
        <span>{data.me.name}</span>
      </header>
      <main className="mail-workspace">
        <aside className="mail-inbox">
          <h1>받은메일함</h1>
          <div className="mail-selected" aria-current="true">
            <div className="between">
              <strong>연차대장</strong>
              <time>{mode === "jul" ? "7월 1일 오전 9시" : "1월 1일 오전 9시"}</time>
            </div>
            <p>{title}</p>
          </div>
        </aside>
        <article className="mail-open">
          <header>
            <h2>{title}</h2>
            <p>
              <strong>보낸 사람</strong> 아폴론이머시브웍스 연차대장
            </p>
            <p>
              <strong>받는 사람</strong> {data.me.name}
              {data.me.dept ? ` · ${data.me.dept}` : ""}
              {data.me.position ? ` ${data.me.position}` : ""}
            </p>
          </header>
          <div className="stack mail-letter">
            <p>{data.me.name} 님, 안녕하세요.</p>
            <p>취업규칙 제48조 제1항 ①에 따라 남은 연차 일수를 알려 드립니다.</p>
            <div className="details stack">
              <span className="small muted">남은 {what(mode)}</span>
              <strong className="accent" style={{ fontSize: 34 }}>{fmt(remain)}</strong>
              <dl className="facts">
                <div>
                  <dt>사용 시기 알리는 기한</dt>
                  <dd>{dateShort(deadline)}까지</dd>
                </div>
                {mode === "jan" ? (
                  <div>
                    <dt>소멸일</dt>
                    <dd>6월 30일</dd>
                  </div>
                ) : null}
              </dl>
            </div>
            <p>메일을 받은 날부터 10일 안에 남은 연차를 쓸 날짜를 정해 회사에 알려 주세요.</p>
            <div>
              <Link className="btn" href={`/leave/annual/promotion?mode=${mode}`}>
                사용 시기 알리기
              </Link>
            </div>
          </div>
        </article>
      </main>
    </>
  );
}
