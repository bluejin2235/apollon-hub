"use client";

import Link from "next/link";
import { dateFull, type MyLeave, type PendingLeave } from "@/lib/leave/annual";
import { AUTO_BIRTHDAY_REASON, birthdayLabel } from "@/lib/leave/birthday";
import { Title } from "./base";

export function BirthdayRuleView({ birthday, ruleDate, existing, upcoming, saving, error, onConfirm, onManage, onBack }: {
  birthday: string | null;
  ruleDate: string | null;
  existing?: MyLeave | PendingLeave;
  upcoming: MyLeave[];
  saving: boolean;
  error: string | null;
  onConfirm: () => void;
  onManage: (leave: MyLeave, mode: "edit" | "cancel") => void;
  onBack: () => void;
}) {
  const status = existing && "status" in existing
    ? { cancelled: "취소됨", rejected: "반려됨", requested: "기존 신청 승인 대기" }[existing.status]
    : "등록됨";
  return <>
    <button type="button" className="text-link back" onClick={onBack}>종류 고르기</button>
    <Title h="생일 반차" p={birthday ? `등록된 생일은 ${birthdayLabel(birthday)}입니다.` : "생일이 등록되지 않았습니다. 관리자에게 알려 주세요."} />
    <section className="card stack">
      <p>생일 당일 오후로 자동 등록됩니다. 생일이 주말·공휴일·전사연휴이면 직전 금요일 오후로, 그 금요일도 휴무일이면 그 앞의 가장 가까운 근무일 오후로 등록됩니다.</p>
      <p>오늘 이후 일정은 같은 해 근무일로 직접 바꾸거나 취소할 수 있습니다. 지난 일정은 내 연차에서 사유를 적어 대표에게 수정 요청을 보내세요.</p>
      <p>연차 차감은 없으며, 취소한 해에는 다시 등록되지 않습니다.</p>
      {upcoming.map((leave) => <div className="details stack" key={leave.id}>
        <strong>{leave.requestReason === AUTO_BIRTHDAY_REASON ? "자동 등록됨" : "등록됨"} · {dateFull(leave.startOn)} 오후</strong>
        <div className="actions">
          <button className="btn alt" type="button" onClick={() => onManage(leave, "edit")} disabled={saving}>날짜 바꾸기</button>
          <button className="btn danger-outline" type="button" onClick={() => onManage(leave, "cancel")} disabled={saving}>취소</button>
        </div>
      </div>)}
      {existing && !upcoming.some((leave) => leave.id === existing.id) ? <p className="notice">
        {status} · <Link className="text-link" href={`/leave/annual/history?kind=birthday_half&id=${existing.id}`}>{dateFull(existing.startOn)} 오후</Link>
      </p> : null}
      {ruleDate && !existing && !upcoming.length ? <div className="actions">
        <strong className="birthday-rule-date">{dateFull(ruleDate)} 오후</strong>
        <button className="btn" type="button" disabled={saving} onClick={onConfirm}>{saving ? "신청 중" : "생일 반차 신청"}</button>
      </div> : null}
      {birthday && !ruleDate && !existing && !upcoming.length ? <p className="notice">올해 생일 반차 기준일이 지났습니다.</p> : null}
      {error ? <p role="alert" className="warning">{error}</p> : null}
    </section>
  </>;
}
