import type { OfficeBubble, OfficeRoom, OfficeState } from "@/lib/office/types";

/**
 * 시험 · 디자인 확인용 가짜 방 목록 (주소 뒤에 ?demo=1, 대표 계정만). 서버에는 아무것도 저장하지 않는다.
 * 조직 구성은 2026-12-17 org.md · 자리 배치표 기준. 실제 값은 회사 PC 프로그램이 올린다.
 */
const TEAMS: { team: string; kind?: OfficeRoom["kind"]; names: string[] }[] = [
  { team: "대표실", kind: "대표", names: ["대표실"] },
  { team: "비서실", kind: "비서", names: ["비서실"] },
  { team: "아폴론 총괄", kind: "총괄", names: ["아폴론 총괄"] },
  { team: "00 전략기획실", names: ["00 전략기획실"] },
  { team: "01 영업팀", names: ["01 영업팀", "써밋 남천 조형물", "LG전자", "삼성 디스플레이"] },
  { team: "02 프로젝트팀", names: ["02 프로젝트팀", "트렌디유스타운", "현퓨x아폴론", "유선 외고", "LG전자x아폴론", "수원화성", "해운대 스카이빔"] },
  { team: "03 이미지/영상제작팀", names: ["03 이미지/영상제작팀", "1. 기획", "2. 이미지", "3. 3D", "4. 영상", "5. 편집"] },
  { team: "04 하드웨어디자인팀", names: ["04 하드웨어디자인팀", "1. LED", "2. 프로젝터", "3. 조명", "4. 사운드", "5. 통합 설계"] },
  { team: "21 홍보마케팅팀", names: ["21 홍보마케팅팀", "1. 전략", "2. 기사", "3. SNS", "4. 대외활동"] },
  { team: "22 플랫폼운영팀", names: ["22 플랫폼운영팀", "1. 기획", "2. UI 디자인", "3. 개발", "4. 운영"] },
  { team: "31 인사팀", names: ["31 인사팀"] },
  { team: "32 법무팀", names: ["32 법무팀"] },
  { team: "33 재무팀", names: ["33 재무팀"] },
  { team: "34 IT관리팀", names: ["34 IT관리팀"] },
  { team: "9. AX", names: ["9. AX 리더", "1. AI 워크프로세스", "2. LUNA"] },
  { team: "99 아카이브팀", names: ["99 아카이브팀"] }
];

const TASKS = ["설정 화면 수정", "시안 정리", "제안서 초안", "일정 확인", "검수 목록 작성", "자료 조사", "렌더 확인"];
const STATES: OfficeState[] = ["일함", "일함", "일함", "쉼", "잠", "일함", "답 대기"];
const BUBBLES: (OfficeBubble | null)[] = ["진행 중", "받음", "완료", null, "지시함", "막힘", "결정 대기", "진행 중"];

/** tick 이 바뀔 때마다 몇 방의 상태 · 말풍선 · 자리가 바뀐다 (걷기 · 말풍선 · 서류 날기 확인용). */
export function demoRooms(tick: number, nowMs: number): OfficeRoom[] {
  const rooms: OfficeRoom[] = [];
  let n = 0;
  const general = "demo_general";
  for (const group of TEAMS) {
    group.names.forEach((name, index) => {
      n += 1;
      const phase = (n * 7 + tick * 3) % 17;
      const state: OfficeState = group.kind ? "일함" : STATES[(n + tick) % STATES.length];
      const reporting = !group.kind && phase === 0;
      const meeting = !group.kind && phase === 1 && group.names.length > 2;
      const bubbleKind = BUBBLES[(n + tick) % BUBBLES.length];
      const kind: OfficeRoom["kind"] = group.kind ?? (index === 0 ? "팀장" : "팀원");
      const toId = bubbleKind === "지시함" ? `demo_${(n % 9) + 1}` : bubbleKind && ["완료", "막힘", "결정 대기"].includes(bubbleKind) ? general : null;
      rooms.push({
        room_id: group.kind === "총괄" ? general : `demo_${n}`,
        name,
        team: group.team,
        kind,
        role_line: kind === "팀장" ? `${group.team} 이끎` : "맡은 일을 처리",
        state,
        place: reporting ? "총괄자리" : meeting ? "회의실" : null,
        last_active_at: new Date(nowMs - ((n * 37 + tick * 11) % 120) * 60000).toISOString(),
        bubble: bubbleKind,
        bubble_at: bubbleKind ? new Date(nowMs - (n % 5) * 400).toISOString() : null,
        bubble_to: toId,
        task: state === "잠" ? null : TASKS[(n + tick) % TASKS.length],
        backlog: (n * 3 + tick) % 9 > 6 ? 7 : (n + tick) % 5,
        peers: meeting ? [`demo_${n + 1}`, `demo_${n - 1}`] : [],
        sort_no: n
      });
    });
  }
  return rooms;
}
