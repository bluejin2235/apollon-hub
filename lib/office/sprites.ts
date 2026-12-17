/**
 * 03팀 그림 조각 이름 규칙 (public/office/…).
 * 동작이 다 갖춰진 8명(앉아 타자·멍·걷기·누움·회의)만 방에 나눠 준다 (03·04·02·12번은 일부 동작 없음).
 */
export const COMPLETE_CHARS = [1, 5, 6, 7, 8, 9, 10, 11];
const THREE_CUT_WALK = new Set([7]); // 걷기 3컷인 사람 (01→02→03→02 순서로 돌림)

export function charIdFor(roomId: string): number {
  let h = 0;
  for (const ch of roomId) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return COMPLETE_CHARS[h % COMPLETE_CHARS.length];
}

const two = (n: number) => String(n).padStart(2, "0");

export type SpriteAction = "sit-type" | "sit-idle" | "meet" | "sleep" | "walk";

export function spritePath(char: number, action: SpriteAction, cut = 1): string {
  const size = action === "sleep" ? "128x64" : "64x96";
  return `/office/chars/char${two(char)}_${action}_${size}_${two(cut)}.png`;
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
