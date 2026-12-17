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
export const PITCH_X = 118; // 책상 가로 간격 (책상 그림 폭 111 → 거의 붙여 한 덩어리)
export const PITCH_Y = 100; // 책상 세로 간격 (두 줄이 마주 보는 덩어리)
export const CHAR_W = 64;
export const CHAR_H = 96;
export const SIT_OFFSET_X = (DESK_CELL - CHAR_W) / 2; // 48
export const SIT_OFFSET_Y = 23;

export type DeskKind = "member" | "leader" | "hub" | "secretary" | "none";
/** 구역: 가운데 x(cx) · 윗줄 y(top) · 한 줄 최대 칸 수(maxCols). 시안 A 수정본 위치를 배경 v3(1920×1080) 좌표로 옮긴 값. 방 수에 따라 덩어리 크기가 늘고 줄며 가운데 맞춤. */
export type Zone = { id: string; label: string; cx: number; top: number; maxCols: number; match: RegExp | null };

export const ZONES: Zone[] = [
  { id: "ceo", label: "대표실", cx: 0, top: 0, maxCols: 1, match: null },
  { id: "secretary", label: "비서실", cx: 1135, top: 95, maxCols: 1, match: null },
  { id: "general", label: "아폴론 총괄", cx: 976, top: 464, maxCols: 1, match: null },
  { id: "t00", label: "00 전략기획실", cx: 270, top: 430, maxCols: 1, match: /^00(?!\d)/ },
  { id: "t03", label: "03 이미지/영상제작팀", cx: 270, top: 595, maxCols: 3, match: /^03(?!\d)/ },
  { id: "t01", label: "01 영업팀", cx: 633, top: 400, maxCols: 2, match: /^01(?!\d)/ },
  { id: "t02", label: "02 프로젝트팀", cx: 680, top: 640, maxCols: 4, match: /^02(?!\d)/ },
  { id: "t9", label: "9. AX", cx: 1349, top: 400, maxCols: 2, match: /^9(?!\d)/ },
  { id: "t21", label: "21 홍보마케팅팀", cx: 1349, top: 660, maxCols: 2, match: /^21(?!\d)/ },
  { id: "t04", label: "04 하드웨어디자인팀", cx: 1714, top: 380, maxCols: 3, match: /^04(?!\d)/ },
  { id: "t22", label: "22 플랫폼운영팀", cx: 1714, top: 700, maxCols: 3, match: /^22(?!\d)/ },
  { id: "t99", label: "99 아카이브팀", cx: 495, top: 900, maxCols: 1, match: /^99(?!\d)/ },
  { id: "t31", label: "31 인사팀", cx: 700, top: 905, maxCols: 1, match: /^31(?!\d)/ },
  { id: "t32", label: "32 법무팀", cx: 818, top: 905, maxCols: 1, match: /^32(?!\d)/ },
  { id: "t33", label: "33 재무팀", cx: 936, top: 905, maxCols: 1, match: /^33(?!\d)/ },
  { id: "t34", label: "34 IT관리팀", cx: 1054, top: 905, maxCols: 1, match: /^34(?!\d)/ },
  { id: "other", label: "기타", cx: 1000, top: 780, maxCols: 3, match: null }
];
/** 수면실 침대 5개 (침대 가운데 좌표, 03팀 배경 기준) */
export const BEDS = [
  { x: 63, y: 130 }, { x: 197, y: 130 }, { x: 329, y: 130 }, { x: 461, y: 130 }, { x: 596, y: 130 }
];
/** TF 회의실 2칸, 칸마다 의자 3개 (발끝 좌표). 회의실 1 부터 채운다. */
export const MEETING_ROOMS = [
  [{ x: 1325, y: 276 }, { x: 1405, y: 276 }, { x: 1490, y: 276 }],
  [{ x: 1700, y: 276 }, { x: 1780, y: 276 }, { x: 1860, y: 276 }]
];
/** 총괄 책상 앞에 서서 보고하는 자리 (발끝 좌표) */
export const REPORT_SLOTS = [
  { x: 900, y: 690 }, { x: 976, y: 690 }, { x: 1052, y: 690 }, { x: 860, y: 655 }, { x: 1092, y: 655 }, { x: 976, y: 740 }
];
/** 대표 자리 (배경 책상 뒤 의자) */
export const CEO_CHAR = { x: 818, y: 80 };
export const MAX_WALKING_TO_REPORT = 3;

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

export type ZoneLayout = { zone: Zone; rooms: OfficeRoom[]; width: number; height: number; x: number; y: number };

/** 구역별로 방을 묶어 책상 덩어리로 앉힌다 (팀장이 맨 앞, 가운데 맞춤). */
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
    if (list.length === 0) continue;
    if (zone.id === "ceo") {
      for (const room of list) seats.set(room.room_id, { zone: zone.id, desk: deskFor(room), x: CEO_CHAR.x - SIT_OFFSET_X, y: CEO_CHAR.y - SIT_OFFSET_Y, char: { ...CEO_CHAR } });
      continue;
    }
    const cols = Math.min(zone.maxCols, list.length);
    const rowsN = Math.ceil(list.length / cols);
    const width = (cols - 1) * PITCH_X + DESK_CELL;
    const originX = Math.round(zone.cx - width / 2);
    list.forEach((room, index) => {
      const col = index % cols;
      const row = Math.floor(index / cols);
      const cell = { x: originX + col * PITCH_X, y: zone.top + row * PITCH_Y };
      seats.set(room.room_id, { zone: zone.id, desk: deskFor(room), ...cell, char: deskCharPoint(cell) });
    });
    zones.push({ zone, rooms: list, width, height: (rowsN - 1) * PITCH_Y + DESK_CELL, x: originX, y: zone.top });
  }
  return { seats, zones };
}

export type Place = "책상" | "회의실" | "수면실" | "총괄자리";

/** PC 가 place 를 주면 그대로, 아니면 상태로 (잠 = 꺼진 방만 수면실). */
export function wantedPlace(room: OfficeRoom): Place {
  if (room.place) return room.place;
  if (room.state === "잠") return "수면실";
  return "책상";
}

/**
 * 같이 일하는 방 찾기: 「일함」 방끼리 peers 로 이어진 덩어리 중, 방이 2개 이상이고 팀이 2개 이상 섞인 것만 회의실로 간다.
 * 같은 팀끼리만이면 자리에서 말풍선만. 덩어리가 큰 순서로 TF 회의실 의자(6개)를 채운다.
 */
export function meetingGroups(rooms: OfficeRoom[]): string[][] {
  const working = rooms.filter((r) => r.state === "일함" && r.kind !== "총괄" && r.kind !== "대표" && r.kind !== "비서");
  const ids = new Set(working.map((r) => r.room_id));
  const parent = new Map<string, string>();
  const find = (x: string): string => { let r = x; while (parent.get(r) !== r) r = parent.get(r)!; parent.set(x, r); return r; };
  for (const r of working) parent.set(r.room_id, r.room_id);
  for (const r of working) for (const peer of r.peers ?? []) if (ids.has(peer)) parent.set(find(r.room_id), find(peer));
  const groups = new Map<string, OfficeRoom[]>();
  for (const r of working) groups.set(find(r.room_id), [...(groups.get(find(r.room_id)) ?? []), r]);
  return [...groups.values()]
    .filter((g) => g.length >= 2 && new Set(g.map((r) => r.team.trim())).size >= 2)
    .sort((a, b) => b.length - a.length || a[0].room_id.localeCompare(b[0].room_id))
    .map((g) => sortRooms(g).map((r) => r.room_id));
}

export type Placement = { point: Point; place: Place; away: boolean };

/** reporting: 걸어갈 방 → 찾아갈 방(bubble_to) */
export type PlaceOptions = { reporting?: ReadonlyMap<string, string> };

/** 모든 방의 목표 위치(캐릭터 칸 왼쪽 위)를 정한다. 침대 5개, 총괄 보고로 걷는 방 동시 3개, 회의 의자 6개. */
export function placeEveryone(rooms: OfficeRoom[], seats: Map<string, Seat>, options: PlaceOptions = {}): Map<string, Placement> {
  const out = new Map<string, Placement>();
  const ordered = sortRooms(rooms);
  const lastActive = (room: OfficeRoom) => (room.last_active_at ? Date.parse(room.last_active_at) : 0);

  // 침대: 최근까지 활동한 순으로 5개. 나머지 꺼진 방은 자기 책상에서 잔다.
  const sleepers = ordered.filter((room) => wantedPlace(room) === "수면실").sort((a, b) => lastActive(b) - lastActive(a));
  const bedOf = new Map<string, Point>();
  sleepers.slice(0, BEDS.length).forEach((room, index) => bedOf.set(room.room_id, { x: BEDS[index].x - CHAR_W / 2, y: BEDS[index].y - CHAR_H / 2 }));

  // 회의: PC 가 회의실로 정한 방 + 같이 일하는 방 덩어리. 의자 6개를 순서대로.
  const byId = new Map(ordered.map((r) => [r.room_id, r]));
  const wantMeet: string[] = [];
  const pushMeet = (id: string) => { if (!wantMeet.includes(id) && !bedOf.has(id)) wantMeet.push(id); };
  for (const room of ordered) if (room.place === "회의실") pushMeet(room.room_id);
  for (const group of meetingGroups(rooms)) for (const id of group) pushMeet(id);
  const slots = MEETING_ROOMS.flat();
  const meetOf = new Map<string, Point>();
  wantMeet.slice(0, slots.length).forEach((id, index) => {
    if (!byId.has(id)) return;
    meetOf.set(id, { x: slots[index].x - CHAR_W / 2, y: slots[index].y - CHAR_H });
  });

  // 말풍선 받는 방(bubble_to) 책상 앞으로 걷기: PC 가 총괄자리로 정했거나 화면이 보고 중으로 표시한 방. 동시에 걷는 방은 3개까지.
  const reporters = ordered.filter((room) => room.kind !== "총괄" && !bedOf.has(room.room_id) && !meetOf.has(room.room_id) && (wantedPlace(room) === "총괄자리" || options.reporting?.has(room.room_id))).slice(0, MAX_WALKING_TO_REPORT);
  const reportOf = new Map<string, Point>();
  const generalRoom = ordered.find((r) => r.kind === "총괄");
  const visits = new Map<string, number>();
  reporters.forEach((room) => {
    const targetId = options.reporting?.get(room.room_id) ?? generalRoom?.room_id;
    const targetSeat = targetId ? seats.get(targetId) : undefined;
    if (!targetId || !targetSeat || targetId === room.room_id) return;
    const k = visits.get(targetId) ?? 0;
    visits.set(targetId, k + 1);
    reportOf.set(room.room_id, { x: targetSeat.x + 20 + k * 36, y: targetSeat.y + 96 });
  });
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