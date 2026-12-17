import type { OfficeRoom } from "@/lib/office/types";

/**
 * 사무실 자리 배치 (1920×1080 기준 좌표). 조직 값(방 목록)대로 자리를 만든다.
 * - 구역(팀)은 아래 ZONES 에 고정 위치. 방이 늘면 그 구역의 줄이 늘고, 줄어들면 줄어듦.
 * - 배경 그림이 들어오면 이 좌표만 맞추면 된다 (조각 규격: 책상 칸 160×160, 캐릭터 칸 64×96).
 * - 알 수 없는 팀은 「기타」 구역에 앉힌다 (자리가 사라지지 않게).
 */

export const STAGE_W = 1920;
export const STAGE_H = 1080;
export const PITCH_X = 160; // 책상 가로 간격
export const PITCH_Y = 112; // 책상 세로 간격 (칸 160 이 위아래로 겹쳐 그려짐)
export const CHAR_W = 64;
export const CHAR_H = 96;

export type Zone = { id: string; label: string; x: number; y: number; cols: number; match: RegExp | null };

export const ZONES: Zone[] = [
  { id: "ceo", label: "대표실", x: 420, y: 30, cols: 1, match: null },
  { id: "secretary", label: "비서실", x: 600, y: 30, cols: 1, match: null },
  { id: "general", label: "아폴론 총괄", x: 880, y: 700, cols: 1, match: null },
  { id: "t00", label: "00 전략기획실", x: 40, y: 290, cols: 1, match: /^00(?!\d)/ },
  { id: "t01", label: "01 영업팀", x: 230, y: 290, cols: 2, match: /^01(?!\d)/ },
  { id: "t02", label: "02 프로젝트팀", x: 570, y: 290, cols: 3, match: /^02(?!\d)/ },
  { id: "t9", label: "9. AX", x: 1090, y: 290, cols: 2, match: /^9(?!\d)/ },
  { id: "t04", label: "04 하드웨어디자인팀", x: 1430, y: 290, cols: 3, match: /^04(?!\d)/ },
  { id: "t03", label: "03 이미지/영상제작팀", x: 40, y: 660, cols: 3, match: /^03(?!\d)/ },
  { id: "t21", label: "21 홍보마케팅팀", x: 1430, y: 660, cols: 3, match: /^21(?!\d)/ },
  { id: "t99", label: "99 아카이브팀", x: 40, y: 900, cols: 1, match: /^99(?!\d)/ },
  { id: "t31", label: "31 인사팀", x: 230, y: 900, cols: 1, match: /^31(?!\d)/ },
  { id: "t32", label: "32 법무팀", x: 420, y: 900, cols: 1, match: /^32(?!\d)/ },
  { id: "t33", label: "33 재무팀", x: 610, y: 900, cols: 1, match: /^33(?!\d)/ },
  { id: "t34", label: "34 IT관리팀", x: 800, y: 900, cols: 1, match: /^34(?!\d)/ },
  { id: "t22", label: "22 플랫폼운영팀", x: 1000, y: 880, cols: 5, match: /^22(?!\d)/ },
  { id: "other", label: "기타", x: 1100, y: 640, cols: 2, match: null }
];

/** 수면실 침대 4개 · TF 회의실 2개(자리 4씩) · 총괄 보고 줄 (고정 위치) */
export const BEDS = [
  { x: 60, y: 60 }, { x: 220, y: 60 }, { x: 60, y: 172 }, { x: 220, y: 172 }
];
export const MEETING_ROOMS = [
  [{ x: 1090, y: 70 }, { x: 1170, y: 40 }, { x: 1250, y: 70 }, { x: 1170, y: 120 }],
  [{ x: 1500, y: 70 }, { x: 1580, y: 40 }, { x: 1660, y: 70 }, { x: 1580, y: 120 }]
];
export const REPORT_SLOTS = [
  { x: 840, y: 640 }, { x: 960, y: 640 }, { x: 1080, y: 700 }, { x: 800, y: 700 }, { x: 1000, y: 800 }, { x: 860, y: 810 }
];
export const MAX_WALKING_TO_REPORT = 3;
export const MAX_PER_MEETING = 3;

export type Point = { x: number; y: number };
export type Seat = Point & { zone: string };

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

export type ZoneLayout = { zone: Zone; rooms: OfficeRoom[]; width: number; height: number };

/** 구역별로 방을 묶고 자리(책상 왼쪽 위 좌표)를 준다. 방이 없는 구역은 빼지 않고 빈 책상 없이 이름표만 둔다. */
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
      const col = index % zone.cols;
      const row = Math.floor(index / zone.cols);
      seats.set(room.room_id, { zone: zone.id, x: zone.x + col * PITCH_X, y: zone.y + row * PITCH_Y });
    });
    const cols = Math.min(zone.cols, Math.max(list.length, 1));
    const rows = Math.max(Math.ceil(list.length / zone.cols), 1);
    zones.push({ zone, rooms: list, width: cols * PITCH_X, height: (rows - 1) * PITCH_Y + 160 });
  }
  return { seats, zones };
}

/** 캐릭터 발끝 기준점이 아니라 칸 왼쪽 위 기준. 책상 칸(160) 안에서 캐릭터(64×96)를 가운데 아래에 둔다. */
export function deskCharPoint(seat: Point): Point {
  return { x: seat.x + (PITCH_X - CHAR_W) / 2, y: seat.y + 8 };
}

export type Place = "책상" | "회의실" | "수면실" | "총괄자리";

/** 화면이 정하는 위치. PC 가 place 를 주면 그대로, 아니면 상태로. */
export function wantedPlace(room: OfficeRoom): Place {
  if (room.place) return room.place;
  if (room.state === "잠") return "수면실";
  return "책상";
}

export type Placement = { point: Point; place: Place; away: boolean };

/** 모든 방의 목표 위치를 정한다. 침대는 4개, 총괄 보고로 걷는 방은 동시에 3개, 회의는 방 3개씩 TF 회의실 2곳. */
export function placeEveryone(rooms: OfficeRoom[], seats: Map<string, Seat>): Map<string, Placement> {
  const out = new Map<string, Placement>();
  const ordered = sortRooms(rooms);
  const lastActive = (room: OfficeRoom) => (room.last_active_at ? Date.parse(room.last_active_at) : 0);

  // 침대: 최근까지 활동한 순으로 4개. 나머지 잠든 방은 자기 책상에서 잔다.
  const sleepers = ordered.filter((room) => wantedPlace(room) === "수면실").sort((a, b) => lastActive(b) - lastActive(a));
  const bedOf = new Map<string, Point>();
  sleepers.slice(0, BEDS.length).forEach((room, index) => bedOf.set(room.room_id, BEDS[index]));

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
      meetOf.set(room.room_id, MEETING_ROOMS[roomIndex][index]);
    });
    roomIndex += 1;
  }

  // 총괄 보고: 동시에 걷는 방은 3개까지 (오래 기다린 순서는 PC 가 정함 → 목록 순서), 나머지는 자리에서 기다림.
  const reporters = ordered.filter((room) => wantedPlace(room) === "총괄자리" && room.kind !== "총괄").slice(0, MAX_WALKING_TO_REPORT);
  const reportOf = new Map<string, Point>();
  reporters.forEach((room, index) => reportOf.set(room.room_id, REPORT_SLOTS[index]));

  for (const room of ordered) {
    const seat = seats.get(room.room_id);
    const home = seat ? deskCharPoint(seat) : { x: 960, y: 540 };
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
