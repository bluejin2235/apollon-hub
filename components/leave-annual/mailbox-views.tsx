"use client";

// 메일 미리보기 (받은메일함 모양). 시안: UI설계 02_마이너스연차/04 · 03_생일반차/04 · 05_병가/06 · 06_휴일근무/08 · 08_지난날짜/04·05.
// 실제 발송은 LEAVE_MAIL_LIVE=1 로 켜기 전에는 하지 않는다. 여기 내용은 예시 값이다.
import Link from "next/link";
import { useState } from "react";
import { Icon } from "./base";

export type PreviewMail = {
  inbox: string;
  time: string;
  subject: string;
  from?: string;
  to: string;
  intro: string[];
  facts: [string, string][];
  note?: string;
  cta?: { label: string; href: string };
  tone?: "good" | "warn";
};
export type MailKind = "minus" | "birthday" | "sick" | "weekend" | "change";

const FROM = "아폴론이머시브웍스 연차대장";
const H = "/leave/annual/history";

export function mailSet(kind: MailKind, name: string, id = ""): { title: string; mails: PreviewMail[] } {
  const history = (kind?: string) => {
    const query = new URLSearchParams(id ? { id } : kind ? { kind } : {});
    return query.size ? H + "?" + query : H;
  };
  const inbox = (tab: string) => id ? "/leave/annual/inbox?" + new URLSearchParams({ tab, id }) : "/leave/annual/inbox";
  const me = name || "문준호";
  if (kind === "minus") {
    const facts: [string, string][] = [["사용 날짜", "2026년 12월 15일 화요일 ~ 12월 17일 목요일"], ["연차 종류", "연차(종일)"], ["사용 일수", "3.00일"], ["현재 남은 연차 (2026년 기준)", "1.00일"], ["이번 신청으로 늘어나는 마이너스", "2.00일"], ["신청 뒤 누적 마이너스", "2.00일"]];
    return {
      title: "마이너스 연차 메일",
      mails: [
        { inbox: "대표 승인 요청", time: "오전 10:20", subject: "마이너스 연차 승인 요청", to: "이택진 대표", intro: ["마이너스 연차 신청이 접수되었습니다."], facts: facts, cta: { label: "마이너스 신청 보기", href: inbox("negative") } },
        { inbox: "본인에게", time: "오전 10:24", subject: "연차 신청이 확정되었습니다", to: me, intro: [`${me}님, 안녕하세요.`, "대표이사가 승인해 신청하신 연차가 확정되었습니다."], facts, note: "이번 신청으로 늘어나는 마이너스 2.00일은 급여에서 공제합니다. 노션 등록은 오픈 뒤.", cta: { label: "내 내역 보기", href: history() } }
      ]
    };
  }
  if (kind === "birthday") {
    return {
      title: "생일 반차 결과 메일",
      mails: [
        { inbox: "승인", time: "오전 10:24", subject: "생일 반차 예외 신청이 승인되었습니다", to: me, intro: [`${me}님, 안녕하세요.`, "이택진 대표가 생일 반차 예외 신청을 승인했습니다."], facts: [["사용 날짜", "2026년 12월 21일 월요일"], ["연차 종류", "생일 반차 · 오후"], ["사용 일수", "0.50일"]], note: "노션 등록은 오픈 뒤. 연차 잔여에서 차감되지 않습니다.", cta: { label: "신청 결과로 돌아가기", href: history() }, tone: "good" },
        { inbox: "반려", time: "오전 10:24", subject: "생일 반차 예외 신청이 반려되었습니다", to: me, intro: [`${me}님, 안녕하세요.`, "이택진 대표가 생일 반차 예외 신청을 반려했습니다."], facts: [["사용 날짜", "2026년 12월 21일 월요일"], ["연차 종류", "생일 반차 · 오후"], ["사용 일수", "0.50일"], ["반려 사유", "신청하신 날 오후에 팀 전체가 참석하는 고객 발표가 예정되어 있습니다."]], cta: { label: "신청 결과 보기", href: history("birthday_half") }, tone: "warn" }
      ]
    };
  }
  if (kind === "sick") {
    return {
      title: "병가 메일",
      mails: [
        { inbox: "사후 진단서 요청", time: "12월 10일 오전 9시", subject: "병가 사후 진단서를 올려 주세요", to: me, intro: [`${me} 님, 신청한 병가가 끝나 사후 진단서 제출을 요청드립니다.`], facts: [["사용 기간", "2026년 12월 7일 ~ 12월 9일"], ["신청 일수", "3.00일"], ["병가 종류", "그 외"]], note: "내 내역에서 해당 병가의 사후 진단서를 올려 주세요. 지난 날짜의 병가에도 올릴 수 있으며 사후 진단서는 본인과 대표만 볼 수 있습니다.", cta: { label: "사후 진단서 올리기", href: history("sick") } },
        { inbox: "최종 승인 결과", time: "12월 10일 오후 4시", subject: "병가 최종 승인 결과", to: me, intro: [`${me} 님, 대표이사 면담 결과와 사후 진단서를 확인하여 병가를 최종 승인했습니다.`, "연차 1.00일 + 병가 2.00일 · 승인 완료"], facts: [["사용 기간", "2026년 12월 7일 ~ 12월 9일"], ["신청 일수", "3.00일"], ["병가 종류", "그 외"]], note: "확정된 일수를 연차대장에 반영했습니다. 노션 등록은 오픈 뒤.", cta: { label: "승인 결과 보기", href: history("sick") }, tone: "good" }
      ]
    };
  }
  if (kind === "weekend") {
    const base: [string, string][] = [["근무일", "2026년 12월 13일 일요일"], ["프로젝트", "해운대 스카이빔"]];
    return {
      title: "휴일 근무 메일",
      mails: [
        { inbox: "대표 사전 신청 알림", time: "12월 10일", subject: "휴일 근무 사전 신청 알림", to: "이택진 대표", intro: [`${me} 님이 휴일 근무 사전 신청을 보냈습니다.`], facts: base, cta: { label: "메시지함에서 보기", href: inbox("weekendRequest") } },
        { inbox: "사전 신청 알림", time: "12월 10일", subject: "휴일 근무 사전 신청 알림", to: "박지민 (SV) · 콘텐츠기획팀 팀장 · 대표이사", intro: [`${me} 님이 휴일 근무 사전 신청을 보냈습니다. 박지민 님이 사전 신청을 검토합니다.`], facts: [["신청자", `${me} · 콘텐츠기획팀 매니저`], ...base, ["사전 승인자", "박지민"], ["예상 근무 시간", "8시간"], ["사유", "현장 미디어 연출 점검과 시운전을 진행합니다."]], cta: { label: "전사 연차대장 보기", href: "/leave/annual" } },
        { inbox: "사전 신청 결과", time: "12월 10일", subject: "휴일 근무 사전 신청 결과", to: me, intro: ["휴일 근무 사전 신청 결과를 알려드립니다."], facts: [["신청자", me], ...base, ["결과", "승인됨"], ["안내", "승인된 날짜에 휴일 근무를 진행해 주세요."]], cta: { label: "신청 결과 보기", href: history("weekend") }, tone: "good" },
        { inbox: "담당자 사본", time: "12월 10일", subject: "휴일 근무 사전 신청 결과", to: "이택진 대표 · 프로젝트 SV·CD · 콘텐츠기획팀 팀장", intro: ["휴일 근무 사전 신청 처리 결과를 공유합니다."], facts: [["신청자", me], ...base, ["결과", "승인됨"]], cta: { label: "메시지함에서 보기", href: "/leave/annual/inbox" }, tone: "good" },
        { inbox: "보고 요청", time: "12월 14일", subject: "휴일 근무 보고 요청", to: me, intro: ["휴일 근무 다음 날까지 보고가 접수되지 않아 안내드립니다."], facts: [...base, ["보고할 내용", "실제 근무 시간과 업무 내용"]], cta: { label: "보고하기", href: history("weekend") } },
        { inbox: "리프레시 부여", time: "12월 14일", subject: "리프레시 부여 결과", to: me, intro: ["휴일 근무 보고가 승인됐습니다. 사용 기한 안에 쓰지 않은 리프레시는 소멸합니다."], facts: [...base, ["실제 근무 시간", "8시간"], ["부여 일수", "1.50일"], ["사용 기한", "2027년 3월 13일 토요일까지"]], cta: { label: "내 내역 보기", href: history() }, tone: "good" }
      ]
    };
  }
  const orig: [string, string][] = [["원래 연차 날짜", "2026년 12월 3일 목요일"], ["연차 종류", "오후 반차 · 0.50일"]];
  return {
    title: "지난 연차 수정 요청 메일",
    mails: [
      { inbox: "대표 요청 메일", time: "오전 10:24", subject: "지난 연차 수정 요청이 도착했습니다", to: "이택진 대표", intro: ["이택진 대표님, 안녕하세요.", `${me}님이 지난 연차 기록의 수정을 요청했습니다.`], facts: [["신청자", `${me} · 콘텐츠기획팀 매니저`], ...orig, ["요청 사유", "실제 연차를 사용한 날짜는 12월 4일입니다. 연차대장에 12월 3일로 기록되어 날짜 수정을 요청합니다."]], cta: { label: "메시지함에서 처리하기", href: inbox("changes") } },
      { inbox: "날짜 변경 완료", time: "오전 11:10", subject: "지난 연차 날짜가 변경되었습니다", to: me, intro: [`${me}님, 안녕하세요.`, "요청하신 대로 연차대장의 연차 날짜를 바꿨어요."], facts: [...orig, ["바뀐 연차 날짜", "2026년 12월 4일 금요일"]], cta: { label: "지난 연차 내역 보기", href: history() }, tone: "good" },
      { inbox: "취소 완료", time: "오전 11:10", subject: "지난 연차가 취소되었습니다", to: me, intro: [`${me}님, 안녕하세요.`, "취소한 연차의 0.50일이 남은 연차에 돌아왔어요."], facts: [["취소한 연차 날짜", "2026년 12월 3일 목요일"], ["연차 종류", "오후 반차 · 0.50일"], ["돌아온 연차", "0.50일"]], cta: { label: "지난 연차 내역 보기", href: history() }, tone: "good" },
      { inbox: "요청 거절", time: "오전 11:10", subject: "지난 연차 수정 요청이 거절되었습니다", to: me, intro: [`${me}님, 안녕하세요.`, "기존 연차 기록이 유지됩니다."], facts: [...orig, ["거절 사유", "요청하신 날짜의 근태 기록에서 연차 사용을 확인할 수 없었습니다."]], cta: { label: "지난 연차 내역 보기", href: history() }, tone: "warn" }
    ]
  };
}

export function MailPreviewView({ name, title, mails }: { name: string; title: string; mails: PreviewMail[] }) {
  const [sel, setSel] = useState(0);
  const m = mails[sel] ?? mails[0];
  return (
    <>
      <header className="mail-toolbar">
        <Icon name="mail" />
        <strong>사내 메일</strong>
        <span>
          {title} · {name}
        </span>
      </header>
      <main className="mail-workspace">
        <aside className="mail-inbox">
          <h1>받은메일함</h1>
          {mails.map((x, i) => (
            <button key={x.subject + i} type="button" className="mail-selected" aria-current={i === sel ? "true" : undefined} onClick={() => setSel(i)} style={i === sel ? { width: "100%", textAlign: "left" } : { width: "100%", textAlign: "left", background: "transparent", boxShadow: "none", borderColor: "transparent" }}>
              <div className="between">
                <strong>{x.inbox}</strong>
                <time>{x.time}</time>
              </div>
              <p>{x.subject}</p>
            </button>
          ))}
          <p className="small muted" style={{ marginTop: 12 }}>
            예시 내용입니다. 실제 메일은 연차대장을 연 뒤에 발송됩니다.
          </p>
        </aside>
        <article className="mail-open">
          <header>
            <h2>{m.subject}</h2>
            <p>
              <strong>보낸 사람</strong> {m.from ?? FROM}
            </p>
            <p>
              <strong>받는 사람</strong> {m.to}
            </p>
          </header>
          <div className="stack mail-letter">
            {m.intro.map((t) => (
              <p key={t}>{t}</p>
            ))}
            <div className="details stack">
              <dl className="facts">
                {m.facts.map(([k, v]) => (
                  <div key={k}>
                    <dt>{k}</dt>
                    <dd>{v}</dd>
                  </div>
                ))}
              </dl>
            </div>
            {m.note ? <p className="small muted">{m.note}</p> : null}
            {m.cta ? (
              <div>
                <Link className="btn" href={m.cta.href}>
                  {m.cta.label}
                </Link>
              </div>
            ) : null}
            <p className="small muted">아폴론이머시브웍스 · 사내 허브</p>
          </div>
        </article>
      </main>
    </>
  );
}
