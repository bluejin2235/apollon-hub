/** 허브 「사무실」: 회사 PC 가 올리는 방 상태와 화면이 읽는 모양 */

export const OFFICE_KINDS = ["대표", "총괄", "비서", "팀장", "팀원"] as const;
export const OFFICE_STATES = ["일함", "쉼", "잠", "답 대기"] as const;
export const OFFICE_PLACES = ["책상", "회의실", "수면실", "총괄자리"] as const;
export const OFFICE_BUBBLES = ["지시함", "받음", "진행 중", "완료", "막힘", "결정 대기", "잠"] as const;

export type OfficeKind = (typeof OFFICE_KINDS)[number];
export type OfficeState = (typeof OFFICE_STATES)[number];
export type OfficePlace = (typeof OFFICE_PLACES)[number];
export type OfficeBubble = (typeof OFFICE_BUBBLES)[number];

export type OfficeRoom = {
  room_id: string;
  name: string;
  team: string;
  kind: OfficeKind;
  role_line: string | null;
  state: OfficeState;
  place: OfficePlace | null;
  last_active_at: string | null;
  bubble: OfficeBubble | null;
  bubble_at: string | null;
  bubble_to: string | null;
  task: string | null;
  backlog: number;
  peers: string[];
  sort_no: number | null;
};

export type OfficeSnapshot = {
  rooms: OfficeRoom[];
  serverTime: string;
  lastReportAt: string | null;
};
