import type { ReactNode } from "react";
import { CONGRATS_TABLE } from "@/lib/leave/congrats";
import { refreshDaysForHours } from "@/lib/leave/calc";
import { LEAVE_REFRESH_12H_FROM } from "@/lib/leave/rules";
import { Title } from "./base";

const refreshFlow = [
  "사전 신청",
  "사전 승인",
  "근무",
  "근무 보고",
  "1차 승인",
  "대표이사 최종 승인·인정 시간 확정",
  "리프레시 부여(다음 날부터 사용)",
  "만료 1개월 전 메일",
  "만료일 지나면 자동 소멸"
];

const topics = [
  ["annual", "연차"],
  ["carryover", "전년 이월"],
  ["holiday-work", "휴일근무 · 리프레시"],
  ["congrats", "경조"],
  ["birthday", "생일 반차"],
  ["sick", "병가"],
  ["statutory", "출산·생리 등 법정 휴가"],
  ["applications", "신청·승인 방법"]
] as const;

function RulesTable({ label, headers, rows }: { label: string; headers: string[]; rows: [string, ...ReactNode[]][] }) {
  return (
    <div className="tablebox" tabIndex={0} role="region" aria-label={label}>
      <table className="staff-balances-table">
        <thead><tr>{headers.map((header) => <th key={header} scope="col">{header}</th>)}</tr></thead>
        <tbody>{rows.map(([first, ...cells]) => (
          <tr key={first}>
            <th scope="row">{first}</th>
            {cells.map((cell, index) => <td key={headers[index + 1]}>{cell}</td>)}
          </tr>
        ))}</tbody>
      </table>
    </div>
  );
}

function Topic({ index, source, children }: { index: number; source: string; children: ReactNode }) {
  const [id, title] = topics[index];
  return (
    <section className="card stack" aria-labelledby={id} id={id === "holiday-work" ? "refresh" : undefined} style={id === "holiday-work" ? { scrollMarginTop: 72 } : undefined}>
      <h2 id={id} tabIndex={-1}>{index + 1}. {title}</h2>
      {children}
      <p className="small muted">출처: {source}</p>
    </section>
  );
}

function Example({ children }: { children: ReactNode }) {
  return <p className="details"><span className="badge tint">예시</span> {children}</p>;
}

export function RulesView() {
  return (
    <article className="stack leave-rules">
      <Title h="연차 규정" />
      <nav className="card stack" aria-labelledby="rules-toc" id="faq" style={{ scrollMarginTop: 72 }}>
        <h2 id="rules-toc">목차</h2>
        <ol className="rules-toc">
          {topics.map(([id, title], index) => <li key={id}><a className="text-link" href={`#${id}`}>{index + 1}. {title}</a></li>)}
        </ol>
      </nav>

      <Topic index={0} source="취업규칙 제46조 제1~5항·제7항, 「신규 협업툴 이용 가이드 - 아폴론 커뮤니티」의 유형 항목">
        <RulesTable label="연차 발생과 사용 단위" headers={["구분", "기준"]} rows={[
          ["1년간 80% 이상 출근", "유급휴가 15일"],
          ["1년간 80% 미만 출근", "개근한 1개월마다 유급휴가 1일"],
          ["입사 첫해(계속근로 1년 미만)", "1개월 개근할 때마다 유급휴가 1일"],
          ["3년 이상 근속", "최초 1년을 초과하는 계속 근로연수 매 2년마다 1일 가산. 가산분을 포함한 총 한도는 25일"],
          ["사용 단위", "연차 1일, 오전 반차 또는 오후 반차 0.5일"]
        ]} />
        <p>업무상 부상·질병으로 휴업한 기간, 산전 후·유사산휴가로 휴업한 기간, 육아휴직으로 휴업한 기간은 연차 발생 기준을 적용할 때 출근한 것으로 봅니다.</p>
        <p>연차는 별도로 정하는 바에 따라 회계연도 단위로 부여할 수 있습니다. 사원이 신청한 날에 부여하되, 사업 운영에 막대한 지장이 있는 경우 회사가 시기를 변경할 수 있습니다.</p>
        <Example>1년간 80% 이상 출근했고 근속 5년이면 기본 15일에 2일을 더해 17일입니다.</Example>
      </Topic>

      <Topic index={1} source="「연차 및 리프레시 관련 공지」의 연차사용기한, 허브 연차대장 계산">
        <RulesTable label="전년 이월 기준" headers={["구분", "기준"]} rows={[
          ["이월 대상", "전년도에 사용하지 않은 연차"],
          ["사용 기한", "다음 해 6월 30일까지"],
          ["사용 순서", "리프레시 → 전년 이월 → 올해 부여. 리프레시는 기한이 빠른 건부터 차감"],
          ["소멸", "6월 30일까지 사용하지 않은 이월 잔여분은 소멸"]
        ]} />
        <Example>사용 가능한 리프레시 1.5일, 이월 5.5일, 올해 부여 17일이 있을 때 2일을 쓰면 리프레시에서 1.5일, 이월에서 0.5일을 차감합니다. 이월 5일과 올해 부여 17일이 남습니다.</Example>
      </Topic>

      <Topic index={2} source="취업규칙 제33조 제1항·제35조 제2항·제36조·제43~45조, 노션 「APOLLON 2026 연차대장」 리프레시 부여 규정(26.10.20 적용), 옛 공지 이력(1개월·1분기), 허브 휴일근무 처리 흐름·연차대장 계산">
        <p>회사는 업무상 필요한 경우 본인의 동의를 받아 휴일근무를 명할 수 있습니다. 1주 동안 소정 근로일을 개근하면 일요일이 유급주휴일이며, 업무상 필요 등에 따라 사원대표와 서면으로 합의하면 다른 날로 정할 수 있습니다. 토요일은 무급휴무일입니다.</p>
        <p>사원대표와 서면합의가 있으면 연장·야간·휴일근로에 대해 지급되는 임금에 갈음해 리프레시 휴가를 부여할 수 있습니다. 휴일 자체를 다른 날로 변경하는 경우에도 사원대표와 서면합의하며, 서면합의서에 최소 2주 전에 대체할 날을 지정하는 등 절차를 정할 수 있습니다.</p>
        <p>휴일근무는 신청만으로 인정되지 않습니다. 근무 뒤 시간과 업무 내용을 보고하면 대표이사가 실제 결과물과 업무 내용을 확인해 근무 시간을 인정합니다. 리프레시는 대표이사가 인정한 근무 시간을 기준으로 규정에 따라 부여됩니다.</p>
        <p>식사시간을 포함한 휴식시간은 근무시간에서 뺍니다.</p>
        <ol role="list" aria-label="휴일근무와 리프레시 처리 흐름" style={{ display: "flex", flexWrap: "wrap", alignItems: "center", listStyle: "none", gap: 8, padding: 0 }}>
          {refreshFlow.map((step, index) => (
            <li key={step} style={{ display: "flex", alignItems: "center", gap: 8, maxWidth: "100%" }}>
              {index > 0 && <span aria-hidden="true">→</span>}
              <span style={{ background: "var(--paper)", border: "1px solid var(--line)", borderRadius: 8, padding: "8px 12px" }}>{step}</span>
            </li>
          ))}
        </ol>
        <p>사전 신청은 팀장, 지정된 파트장, 프로젝트 SV, 대표이사에게 알립니다. 프로젝트 코드에 지정된 SV가 메시지함에서 사전 승인합니다. SV가 없거나, 프로젝트를 지정하지 않았거나, SV가 본인인 경우 대표이사가 사전 승인합니다.</p>
        <p>근무 보고는 사전 승인자가 1차 승인하고 대표이사가 인정 시간을 조정해 최종 승인하면 리프레시가 확정됩니다. 대표이사가 사전 승인한 건은 보고 화면에서 1차 승인과 최종 승인을 한 번에 처리합니다.</p>
        <RulesTable label="리프레시 부여 일수와 기한" headers={["구분", "기준"]} rows={[
          ["4시간 미만", `${refreshDaysForHours(3, LEAVE_REFRESH_12H_FROM)}일`],
          ["4시간 이상 8시간 미만", `${refreshDaysForHours(4, LEAVE_REFRESH_12H_FROM)}일`],
          ["8시간 이상 12시간 미만", `${refreshDaysForHours(8, LEAVE_REFRESH_12H_FROM)}일`],
          ["12시간 이상", <>{refreshDaysForHours(12, LEAVE_REFRESH_12H_FROM)}일<br /><span className="small muted">{LEAVE_REFRESH_12H_FROM} 근무부터</span></>],
          ["사용 기한", "휴일 근무 다음 날부터 3개월"],
          ["소멸", "사용 기한이 지난 잔여분은 소멸"]
        ]} />
        <p><a className="text-link" href="#carryover">사용 순서</a></p>
        <Example>1월 10일 근무 → 1월 11일부터 사용 → 3월 11일 알림 메일(만료일 30일 전) → 4월 10일까지 사용 → 4월 11일부터 소멸</Example>
      </Topic>

      <Topic index={3} source="「02 연차 및 휴가 가이드」 8판의 경조 휴가, 취업규칙 제50조">
        <p>경조 휴가는 유급입니다. 경조 휴가 지원 대상은 정직원이며, 수습·계약직은 경조사비를 제외한 나머지를 지원받습니다.</p>
        <RulesTable label="경조 휴가 일수" headers={["구분", "경조 해당자", "일수"]} rows={CONGRATS_TABLE.map(({ event, who, days }) => [event, who, `${days}일`])} />
        <RulesTable label="경조 휴가 사용 조건" headers={["구분", "사용 조건"]} rows={[
          ["일반 경조 휴가", "경조사일부터 연속 사용하며 휴일·휴무일도 일수에 포함합니다. 이월할 수 없습니다."],
          ["1일 경조 휴가", "경조사일이 평일인 경우에 적용합니다."]
        ]} />
        <p>배우자 출산: 10일, 최대 3번 나눠 쓸 수 있으며, 출산일부터 120일 안에 모두 써야 합니다. 휴일은 일수에서 뺍니다.</p>
        <p>경조사 발생 시 본인 또는 동료가 회사에 신청·연락할 수 있습니다.</p>
        <Example>배우자 출산휴가 10일은 4일, 3일, 3일로 나누어 쓰면 총 3회입니다.</Example>
      </Topic>

      <Topic index={4} source="「신규 협업툴 이용 가이드 - 아폴론 커뮤니티」의 유형 항목">
        <p>생일 당일 오후 반차를 매년 1월 1일에 자동 등록합니다. 생일이 주말·공휴일·전사연휴이면 직전 금요일 오후에, 그 금요일도 휴무일이면 그 앞의 가장 가까운 근무일 오후에 사용합니다.</p>
        <p>연차는 차감하지 않습니다. 같은 해 근무일로 날짜를 바꾸려면 내 연차에서 사유를 적어 수정 요청을 보내세요. 대표가 메시지함의 수정 요청 탭에서 승인하면 새 날짜가 반영됩니다.</p>
        <p>지난 일정은 사유를 적어 수정 요청을 보내면 대표 승인 후 반영됩니다.</p>
      </Topic>

      <Topic index={5} source="「02 연차 및 휴가 가이드」 8판의 병가·허브에서의 병가 처리, 취업규칙 제52조 제3항, 허브 병가 처리 흐름">
        <RulesTable label="병가 기간과 급여" headers={["구분", "대상과 기간", "병가분 급여"]} rows={[
          ["업무 관련 질병·부상", "요양으로 정상 근로가 가능하다고 판단되는 시점까지", "통상임금의 70%. 산재보험으로 70% 이상 보전되면 회사 지급 없음, 70% 미만이면 차액 지급"],
          ["비업무 질병·부상", "1회 연속 최대 2개월, 연 통합 60일입니다.", "원칙은 무급입니다. 단, 수술(단순 미용 제외) 또는 1주일 이상 장기입원으로 진단서를 제출한 경우 회사가 병가로 처리할 수 있으며, 해당 병가 일수에는 통상임금의 50%를 지급합니다."]
        ]} />
        <p>감기나 일반 질병은 연차를 사용합니다. 비업무 병가는 잔여연차를 먼저 소진하고 나머지를 병가로 신청하는 것이 원칙입니다. 업무 연관성에 이견이 있으면 근로자가 입증합니다.</p>
        <p>허브 병가 단계는 병가 신청(기간·사유) → 대표이사 면담 → 사후 진단서 → 대표이사 최종 승인입니다. 사후 진단서는 병가가 끝난 뒤 제출하며, 대표이사는 진단서와 면담 결과를 확인한 뒤 최종 승인합니다. 상해나 질병으로 1주 이상 계속 결근한 경우 검진의사의 진단서를 첨부해야 합니다.</p>
        <p>대표는 건별로 연차와 병가 일수를 나눌 수 있습니다. 나누는 과정·사유·급여 비율은 본인과 대표만 보며, 전사 일정에는 연차와 병가로 나뉜 일수가 표시됩니다.</p>
        <Example>3월 수술로 45일을 연속 사용했다면 9월 재신청 시 그해 남은 한도는 15일입니다.</Example>
      </Topic>

      <Topic index={6} source="취업규칙 제27조(육아휴직)·제28조(가족돌봄휴직)·제50조·제51조·제54~56조">
        <RulesTable label="법정 휴가 및 관련 제도" headers={["제도", "기간과 조건"]} rows={[
          ["출산전후휴가", "90일, 미숙아 출산 시 100일, 다태아는 120일. 출산 후에는 45일 이상, 다태아는 60일 이상을 배정합니다. 유산 경험 등 근로기준법 시행령이 정하는 사유로 청구하면 출산 전에 나누어 쓸 수 있으며, 출산 후 기간은 연속 45일 이상, 다태아는 연속 60일 이상입니다."],
          ["유산 또는 사산 시 휴가", "사원이 청구하면 유산 또는 사산한 날로부터 임신 기간에 따라 부여합니다. 11주 이내 5일, 12~15주 10일, 16~21주 30일, 22~27주 60일, 28주 이상 90일까지입니다. 모자보건법에서 허용되지 않는 인공중절 수술은 제외합니다."],
          ["배우자 출산휴가", "경조 항목의 배우자 출산휴가 기준을 적용합니다."],
          ["생리휴가", "여성 사원이 청구하면 월 1일 무급으로 부여합니다."],
          ["난임치료휴가", "인공수정 또는 체외수정 등 난임치료를 위해 신청하면 연간 6일 이내로 부여하며 최초 2일은 유급입니다."],
          ["태아검진 시간의 허용 등", "임산부 정기건강진단에 필요한 시간을 청구하면 허용하며, 그 시간을 이유로 임금을 삭감하지 않습니다."]
        ]} />
        <p>관련 제도로 취업규칙에 「육아휴직」과 「가족돌봄휴직」이 있습니다.</p>
        <Example>난임치료휴가를 6일 사용하면 그중 최초 2일이 유급입니다.</Example>
      </Topic>

      <Topic index={7} source="취업규칙 제46조 제6항·제48조·제53조, 「아폴론 커뮤니티」와 「신규 협업툴 이용 가이드 - 아폴론 커뮤니티」">
        <p>연차·반차·경조·병가·생리 휴가·휴일 근무는 한국시간 기준 시작일(휴일 근무는 근무일)이 오늘이거나 이후면 본인이 승인 없이 수정·취소할 수 있으며, 지난 건은 사유를 적어 수정 요청을 보내고 대표가 승인하면 반영됩니다.</p>
        <p>일반 연차·반차와 경조 휴가는 신청 즉시 확정됩니다. 잔여를 넘는 연차·반차는 급여 공제에 동의해 신청하고, 대표이사가 승인하면 확정되어 잔여에 반영됩니다.</p>
        <p>생리 휴가는 승인과 알림 없이 바로 확정됩니다. 병가 단계는 병가 신청(기간·사유) → 대표이사 면담 → 사후 진단서 → 대표이사 최종 승인입니다.</p>
        <p>반려할 때는 사유를 반드시 입력하며 본인에게 사유와 함께 알립니다. 수정 요청이 반려되면 원래 기록을 유지합니다.</p>
        <p>통합 캘린더에서 연차·반차 일정을 등록할 때 「연차대장 등록」에 본인 이름을 선택하면 연차대장에 자동 집계됩니다.</p>
        <RulesTable label="연차 사용촉진 서면 절차" headers={["구분", "절차"]} rows={[
          ["계속근로 1년 이상", "소멸 6개월 전을 기준으로 10일 이내에 회사가 미사용 일수와 사용시기 통보를 서면으로 촉구합니다. 사원이 10일 이내에 응하지 않으면 회사가 소멸 2개월 전까지 사용시기를 정해 서면으로 통보합니다."],
          ["계속근로 1년 미만", "첫해 종료 3개월 전을 기준으로 10일 이내에 서면으로 촉구합니다. 촉구 후 발생한 휴가는 첫해 종료 1개월 전을 기준으로 5일 이내에 촉구합니다."],
          ["계속근로 1년 미만의 사용시기 지정", "촉구를 받은 뒤 10일 이내에 사용시기를 알리지 않으면 회사가 첫해 종료 1개월 전까지 서면으로 통보합니다. 최초 촉구 후 발생한 휴가는 첫해 종료 10일 전까지 통보합니다."]
        ]} />
        <Example>통합 캘린더에서 오후 반차로 등록하고 「연차대장 등록」을 연결하면 0.5일이 집계됩니다.</Example>
      </Topic>
    </article>
  );
}
