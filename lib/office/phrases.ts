import type { OfficeBubble } from "@/lib/office/types";

/** 말풍선 문구 (1. 기획 초안 2026-12-17 「말풍선_상태규칙.md」 그대로). 상태만 말하고 일 내용 · 이름 · 금액은 넣지 않는다. */
export const PHRASES: Record<OfficeBubble, string[]> = {
  지시함: ["이것 좀 맡아줘", "부탁 하나만!", "이거 해줄 수 있어?", "일 하나 던진다", "받아줘, 믿는다", "급한 건 아냐 (아마)", "서류 배달 왔어", "이건 네 몫이야"],
  받음: ["받았어!", "알겠어, 접수", "오케이, 내 거야", "바로 시작할게", "맡겨 둬", "확인했어", "도장 쾅, 접수", "일단 받았어"],
  "진행 중": ["진행 중!", "열심히 치는 중", "거의 반쯤 왔어", "잠깐만 기다려", "이거 빨리 할게", "집중 모드 켰다", "키보드가 불난다", "머리 굴리는 중"],
  완료: ["다 했다!", "끝! 확인해줘", "완료, 퇴근각", "깔끔하게 끝냈어", "한 건 해결", "도장 쾅, 완료", "다음 거 줘봐", "오늘도 한 건"],
  막힘: ["여기서 막혔어", "도와줘…", "벽에 부딪혔다", "이건 혼자 못 풀어", "앗, 에러 발생", "길을 잃었다", "누가 좀 봐줘", "잠깐 멈춤"],
  "결정 대기": ["답 기다리는 중", "결정 좀 내려줘", "고르기만 하면 돼", "선택 대기 중~", "답 오면 바로 갈게", "손 들고 대기", "한 마디면 돼", "신호 기다리는 중"],
  잠: ["zzz…", "쿨쿨", "5분만 더…", "꿈속에서 일하는 중", "깨우지 마", "충전 중", "잠깐 눈 붙임", "이불 최고"]
};

/** 겹칠 때 먼저 보이는 순서 (작을수록 우선) */
export const PRIORITY: Record<OfficeBubble, number> = {
  막힘: 0, "결정 대기": 1, 완료: 2, 지시함: 3, 받음: 3, "진행 중": 4, 잠: 5
};

/** 직전 문구를 건너뛰고 돌려 쓴다. */
export function pickPhrase(kind: OfficeBubble, previous: string | null, seed: number): string {
  const list = PHRASES[kind];
  let index = Math.abs(Math.trunc(seed)) % list.length;
  if (list[index] === previous && list.length > 1) index = (index + 1) % list.length;
  return list[index];
}
