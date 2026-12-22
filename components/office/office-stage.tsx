"use client";

/* eslint-disable @next/next/no-img-element -- 픽셀 그림 조각은 크기를 그대로 써야 해서 일반 img 를 쓴다 */
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { relativeTime } from "@/lib/office/client";
import { CHAR_H, CHAR_W, STAGE_H, STAGE_W, layoutOffice, placeEveryone, type Point } from "@/lib/office/layout";
import { emptyBubbleState, stepBubbles, type BubbleState } from "@/lib/office/bubbles";
import { BACKGROUND_SRC, DESK_SRC, PAPERS_SRC, STAR_SRC, charIdFor, spritePath, walkCut } from "@/lib/office/sprites";
import type { OfficeRoom } from "@/lib/office/types";

const WALK_MS = 1800;
const STALE_MS = 15000; // 마지막 수신이 15초 넘으면 「연결 끊김」

type Flight = { id: number; from: Point; to: Point };

function pileLevel(n: number): number {
  if (n <= 0) return 0;
  if (n <= 2) return 1;
  if (n <= 5) return 2;
  return 3;
}

// 기기 설정 「움직임 줄이기」를 따른다. 켜져 있으면 그림 넘김(걷기·타자)과 날아가는 종이를 멈춘다 (CSS 쪽은 office.css).
const REDUCE_QUERY = "(prefers-reduced-motion: reduce)";
function useReducedMotion() {
  return useSyncExternalStore(
    (onChange) => { const query = window.matchMedia(REDUCE_QUERY); query.addEventListener("change", onChange); return () => query.removeEventListener("change", onChange); },
    () => window.matchMedia(REDUCE_QUERY).matches,
    () => false
  );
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
  const [frame, setFrame] = useState(0);
  const [reportUntil, setReportUntil] = useState<Record<string, { until: number; to: string }>>({});
  const lastPoint = useRef<Map<string, Point>>(new Map());
  const firstRef = useRef(first);
  const flightId = useRef(0);

  const { seats, zones } = useMemo(() => layoutOffice(rooms), [rooms]);
  const reporting = useMemo(() => new Map(Object.entries(reportUntil).filter(([, v]) => v.until > Date.now()).map(([id, v]) => [id, v.to] as [string, string])), [reportUntil]);
  const places = useMemo(() => placeEveryone(rooms, seats, { reporting }), [rooms, seats, reporting]);
  const byId = useMemo(() => new Map(rooms.map((r) => [r.room_id, r])), [rooms]);

  // 화면 크기에 맞춤: PC 는 폭에 맞게, 모바일(좁은 화면)은 작게 줄이고 옆으로 밀어 보기
  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const fit = () => {
      const w = el.clientWidth;
      const narrow = w < 700;
      setMobile(narrow);
      const top = el.getBoundingClientRect().top;
      const availH = Math.max(320, window.innerHeight - top - 12);
      setScale(narrow ? Math.max(0.15, (w - 2) / STAGE_W) : Math.min(1, (w - 2) / STAGE_W, (availH - 2) / STAGE_H));
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    window.addEventListener("resize", fit);
    return () => { ro.disconnect(); window.removeEventListener("resize", fit); };
  }, []);

  // 걷기 감지: 목표가 바뀐 방은 1.8초 동안 걷는 모습
  useEffect(() => {
    const moved: Record<string, number> = {};
    const turned: Record<string, number> = {};
    places.forEach((placement, id) => {
      const before = lastPoint.current.get(id);
      if (before && (before.x !== placement.point.x || before.y !== placement.point.y)) {
        moved[id] = Date.now() + WALK_MS;
        turned[id] = placement.point.x < before.x ? -1 : 1;
      }
      lastPoint.current.set(id, placement.point);
    });
    if (Object.keys(moved).length) {
      setWalking((w) => ({ ...w, ...moved }));
      setFacing((f) => ({ ...f, ...turned }));
      const t = setTimeout(() => setWalking((w) => Object.fromEntries(Object.entries(w).filter(([, until]) => until > Date.now()))), WALK_MS + 100);
      return () => clearTimeout(t);
    }
  }, [places]);

  // 걷는 방이 있으면 빠르게(걷기 그림 넘김), 일하는 방만 있으면 느리게(타자 그림 번갈아) 그림을 넘긴다
  const anyWalking = Object.keys(walking).length > 0;
  const anyWorking = rooms.some((r) => r.state === "일함");
  const reduceMotion = useReducedMotion();
  useEffect(() => {
    if (reduceMotion || (!anyWalking && !anyWorking)) return;
    const t = setInterval(() => setFrame((f) => f + 1), anyWalking ? 160 : 320);
    return () => clearInterval(t);
  }, [anyWalking, anyWorking, reduceMotion]);

  // 말풍선을 받는 방(bubble_to)이 있으면 그 방 책상 앞까지 걸어가 말하고 돌아온다 (약 7초). 한 번 걸은 말풍선(bubble_at)은 다시 걷지 않는다.
  const seenReports = useRef<Set<string>>(new Set());
  useEffect(() => {
    const add: Record<string, { until: number; to: string }> = {};
    for (const b of bubbles.visible) {
      if (!b.to || b.to === b.roomId || !byId.has(b.to) || b.kind === "잠" || b.kind === "진행 중") continue;
      const key = `${b.roomId}|${byId.get(b.roomId)?.bubble_at ?? b.shownAt}`;
      if (seenReports.current.has(key)) continue;
      seenReports.current.add(key);
      add[b.roomId] = { until: Date.now() + 7000, to: b.to };
    }
    if (Object.keys(add).length === 0) return;
    setReportUntil((cur) => ({ ...cur, ...add }));
    const t = setTimeout(() => setReportUntil((cur) => Object.fromEntries(Object.entries(cur).filter(([, v]) => v.until > Date.now()))), 7200);
    return () => clearTimeout(t);
  }, [bubbles.visible, byId]);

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
      if (!from || !to || reduceMotion) continue;
      flightId.current += 1;
      const id = flightId.current;
      setFlights((f) => [...f, { id, from, to }]);
      setTimeout(() => setFlights((f) => f.filter((x) => x.id !== id)), 1500);
    }
  }, [bubbles.visible, places, reduceMotion]);

  const activeRoom = active ? byId.get(active) ?? null : null;
  const stale = lastReportAt ? now - Date.parse(lastReportAt) > STALE_MS : true;
  const activePoint = activeRoom ? places.get(activeRoom.room_id)?.point : undefined;

  const card = activeRoom ? (
    <div className={mobile ? "of-card of-card-bottom" : "of-card"} style={mobile ? undefined : { left: (activePoint?.x ?? 0) + CHAR_W + 10, top: Math.max(0, (activePoint?.y ?? 0) - 10) }} role="status">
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
      <div className="of-scroll of-scroll-fit" style={{ height: STAGE_H * scale }}>
        <div style={{ position: "relative", width: STAGE_W * scale, height: STAGE_H * scale, margin: "0 auto" }}>
        <div className="of-stage" style={{ width: STAGE_W, height: STAGE_H, transform: `scale(${scale})` }} onClick={() => setActive(null)}>
          <img className="of-bg" src={BACKGROUND_SRC} alt="" width={STAGE_W} height={STAGE_H} draggable={false} />

          {zones.map(({ zone, width, x, y }) => (
            <div key={zone.id} className="of-zone" style={{ left: x + 10, top: y - 30, width: Math.max(width - 20, 120) }}>
              <span>{zone.label}</span>
            </div>
          ))}

          {rooms.map((room) => {
            const seat = seats.get(room.room_id);
            if (!seat || seat.desk === "none") return null;
            const level = pileLevel(room.backlog);
            return (
              <div key={"desk-" + room.room_id} className="of-desk" style={{ left: seat.x, top: seat.y, zIndex: Math.round(seat.y + 125) }}>
                <img src={DESK_SRC[seat.desk]} alt="" width={160} height={160} draggable={false} />
                {level > 0 ? (
                  <span className="of-pile" title={`밀린 일 ${room.backlog}`} style={{ opacity: level === 1 ? 0.85 : 1 }}>
                    <img src={level === 3 ? PAPERS_SRC.high : PAPERS_SRC.mid} alt="" width={level === 1 ? 34 : 48} height={level === 1 ? 34 : 48} draggable={false} />
                    <b>{room.backlog}</b>
                    {level === 3 ? <i className="of-redDot" /> : null}
                  </span>
                ) : null}
              </div>
            );
          })}

          {rooms.map((room) => {
            const placement = places.get(room.room_id);
            const seat = seats.get(room.room_id);
            if (!placement || !seat) return null;
            const char = charIdFor(room.room_id);
            const isWalking = (walking[room.room_id] ?? 0) > Date.now();
            const dir = facing[room.room_id] ?? 1;
            const blocked = room.bubble === "막힘" && room.bubble_at && now - Date.parse(room.bubble_at) < 5 * 60000;
            let src: string;
            let sleepAtBed = false;
            if (isWalking) src = spritePath(char, "walk", walkCut(char, frame));
            else if (placement.place === "수면실") { src = spritePath(char, "sleep"); sleepAtBed = true; }
            else if (placement.place === "회의실") src = spritePath(char, "meet");
            else if (placement.place === "총괄자리") src = spritePath(char, "sit-idle");
            else if (room.state === "일함" && !blocked) src = spritePath(char, (frame + char) % 2 === 0 ? "sit-type" : "sit-idle");
            else src = spritePath(char, "sit-idle");
            const seatedAtDesk = placement.place === "책상" && !isWalking;
            const poseClass = isWalking ? "walk" : placement.place === "책상" ? (room.state === "잠" ? "sleep" : room.state === "일함" && !blocked ? "type" : room.state === "답 대기" ? "hand" : "daze") : "still";
            const leader = room.kind === "팀장" || room.kind === "총괄" || room.kind === "대표";
            return (
              <div
                key={room.room_id}
                className={"of-char of-" + poseClass + (active === room.room_id ? " of-active" : "")}
                style={{ width: CHAR_W, height: CHAR_H, transform: `translate(${placement.point.x}px, ${placement.point.y}px)`, zIndex: Math.round(placement.point.y + CHAR_H - (seatedAtDesk ? 0 : 0)) }}
                onMouseEnter={() => { if (!mobile) setActive(room.room_id); }}
                onMouseLeave={() => { if (!mobile) setActive((cur) => (cur === room.room_id ? null : cur)); }}
                onClick={(e) => { e.stopPropagation(); setActive((cur) => (cur === room.room_id ? null : room.room_id)); }}
                aria-label={`${room.name} ${room.state}`}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") setActive((cur) => (cur === room.room_id ? null : room.room_id)); }}
              >
                <img
                  className="of-sprite"
                  src={src}
                  alt=""
                  draggable={false}
                  style={sleepAtBed
                    ? { left: -32, top: 16, width: 128, height: 64, transform: "rotate(90deg)" }
                    : { left: 0, top: 0, width: CHAR_W, height: CHAR_H, transform: `scaleX(${isWalking ? dir : 1})`, clipPath: !isWalking && placement.place === "회의실" ? "inset(0 0 34% 0)" : undefined }}
                />
                {sleepAtBed ? <span className="of-blanket" aria-hidden="true" /> : null}
                {leader ? <img className="of-star" src={STAR_SRC} alt="" width={32} height={32} draggable={false} /> : null}
              </div>
            );
          })}

          {/* 말풍선 · ? · zzz 는 가장 위 층 (책상·이웃에 가려지지 않게) */}
          {rooms.map((room) => {
            const placement = places.get(room.room_id);
            if (!placement) return null;
            const bubble = bubbles.visible.find((b) => b.roomId === room.room_id);
            const asleep = placement.place === "수면실";
            const wait = room.state === "답 대기" && placement.place === "책상";
            if (!bubble && !asleep && !wait) return null;
            return (
              <div key={"over-" + room.room_id} className="of-over" style={{ transform: `translate(${placement.point.x}px, ${placement.point.y}px)` }}>
                {asleep ? <span className="of-zzz">zzz</span> : null}
                {wait ? <b className="of-question">?</b> : null}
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
      </div>
      {mobile ? card : null}
      {rooms.length === 0 ? <p className="of-empty">아직 방 보고가 없습니다. 회사 PC 프로그램이 값을 올리면 자리가 생깁니다.</p> : null}
    </div>
  );
}
