import type { OfficeRoom } from "@/lib/office/types";

/**
 * 사무실 자리 배치 (1920×1080 기준 좌표, 03팀 배경 v3 + 책상·캐릭터 조각 기준).
 * - 책상 칸 160×160, 캐릭터 칸 64×96. 앉은 사람 칸 위 = 책상 칸 위 + 23px, 그리는 순서 = 바닥 → 사람 → 의자 뺀 책상 (03팀 재검수 숫자).
 * - 구역(팀)은 ZONES 에 고정. 방이 늘면 그 구역의 줄이 늘고, 줄어들면 줄어듦. 알 수 없는 팀은 「기타」 구역.
 * - 대표 자리는 배경 책상 뒤 의자에 맞춘 고정 자리.
 */

export const STAGE_W = 1920;
export const STAGE_H = 1080;
export const DESK_CELL = 160;
export const PITCH_X = 140; // 책상 가로 간격 (칸의 투명 여백이 겹침)
export const PITCH_Y = 100; // 책상 세로 간격
export const CHAR_W = 64;
export const CHAR_H = 96;
export const SIT_OFFSET_X = (DESK_CELL - CHAR_W) / 2; // 48
export const SIT_OFFSET_Y = 23;

export type DeskKind = "member" | "leader" | "hub" | "secretary" | "none";
export type Zone = { id: string; label: string; x: number; y: number; cols: number; match: RegExp | null };

export const ZONES: Zone[] = [
  { id: "ceo", label: "대표실", x: 0, y: 0, cols: 1, match: null },
  { id: "secretary", label: "비서실", x: 1055, y: 95, cols: 1, match: null },
  { id: "general", label: "아폴론 총괄", x: 1060, y: 668, cols: 1, match: null },
  { id: "t00", label: "00 전략기획실", x: 70, y: 395, cols: 1, match: /^00(?!\d)/ },
  { id: "t01", label: "01 영업팀", x: 230, y: 395, cols: 2, match: /^01(?!\d)/ },
  { id: "t02", label: "02 프로젝트팀", x: 560, y: 395, cols: 4, match: /^02(?!\d)/ },
  { id: "t04", label: "04 하드웨어디자인팀", x: 1180, y: 395, cols: 3, match: /^04(?!\d)/ },
  { id: "t31", label: "31 인사팀", x: 1680, y: 395, cols: 1, match: /^31(?!\d)/ },
  { id: "t32", label: "32 법무팀", x: 1680, y: 495, cols: 1, match: /^32(?!\d)/ },
  { id: "t21", label: "21 홍보마케팅팀", x: 600, y: 668, cols: 3, match: /^21(?!\d)/ },
  { id: "t03", label: "03 이미지/영상제작팀", x: 1230, y: 668, cols: 3, match: /^03(?!\d)/ },
  { id: "t33", label: "33 재무팀", x: 1680, y: 668, cols: 1, match: /^33(?!\d)/ },
  { id: "t34", label: "34 IT관리팀", x: 1680, y: 768, cols: 1, match: /^34(?!\d)/ },
  { id: "t22", label: "22 플랫폼운영팀", x: 600, y: 925, cols: 5, match: /^22(?!\d)/ },
  { id: "t9", label: "9. AX", x: 1420, y: 925, cols: 3, match: /^9(?!\d)/ },
  { id: "t99", label: "99 아카이브팀", x: 415, y: 880, cols: 1, match: /^99(?!\d)/ },
  { id: "other", label: "기타", x: 230, y: 668, cols: 2, match: null }
];

/** 수면실 침대 5개 (침대 가운데 좌표, 03팀 배경 기준) */
export const BEDS = [
  { x: 63, y: 130 }, { x: 197, y: 130 }, { x: 329, y: 130 }, { x: 461, y: 130 }, { x: 596, y: 130 }
];
/** TF 회의실 2칸, 칸마다 의자 3개 (발끝 좌표) */
export const MEETING_ROOMS = [
  [{ x: 1400, y: 268 }, { x: 1495, y: 268 }, { x: 1590, y: 268 }],
  [{ x: 1715, y: 268 }, { x: 1785, y: 268 }, { x: 1855, y: 268 }]
];
export const REPORT_SLOTS = [
  { x: 1030, y: 885 }, { x: 1110, y: 885 }, { x: 1190, y: 885 }, { x: 1070, y: 850 }, { x: 1150, y: 850 }, { x: 1110, y: 835 }
];
/** 대표 자리 (배경 책상 뒤 의자) */
export const CEO_CHAR = { x: 818, y: 80 };
export const MAX_WALKING_TO_REPORT = 3;
export const MAX_PER_MEETING = 3;

export type Point = { x: number; y: number };
export type Seat = Point & { zone: string; desk: DeskKind; char: Point };

function zoneIdOf(room: OfficeRoom): string {
  if (room.kind === "대표") return "ceo";
  if (room.kind === "비서") return "secretary";
  if (room.kind === "총괄") return "general";
  const team = room.team.trim();
  const found = ZONES.find((zone) => zone.match?.test(team));
  return found ? found.id : "other";
}

const kindRank: Record<string, number> = { 대표: 0, 총괄: 0, 비서: 0, 팀장: 1, 팀원: 2 };

function sortRooms(rooms: OfficeRoom[]) {
  return [...rooms].sort((a, b) =>
    (kindRank[a.kind] ?? 3) - (kindRank[b.kind] ?? 3) ||
    (a.sort_no ?? 9999) - (b.sort_no ?? 9999) ||
    a.name.localeCompare(b.name, "ko"));
}

function deskFor(room: OfficeRoom): DeskKind {
  if (room.kind === "대표") return "none"; // 배경 책상
  if (room.kind === "총괄") return "hub";
  if (room.kind === "비서") return "secretary";
  return room.kind === "팀장" ? "leader" : "member";
}

export function deskCharPoint(seat: Point): Point {
  return { x: seat.x + SIT_OFFSET_X, y: seat.y + SIT_OFFSET_Y };
}

export type ZoneLayout = { zone: Zone; rooms: OfficeRoom[]; width: number; height: number };

/** 구역별로 방을 묶고 자리(책상 칸 왼쪽 위 좌표)를 준다. */
export function layoutOffice(rooms: OfficeRoom[]): { seats: Map<string, Seat>; zones: ZoneLayout[] } {
  const byZone = new Map<string, OfficeRoom[]>();
  for (const room of rooms) {
    const id = zoneIdOf(room);
    byZone.set(id, [...(byZone.get(id) ?? []), room]);
  }
  const seats = new Map<string, Seat>();
  const zones: ZoneLayout[] = [];
  for (const zone of ZONES) {
    const list = sortRooms(byZone.get(zone.id) ?? []);
    if (zone.id === "other" && list.length === 0) continue;
    list.forEach((room, index) => {
      const desk = deskFor(room);
      if (zone.id === "ceo") {
        seats.set(room.room_id, { zone: zone.id, desk, x: CEO_CHAR.x - SIT_OFFSET_X, y: CEO_CHAR.y - SIT_OFFSET_Y, char: { ...CEO_CHAR } });
        return;
      }
      const col = index % zone.cols;
      const row = Math.floor(index / zone.cols);
      const cell = { x: zone.x + col * PITCH_X, y: zone.y + row * PITCH_Y };
      seats.set(room.room_id, { zone: zone.id, desk, ...cell, char: deskCharPoint(cell) });
    });
    const cols = Math.min(zone.cols, Math.max(list.length, 1));
    const rowsN = Math.max(Math.ceil(list.length / zone.cols), 1);
    zones.push({ zone, rooms: list, width: (cols - 1) * PITCH_X + DESK_CELL, height: (rowsN - 1) * PITCH_Y + DESK_CELL });
  }
  return { seats, zones };
}

export type Place = "책상" | "회의실" | "수면실" | "총괄자리";

/** 화면이 정하는 위치. PC 가 place 를 주면 그대로, 아니면 상태로. */
export function wantedPlace(room: OfficeRoom): Place {
  if (room.place) return room.place;
  if (room.state === "잠") return "수면실";
  return "책상";
}

export type Placement = { point: Point; place: Place; away: boolean };

/** 모든 방의 목표 위치(캐릭터 칸 왼쪽 위)를 정한다. 침대 5개, 총괄 보고로 걷는 방 동시 3개, 회의 방 3개씩 TF 회의실 2곳. */
export function placeEveryone(rooms: OfficeRoom[], seats: Map<string, Seat>): Map<string, Placement> {
  const out = new Map<string, Placement>();
  const ordered = sortRooms(rooms);
  const lastActive = (room: OfficeRoom) => (room.last_active_at ? Date.parse(room.last_active_at) : 0);

  // 침대: 최근까지 활동한 순으로 5개. 나머지 잠든 방은 자기 책상에서 잔다.
  const sleepers = ordered.filter((room) => wantedPlace(room) === "수면실").sort((a, b) => lastActive(b) - lastActive(a));
  const bedOf = new Map<string, Point>();
  sleepers.slice(0, BEDS.length).forEach((room, index) => bedOf.set(room.room_id, { x: BEDS[index].x - CHAR_W / 2, y: BEDS[index].y - CHAR_H / 2 }));

  // 회의: 같은 peers 로 이어진 방끼리 묶어 한 회의실에 최대 3개 방.
  const meeters = ordered.filter((room) => wantedPlace(room) === "회의실");
  const meetOf = new Map<string, Point>();
  const used = new Set<string>();
  let roomIndex = 0;
  for (const head of meeters) {
    if (used.has(head.room_id) || roomIndex >= MEETING_ROOMS.length) continue;
    const group = [head, ...meeters.filter((other) => other !== head && !used.has(other.room_id) && (head.peers.includes(other.room_id) || other.peers.includes(head.room_id)))].slice(0, MAX_PER_MEETING);
    group.forEach((room, index) => {
      used.add(room.room_id);
      const foot = MEETING_ROOMS[roomIndex][index];
      meetOf.set(room.room_id, { x: foot.x - CHAR_W / 2, y: foot.y - CHAR_H });
    });
    roomIndex += 1;
  }

  // 총괄 보고: 동시에 걷는 방은 3개까지, 나머지는 자리에서 기다림.
  const reporters = ordered.filter((room) => wantedPlace(room) === "총괄자리" && room.kind !== "총괄").slice(0, MAX_WALKING_TO_REPORT);
  const reportOf = new Map<string, Point>();
  reporters.forEach((room, index) => reportOf.set(room.room_id, { x: REPORT_SLOTS[index].x - CHAR_W / 2, y: REPORT_SLOTS[index].y - CHAR_H }));

  for (const room of ordered) {
    const seat = seats.get(room.room_id);
    const home = seat ? seat.char : { x: 928, y: 480 };
    const bed = bedOf.get(room.room_id);
    const meet = meetOf.get(room.room_id);
    const report = reportOf.get(room.room_id);
    if (bed) out.set(room.room_id, { point: bed, place: "수면실", away: true });
    else if (meet) out.set(room.room_id, { point: meet, place: "회의실", away: true });
    else if (report) out.set(room.room_id, { point: report, place: "총괄자리", away: true });
    else out.set(room.room_id, { point: home, place: "책상", away: false });
  }
  return out;
}
