/**
 * 03팀 그림 조각 이름 규칙 (public/office/…).
 * 12명 모두 쓴다. 빠진 동작은 가까운 동작으로 바꿔 쓴다 (22팀장 12-17):
 *  - 앉아 타자·멍이 없는 사람(03·04) → 회의 뒷모습 컷으로 책상에 앉음
 *  - 누운 컷이 없는 사람(02·04·12) → 누운 컷이 있는 다른 사람의 컷
 */
export const ALL_CHARS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];
const HAS_SIT = new Set([1, 2, 5, 6, 7, 8, 9, 10, 11, 12]);
const HAS_SLEEP = new Set([1, 3, 5, 6, 7, 8, 9, 10, 11]);
const THREE_CUT_WALK = new Set([4, 7, 12]); // 걷기 3컷인 사람 (01→02→03→02 순서로 돌림)

export function charIdFor(roomId: string): number {
  let h = 0;
  for (const ch of roomId) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return ALL_CHARS[h % ALL_CHARS.length];
}

const two = (n: number) => String(n).padStart(2, "0");

export type SpriteAction = "sit-type" | "sit-idle" | "meet" | "sleep" | "walk";

function resolve(char: number, action: SpriteAction): { char: number; action: SpriteAction } {
  if ((action === "sit-type" || action === "sit-idle") && !HAS_SIT.has(char)) return { char, action: "meet" };
  if (action === "sleep" && !HAS_SLEEP.has(char)) return { char: 1, action: "sleep" };
  return { char, action };
}

export function spritePath(char: number, action: SpriteAction, cut = 1): string {
  const r = resolve(char, action);
  const size = r.action === "sleep" ? "128x64" : "64x96";
  return `/office/chars/char${two(r.char)}_${r.action}_${size}_${two(r.action === "walk" ? cut : 1)}.png`;
}

/** 걷기 그림 번호: 4컷은 1,2,3,4 · 3컷은 1,2,3,2 */
export function walkCut(char: number, frame: number): number {
  const seq = THREE_CUT_WALK.has(char) ? [1, 2, 3, 2] : [1, 2, 3, 4];
  return seq[((frame % 4) + 4) % 4];
}

export const DESK_SRC = {
  member: "/office/desks/desk_member_nochair_160x160.png",
  leader: "/office/desks/desk_leader_nochair_160x160.png",
  hub: "/office/desks/desk_hub_nochair_160x160.png",
  secretary: "/office/desks/desk_secretary_nochair_160x160.png"
} as const;

export const PAPERS_SRC = { mid: "/office/small/papers_mid_48x48_01.png", high: "/office/small/papers_high_48x48_01.png" } as const;
export const STAR_SRC = "/office/small/leader_star_32x32_01.png";
export const BACKGROUND_SRC = "/office/bg.png";
