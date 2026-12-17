"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { relativeTime } from "@/lib/office/client";
import { CHAR_H, CHAR_W, STAGE_H, STAGE_W, layoutOffice, placeEveryone, BEDS, MEETING_ROOMS, type Point } from "@/lib/office/layout";
import { emptyBubbleState, stepBubbles, type BubbleState } from "@/lib/office/bubbles";
import type { OfficeRoom } from "@/lib/office/types";

/** 그림 조각이 오기 전에는 네모 자리표시. 조각이 오면 여기 경로만 채운다 (public/office/...). */
const BACKGROUND_SRC: string | null = null;

const WALK_MS = 1800;
const MIN_SCALE_MOBILE = 0.45;

type Flight = { id: number; from: Point; to: Point };

function teamHue(team: string): number {
  let h = 0;
  for (const ch of team) h = (h * 31 + ch.charCodeAt(0)) % 360;
  return h;
}

function pose(room: OfficeRoom, away: string, now: number): string {
  if (away === "수면실" || room.state === "잠") return "sleep";
  if (room.state === "답 대기") return "hand";
  if (room.bubble === "막힘" && room.bubble_at && now - Date.parse(room.bubble_at) < 5 * 60000) return "stuck";
  if (room.state === "쉼") return "daze";
  return "type";
}

function pileLevel(n: number): number {
  if (n <= 0) return 0;
  if (n <= 2) return 1;
  if (n <= 5) return 2;
  return 3;
}

export function OfficeStage({ rooms, first, now, lastReportAt }: { rooms: OfficeRoom[]; first: boolean; now: number; lastReportAt: string | null }) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(0.6);
  const [mobile, setMobile] = useState(false);
  const [active, setActive] = useState<string | null>(null);
  const [bubbles, setBubbles] = useState<BubbleState>(emptyBubbleState);
  const [walking, setWalking] = useState<Record<string, number>>({});
  const [facing, setFacing] = useState<Record<string, number>>({});
  const [flights, setFlights] = useState<Flight[]>([]);
  const lastPoint = useRef<Map<string, Point>>(new Map());
  const firstRef = useRef(first);
  const flightId = useRef(0);

  const { seats, zones } = useMemo(() => layoutOffice(rooms), [rooms]);
  const places = useMemo(() => placeEveryone(rooms, seats), [rooms, seats]);
  const byId = useMemo(() => new Map(rooms.map((r) => [r.room_id, r])), [rooms]);

  // 화면 크기에 맞춤: PC 는 폭에 맞게, 모바일(좁은 화면)은 작게 줄이고 옆으로 밀어 보기
  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const fit = () => {
      const w = el.clientWidth;
      const narrow = w < 700;
      setMobile(narrow);
      setScale(narrow ? MIN_SCALE_MOBILE : Math.min(1, w / STAGE_W));
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // 걷기 감지: 목표가 바뀐 방은 1.8초 동안 걷는 모습
  useEffect(() => {
    const moved: Record<string, number> = {};
    const turned: Record<string, number> = {};
    places.forEach((placement, id) => {
      const before = lastPoint.current.get(id);
      if (before && (before.x !== placement.point.x || before.y !== placement.point.y)) { moved[id] = Date.now() + WALK_MS; turned[id] = placement.point.x < before.x ? -1 : 1; }
      lastPoint.current.set(id, placement.point);
    });
    if (Object.keys(moved).length) {
      setWalking((w) => ({ ...w, ...moved }));
      setFacing((f) => ({ ...f, ...turned }));
      const t = setTimeout(() => setWalking((w) => Object.fromEntries(Object.entries(w).filter(([, until]) => until > Date.now()))), WALK_MS + 100);
      return () => clearTimeout(t);
    }
  }, [places]);

  // 말풍선: 새 값이 오면 대기열에, 1초마다 만료 · 새로 띄움
  useEffect(() => {
    setBubbles((prev) => stepBubbles(prev, rooms, Date.now(), firstRef.current));
    firstRef.current = false;
  }, [rooms]);
  useEffect(() => {
    const t = setInterval(() => setBubbles((prev) => stepBubbles(prev, rooms, Date.now(), false)), 1000);
    return () => clearInterval(t);
  }, [rooms]);

  // 지시함 말풍선 → 서류가 보낸 방에서 받는 방으로 날아감
  const shownFlights = useRef<Set<string>>(new Set());
  useEffect(() => {
    for (const b of bubbles.visible) {
      if (b.kind !== "지시함" || !b.to) continue;
      const key = `${b.roomId}|${b.shownAt}`;
      if (shownFlights.current.has(key)) continue;
      shownFlights.current.add(key);
      const from = places.get(b.roomId)?.point;
      const to = places.get(b.to)?.point;
      if (!from || !to) continue;
      flightId.current += 1;
      const id = flightId.current;
      setFlights((f) => [...f, { id, from, to }]);
      setTimeout(() => setFlights((f) => f.filter((x) => x.id !== id)), 1500);
    }
  }, [bubbles.visible, places]);

  const activeRoom = active ? byId.get(active) ?? null : null;
  const stale = lastReportAt ? now - Date.parse(lastReportAt) > 60000 : true;

  const card = activeRoom ? (
    <div className={mobile ? "of-card of-card-bottom" : "of-card"} style={mobile ? undefined : { left: (places.get(activeRoom.room_id)?.point.x ?? 0) + CHAR_W + 10, top: Math.max(0, (places.get(activeRoom.room_id)?.point.y ?? 0) - 10) }} role="status">
      <strong>{activeRoom.name}</strong>
      <span className="of-card-kind">{activeRoom.kind}{activeRoom.kind === "팀장" ? " · " + activeRoom.team : ""}</span>
      {activeRoom.role_line ? <div>{activeRoom.role_line}</div> : null}
      <div className="of-card-task">{activeRoom.task ?? "지금 하는 일 없음"}</div>
      <div className="of-card-time">마지막 활동 {relativeTime(activeRoom.last_active_at, now)}</div>
    </div>
  ) : null;

  return (
    <div className="of-wrap" ref={wrapRef}>
      {stale ? <p className="of-banner" role="status">{lastReportAt ? "회사 PC 연결 끊김 — 마지막 보고 " + relativeTime(lastReportAt, now) : "아직 받은 보고가 없습니다."}</p> : null}
      <div className="of-scroll" style={{ height: STAGE_H * scale }}>
        <div className="of-stage" style={{ width: STAGE_W, height: STAGE_H, transform: `scale(${scale})` }} onClick={() => setActive(null)}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {BACKGROUND_SRC ? <img className="of-bg" src={BACKGROUND_SRC} alt="" width={STAGE_W} height={STAGE_H} /> : <div className="of-bg of-bg-plain" aria-hidden />}

          {zones.map(({ zone, width }) => (
            <div key={zone.id} className="of-zone" style={{ left: zone.x - 10, top: zone.y - 34, width: Math.max(width, 160) }}>
              <span>{zone.label}</span>
            </div>
          ))}
          <div className="of-room of-sleep" style={{ left: BEDS[0].x - 20, top: BEDS[0].y - 40 }}><span>수면실</span>{BEDS.map((b, i) => <i key={i} className="of-bed" style={{ left: b.x - BEDS[0].x + 20, top: b.y - BEDS[0].y + 40 }} />)}</div>
          {MEETING_ROOMS.map((room, i) => <div key={i} className="of-room of-meet" style={{ left: room[0].x - 40, top: room[1].y - 20 }}><span>TF 회의실 {i + 1}</span></div>)}

          {rooms.map((room) => {
            const seat = seats.get(room.room_id);
            if (!seat) return null;
            const leader = room.kind === "팀장" || room.kind === "총괄" || room.kind === "대표";
            const level = pileLevel(room.backlog);
            return (
              <div key={"desk-" + room.room_id} className={"of-desk" + (leader ? " of-desk-leader" : "")} style={{ left: seat.x + (leader ? 8 : 25), top: seat.y + 60 }}>
                {level > 0 ? <span className={"of-pile of-pile-" + level} title={`밀린 일 ${room.backlog}`}>{room.backlog}</span> : null}
                {level === 3 ? <span className="of-redDot" /> : null}
                {leader ? <em className="of-leader-tag">{room.kind === "팀장" ? "팀장" : room.kind}</em> : null}
                {room.state === "답 대기" ? <b className="of-question">?</b> : null}
              </div>
            );
          })}

          {rooms.map((room) => {
            const placement = places.get(room.room_id);
            if (!placement) return null;
            const isWalking = (walking[room.room_id] ?? 0) > Date.now();
            const dir = facing[room.room_id] ?? 1;
            const p = pose(room, placement.place, now);
            const bubble = bubbles.visible.find((b) => b.roomId === room.room_id);
            return (
              <div
                key={room.room_id}
                className={"of-char of-" + (isWalking ? "walk" : p) + (active === room.room_id ? " of-active" : "") + (room.state === "답 대기" ? " of-wait" : "")}
                style={{ width: CHAR_W, height: CHAR_H, transform: `translate(${placement.point.x}px, ${placement.point.y}px)`, ["--hue" as string]: teamHue(room.team), zIndex: Math.round(placement.point.y) }}
                onMouseEnter={() => { if (!mobile) setActive(room.room_id); }}
                onMouseLeave={() => { if (!mobile) setActive((cur) => (cur === room.room_id ? null : cur)); }}
                onClick={(e) => { e.stopPropagation(); setActive((cur) => (cur === room.room_id ? null : room.room_id)); }}
                aria-label={`${room.name} ${room.state}`}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") setActive((cur) => (cur === room.room_id ? null : room.room_id)); }}
              >
                <span className="of-body" style={{ transform: `scaleX(${dir})` }}>
                  <span className="of-head" />
                  <span className="of-initial">{room.name.replace(/^[\d.\s]+/, "").slice(0, 1) || room.name.slice(0, 1)}</span>
                </span>
                {p === "sleep" && !isWalking ? <span className="of-zzz">zzz</span> : null}
                {p === "stuck" && !isWalking ? <span className="of-sweat" /> : null}
                {bubble ? <span className={"of-bubble of-bubble-" + bubble.kind.replace(/\s/g, "")}>{bubble.text}</span> : null}
              </div>
            );
          })}

          {flights.map((f) => (
            <span key={f.id} className="of-paper" style={{ ["--x1" as string]: f.from.x + 20 + "px", ["--y1" as string]: f.from.y + 30 + "px", ["--x2" as string]: f.to.x + 20 + "px", ["--y2" as string]: f.to.y + 30 + "px" }} />
          ))}

          {mobile ? null : card}
        </div>
      </div>
      {mobile ? card : null}
      {rooms.length === 0 ? <p className="of-empty">아직 방 보고가 없습니다. 회사 PC 프로그램이 값을 올리면 자리가 생깁니다.</p> : null}
    </div>
  );
}
