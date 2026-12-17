import {
  OFFICE_BUBBLES, OFFICE_KINDS, OFFICE_PLACES, OFFICE_STATES,
  type OfficeBubble, type OfficeKind, type OfficePlace, type OfficeRoom, type OfficeState
} from "@/lib/office/types";

export const MAX_ROOMS = 200;
const ID_RE = /^[A-Za-z0-9가-힣_.:-]{1,80}$/;

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

/** 말풍선 · 마우스 올림에 나가는 글에서 민감해 보이는 것을 가린다 (PC 가 걸러 보내도 서버가 한 번 더). */
export function redact(text: string): string {
  return text
    .replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, "")           // 메일
    .replace(/https?:\/\/\S+/g, "")                       // 주소
    .replace(/\d[\d,.\-\s]{5,}\d/g, "")                   // 긴 숫자 (계좌 · 전화 · 금액)
    .replace(/\d[\d,.]*\s*(?:원|만원|억|천원|달러|USD|KRW)/g, "") // 금액
    .replace(/(?:급여|월급|연봉|계좌|비밀번호|토큰|password|secret)\S*/gi, "")
    .replace(/\s{2,}/g, " ")
    .trim();
}

function text(value: unknown, max: number): string | null {
  if (typeof value !== "string") return null;
  const cleaned = redact(value.replace(/[\u0000-\u001f\u007f]/g, " ")).slice(0, max).trim();
  return cleaned || null;
}

function oneOf<T extends string>(list: readonly T[], value: unknown): T | null {
  return typeof value === "string" && (list as readonly string[]).includes(value) ? (value as T) : null;
}

function iso(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const t = Date.parse(value);
  if (Number.isNaN(t)) return null;
  // 미래로 너무 먼 시각은 믿지 않는다 (PC 시계 오류)
  if (t > Date.now() + 10 * 60 * 1000) return null;
  return new Date(t).toISOString();
}

/** 한 방의 값을 검사해 저장 모양으로 만든다. 못 쓰는 값이면 null (이유는 reason). */
export function cleanRoom(raw: unknown): { room: OfficeRoom } | { reason: string } {
  if (!isObj(raw)) return { reason: "객체가 아님" };
  const room_id = String(raw.room_id ?? "").trim();
  if (!ID_RE.test(room_id)) return { reason: "room_id 형식" };
  const name = text(raw.name, 40);
  const team = text(raw.team, 40);
  const kind = oneOf<OfficeKind>(OFFICE_KINDS, raw.kind);
  const state = oneOf<OfficeState>(OFFICE_STATES, raw.state);
  if (!name || !team || !kind || !state) return { reason: "name · team · kind · state 필요" };
  const peers = (Array.isArray(raw.peers) ? raw.peers : [])
    .map((p) => String(p ?? "").trim())
    .filter((p) => ID_RE.test(p) && p !== room_id)
    .slice(0, 8);
  const backlog = Number(raw.backlog);
  const sort = Number(raw.sort_no);
  const bubbleTo = typeof raw.bubble_to === "string" && ID_RE.test(raw.bubble_to.trim()) ? raw.bubble_to.trim() : null;
  return {
    room: {
      room_id,
      name,
      team,
      kind,
      role_line: text(raw.role_line, 40),
      state,
      place: oneOf<OfficePlace>(OFFICE_PLACES, raw.place),
      last_active_at: iso(raw.last_active_at),
      bubble: oneOf<OfficeBubble>(OFFICE_BUBBLES, raw.bubble),
      bubble_at: iso(raw.bubble_at),
      bubble_to: bubbleTo,
      task: text(raw.task, 40),
      backlog: Number.isFinite(backlog) ? Math.min(Math.max(Math.trunc(backlog), 0), 99) : 0,
      peers: [...new Set(peers)],
      sort_no: Number.isFinite(sort) ? Math.trunc(sort) : null
    }
  };
}

/** 묶음 전체 검사. 한 방이라도 틀리면 reasons 에 모아 돌려준다 (PC 가 성공으로 오해하지 않게 422). */
export function cleanBatch(body: unknown): { rooms: OfficeRoom[]; full: boolean } | { error: string; reasons?: string[] } {
  if (!isObj(body)) return { error: "본문은 객체여야 합니다" };
  const list = body.rooms;
  if (!Array.isArray(list) || list.length === 0 || list.length > MAX_ROOMS) return { error: `rooms 는 1~${MAX_ROOMS}개 배열` };
  const rooms: OfficeRoom[] = [];
  const reasons: string[] = [];
  const seen = new Set<string>();
  list.forEach((item, index) => {
    const out = cleanRoom(item);
    if ("reason" in out) {
      reasons.push(`#${index}: ${out.reason}`);
    } else if (seen.has(out.room.room_id)) {
      reasons.push(`#${index}: room_id 중복`);
    } else {
      seen.add(out.room.room_id);
      rooms.push(out.room);
    }
  });
  if (reasons.length) return { error: "rooms 형식", reasons: reasons.slice(0, 20) };
  return { rooms, full: body.full === true };
}
