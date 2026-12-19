export const SICK_STEPS = ["병가 신청(기간·사유)", "대표이사 면담", "사후 진단서", "대표이사 최종 승인"];

export function sickProgress(
  { startOn, endOn, hasCert, approved }: { startOn: string; endOn: string; hasCert: boolean; approved?: boolean },
  today: string
) {
  if (approved) return { at: 3, status: "대표이사 최종 승인", tone: "good" };
  if (today < startOn) return { at: 0, status: "병가 신청 완료 · 사용 예정", tone: "tint" };
  if (today <= endOn) return { at: 0, status: "병가 사용 중", tone: "tint" };
  if (!hasCert) return { at: 2, status: "사후 진단서 제출 대기", tone: "warn" };
  return { at: 1, status: "대표이사 면담·최종 승인 대기", tone: "tint" };
}
