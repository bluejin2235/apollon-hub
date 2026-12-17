import { PRIORITY, pickPhrase } from "@/lib/office/phrases";
import type { OfficeBubble, OfficeRoom } from "@/lib/office/types";

/** 말풍선 표시 규칙 (1. 기획 초안): 3초 · 같은 방 20초 간격 · 동시 4개 · 우선순위 · 진행 중은 2분에 한 번 · 잠 · 진행 중은 한가할 때만 */
export const BUBBLE_SHOW_MS = 3000;
export const BUBBLE_GAP_MS = 20000;
export const BUBBLE_MAX_VISIBLE = 4;
export const PROGRESS_EVERY_MS = 120000;
export const QUIET_VISIBLE_LIMIT = 1; // 이 수 이하일 때만 잠 · 진행 중을 띄움
/** 일하는 방은 PC 가 새 말을 안 보내도 15~30초마다 「진행 중」 말풍선으로 일하는 티를 낸다 (블루진 12-17: 일하는 모습이 보여야 함) */
export const AMBIENT_MIN_MS = 15000;
export const AMBIENT_SPREAD_MS = 15000;
function ambientPeriod(roomId: string): number {
  let h = 0;
  for (const ch of roomId) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return AMBIENT_MIN_MS + (h % AMBIENT_SPREAD_MS);
}

export type ShownBubble = { roomId: string; kind: OfficeBubble; text: string; shownAt: number; to: string | null };
export type PendingBubble = { roomId: string; kind: OfficeBubble; at: string; to: string | null; ambient?: boolean };

export type BubbleState = {
  /** 방마다 마지막으로 본 (종류 + 시각). 같은 값이면 새 말풍선이 아님 */
  seen: Record<string, string>;
  lastShownAt: Record<string, number>;
  lastProgressAt: Record<string, number>;
  /** 일하는 방의 「진행 중」 티 내기 기준 시각 */
  ambientAt: Record<string, number>;
  lastText: Record<string, string>;
  visible: ShownBubble[];
  pending: PendingBubble[];
  counter: number;
};

export const emptyBubbleState = (): BubbleState => ({ seen: {}, lastShownAt: {}, lastProgressAt: {}, ambientAt: {}, lastText: {}, visible: [], pending: [], counter: 0 });

/** 새로 받은 방 목록과 지금 시각으로 말풍선 상태를 한 걸음 나아가게 한다 (순수 함수). */
export function stepBubbles(prev: BubbleState, rooms: OfficeRoom[], now: number, firstLoad: boolean): BubbleState {
  const state: BubbleState = { ...prev, seen: { ...prev.seen }, lastShownAt: { ...prev.lastShownAt }, lastProgressAt: { ...prev.lastProgressAt }, ambientAt: { ...prev.ambientAt }, lastText: { ...prev.lastText }, visible: [...prev.visible], pending: [...prev.pending] };

  // 1) 만료
  state.visible = state.visible.filter((b) => now - b.shownAt < BUBBLE_SHOW_MS);

  // 2) 새 말풍선 대기열에 넣기 (처음 불러올 때 쌓여 있던 것은 띄우지 않고 기록만)
  const live = new Set(rooms.map((r) => r.room_id));
  for (const room of rooms) {
    if (!room.bubble || !room.bubble_at) continue;
    const key = `${room.bubble}|${room.bubble_at}`;
    if (state.seen[room.room_id] === key) continue;
    state.seen[room.room_id] = key;
    if (firstLoad) continue;
    state.pending = state.pending.filter((p) => p.roomId !== room.room_id); // 같은 방의 옛 대기는 버림
    state.pending.push({ roomId: room.room_id, kind: room.bubble, at: room.bubble_at, to: room.bubble_to });
  }
  state.pending = state.pending.filter((p) => live.has(p.roomId));

  // 2b) 일하는 방의 「진행 중」 티 내기 (처음 본 시각부터 재서 방마다 다른 때에)
  for (const room of rooms) {
    if (room.state !== "일함") continue;
    if (state.ambientAt[room.room_id] === undefined) { state.ambientAt[room.room_id] = now; continue; }
    if (state.lastShownAt[room.room_id] !== undefined && state.lastShownAt[room.room_id] > state.ambientAt[room.room_id]) state.ambientAt[room.room_id] = state.lastShownAt[room.room_id];
    const waiting = state.pending.some((p) => p.roomId === room.room_id) || state.visible.some((b) => b.roomId === room.room_id);
    if (!waiting && now - state.ambientAt[room.room_id] >= ambientPeriod(room.room_id)) {
      state.pending.push({ roomId: room.room_id, kind: "진행 중", at: new Date(now).toISOString(), to: null, ambient: true });
    }
  }

  // 3) 우선순위 순으로 빈자리만큼 띄움
  state.pending.sort((a, b) => PRIORITY[a.kind] - PRIORITY[b.kind] || a.at.localeCompare(b.at));
  const keep: PendingBubble[] = [];
  for (const p of state.pending) {
    const room = Math.max(0, BUBBLE_MAX_VISIBLE - state.visible.length);
    const gapOk = p.ambient || now - (state.lastShownAt[p.roomId] ?? -Infinity) >= BUBBLE_GAP_MS;
    const quietKind = p.kind === "잠" || p.kind === "진행 중";
    const quietOk = !quietKind || p.ambient || state.visible.length <= QUIET_VISIBLE_LIMIT;
    const progressOk = p.ambient || p.kind !== "진행 중" || now - (state.lastProgressAt[p.roomId] ?? -Infinity) >= PROGRESS_EVERY_MS;
    const stale = now - Date.parse(p.at) > 60000; // 1분 넘게 못 띄운 것은 버림 (옛날 일을 지금 말하지 않음)
    if (stale || (quietKind && !progressOk && p.kind === "진행 중")) continue;
    if (room > 0 && gapOk && quietOk) {
      state.counter += 1;
      const text = pickPhrase(p.kind, state.lastText[p.roomId] ?? null, state.counter + p.roomId.length);
      state.lastText[p.roomId] = text;
      state.lastShownAt[p.roomId] = now;
      if (p.kind === "진행 중") state.lastProgressAt[p.roomId] = now;
      state.visible.push({ roomId: p.roomId, kind: p.kind, text, shownAt: now, to: p.to });
    } else {
      keep.push(p);
    }
  }
  state.pending = keep;
  return state;
}
