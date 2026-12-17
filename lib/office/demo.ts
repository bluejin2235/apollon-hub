import type { OfficeBubble, OfficeRoom, OfficeState } from "@/lib/office/types";

/**
 * 시험 · 디자인 확인용 가짜 방 목록 (주소 뒤에 ?demo=1, 대표 계정만). 서버에는 아무것도 저장하지 않는다.
 * 조직 구성은 2026-12-17 org.md · 자리 배치표 기준. 실제 값은 회사 PC 프로그램이 올린다.
 * tick 이 3씩 돌며 「같이 일함(회의실로 걸어감) → 총괄에 보고 → 흩어져 일함」 장면이 차례로 나온다.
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
const STATES: OfficeState[] = ["일함", "일함", "일함", "일함", "쉼", "일함", "잠", "일함"];
const REPORT_KINDS: OfficeBubble[] = ["완료", "막힘", "결정 대기", "완료"];

export function demoRooms(tick: number, nowMs: number): OfficeRoom[] {
  const scene = tick % 3; // 0: 같이 일함(회의) · 1: 총괄에 보고 · 2: 흩어져 일함
  const rooms: OfficeRoom[] = [];
  let n = 0;
  const general = "demo_general";
  const meetIds: string[] = [];
  for (const group of TEAMS) {
    group.names.forEach((name, index) => {
      n += 1;
      const kind: OfficeRoom["kind"] = group.kind ?? (index === 0 ? "팀장" : "팀원");
      const id = group.kind === "총괄" ? general : `demo_${n}`;
      let state: OfficeState = group.kind ? "일함" : STATES[(n * 3 + Math.floor(tick / 3)) % STATES.length];
      if (scene === 0 && ((group.team === "22 플랫폼운영팀" && index < 3) || (group.team === "9. AX" && index < 2))) {
        state = "일함";
        meetIds.push(id);
      }
      const reporting = scene === 1 && !group.kind && n % 6 === 0 && state === "일함";
      const bubble: OfficeBubble | null = reporting ? REPORT_KINDS[n % REPORT_KINDS.length] : state === "일함" ? "진행 중" : state === "잠" ? "잠" : null;
      rooms.push({
        room_id: id,
        name,
        team: group.team,
        kind,
        role_line: kind === "팀장" ? `${group.team} 이끎` : "맡은 일을 처리",
        state,
        place: null,
        last_active_at: new Date(nowMs - ((n * 37 + tick * 11) % 120) * 60000).toISOString(),
        bubble,
        bubble_at: bubble ? new Date(nowMs - (reporting ? 300 : 60000)).toISOString() : null,
        bubble_to: reporting ? general : null,
        task: state === "잠" ? null : TASKS[(n + tick) % TASKS.length],
        backlog: (n * 3 + tick) % 9 > 6 ? 7 : (n + tick) % 5,
        peers: [],
        sort_no: n
      });
    });
  }
  if (meetIds.length > 1) for (const r of rooms) if (meetIds.includes(r.room_id)) r.peers = meetIds.filter((x) => x !== r.room_id);
  return rooms;
}
