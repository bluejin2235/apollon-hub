import { Fragment } from "react";
import "./process-card.css";

type Kind = "annual" | "half" | "congrats" | "menstrual" | "health_check" | "sick" | "weekend";
type Row = [label: string, request: string, approval: string, result: string];
const before: Row = ["사용 전 수정", "본인이 직접 수정·취소", "-", "바로 반영"];
const after: Row = ["사용 후 수정", "수정 요청 + 사유", "대표이사 승인", "승인 뒤 반영"];
const minus: Row = ["마이너스 등록", "신청 + 급여 공제 동의", "대표이사 승인", "승인 뒤 확정"];
const standardReject = "사유와 함께 본인에게 알림 · 마이너스는 신청 안 됨 · 수정은 원래 기록 그대로";
const content: Record<Kind, { name: string; rule: string; rows: Row[]; reject: string }> = {
  annual: { name: "연차", rule: "1일 단위", rows: [["등록", "연차 신청 (본인)", "-", "바로 확정"], minus, before, after], reject: standardReject },
  half: { name: "반차", rule: "오전·오후 0.5일", rows: [["등록", "반차 신청 (본인)", "-", "바로 확정"], minus, before, after], reject: standardReject },
  congrats: { name: "경조 휴가", rule: "연차 차감 없음 · 일수는 규정에 따라 자동 계산", rows: [["등록", "경조 신청 (본인·종류·날짜·사유)", "-", "바로 확정"], before, after], reject: "사유와 함께 본인에게 알림 · 원래 날짜 그대로" },
  menstrual: { name: "보건 휴가", rule: "한 달에 1일 · 오늘 또는 내일만", rows: [["등록", "보건 휴가 신청 (본인)", "-", "바로 확정"], before, after], reject: "사유와 함께 본인에게 알림 · 수정은 원래 기록 그대로" },
  health_check: { name: "건강검진 반차", rule: "오전·오후 0.5일 · 연차 차감 없음", rows: [["등록", "건강검진 반차 신청 (본인)", "-", "바로 확정"], before, after], reject: "사유와 함께 본인에게 알림 · 수정은 원래 기록 그대로" },
  sick: { name: "병가", rule: "업무 외 병가 · 통상임금 50%", rows: [
    ["등록", "병가 신청 (기간·사유)", "대표이사 면담 → 사후 진단서 → 대표이사 최종 승인", "최종 승인 뒤 확정"],
    ["등록 순서", "① 병가 신청 (기간·사유) → ② 대표이사 면담", "③ 병가 종료 후 사후 진단서 → ④ 대표이사 최종 승인", "확정"],
    ["확정 뒤 수정", after[1], after[2], after[3]],
  ], reject: "사유와 함께 본인에게 알림 · 병가 안 됨 · 수정은 원래 기록 그대로" },
  weekend: { name: "휴일 근무", rule: "토·일·공휴일 · 사전 신청 시 팀장·파트장·SV(프로젝트)·대표이사에게 알림", rows: [
    ["① 사전", "사전 신청 (본인·프로젝트 코드·장소·사유)", "사전 승인 · 프로젝트 SV\n미지정 또는 본인 신청 · 대표이사", "휴일 근무 가능"],
    ["② 보고", "근무 보고 (본인·휴일 근무 후·시간·내용)", "1차 승인 (사전 승인한 사람)\n최종 승인 (대표이사·인정 시간 조정)\n대표이사가 사전 승인한 건은 한 번에 처리", "리프레시 확정 (연차에 반영)"],
    ["근무 전 수정", "본인이 직접 취소 · 변경하려면 새 사전 신청", "-", "바로 반영"],
    ["확정 뒤 수정", "수정 요청 + 사유", "대표이사 승인", "승인 뒤 반영 · 리프레시 다시 계산"],
  ], reject: "사유와 함께 본인에게 알림 · 사전 반려는 휴일 근무 안 함 · 보고 반려(1차·최종)는 근무 보고 다시 · 수정 반려는 원래 기록 그대로" },
};
const stages = ["신청", "승인", "확정"];

export function ProcessCard({ kind }: { kind: Kind }) {
  const { name, rule, rows, reject } = content[kind];
  return (
    <section className="leave-process" aria-label={name + " 승인 확정 프로세스"}>
      <h2>{name} 승인 확정 프로세스</h2>
      <p>{rule}</p>
      <div className="leave-process-head" aria-hidden="true">
        <span />{stages.map((stage, i) => <span key={stage}>{stage}{i < 2 && <b>›</b>}</span>)}
      </div>
      {rows.map(([label, ...cells], index) => (
        <div key={label} className={`leave-process-row${index === 0 ? " leave-process-primary" : ""}`}>
          <strong className="leave-process-label">{label}</strong>
          {cells.map((cell, i) => (
            <div key={stages[i]} className={`leave-process-cell${i === 2 ? " leave-process-result" : ""}`}>
              <strong className="leave-process-mobile-label">{stages[i]}</strong>
              {cell.split(/(대표이사|SV)/).map((part, j) => part === "대표이사" || part === "SV"
                ? <span key={j} className={part === "SV" ? "leave-process-sv" : "leave-process-ceo"}>{part}</span>
                : <Fragment key={j}>{part}</Fragment>)}
            </div>
          ))}
        </div>
      ))}
      <footer><strong>반려 시</strong> {reject}</footer>
    </section>
  );
}
