import test from "node:test";
import assert from "node:assert/strict";
import { loadTs } from "../luna/helpers.cjs";

const clean = loadTs("lib/office/clean.ts");
const layout = loadTs("lib/office/layout.ts");
const bubbles = loadTs("lib/office/bubbles.ts");
const phrases = loadTs("lib/office/phrases.ts");

const room = (over = {}) => ({
  room_id: "local_a", name: "3. 개발", team: "22 플랫폼운영팀", kind: "팀원", state: "일함", ...over
});

test("민감해 보이는 글은 지운다 (메일 · 주소 · 긴 숫자 · 금액 · 급여 낱말)", () => {
  const out = clean.cleanRoom(room({ task: "예산 1,200,000원 tjlee@apollonworks.com https://x.kr 급여표 정리 계좌 110-123-456789" }));
  assert.ok("room" in out);
  assert.doesNotMatch(out.room.task, /@|https|1,200|110-123|급여|계좌/);
});

test("40자로 자르고 잘못된 값은 거절한다", () => {
  const ok = clean.cleanRoom(room({ task: "가".repeat(100) }));
  assert.equal(ok.room.task.length, 40);
  assert.ok("reason" in clean.cleanRoom(room({ kind: "사장" })));
  assert.ok("reason" in clean.cleanRoom(room({ state: "논다" })));
  assert.ok("reason" in clean.cleanRoom(room({ room_id: "../x" })));
});

test("말풍선 종류 · 장소가 목록 밖이면 비운다", () => {
  const out = clean.cleanRoom(room({ bubble: "아무말", place: "옥상", backlog: 500, peers: ["local_a", "local_b", "local_b"] }));
  assert.equal(out.room.bubble, null);
  assert.equal(out.room.place, null);
  assert.equal(out.room.backlog, 99);
  assert.deepEqual(out.room.peers, ["local_b"]); // 자기 자신 · 중복 제거
});

test("묶음: 중복 id 와 빈 목록을 막고 full 표시를 읽는다", () => {
  assert.ok("error" in clean.cleanBatch({ rooms: [] }));
  const dup = clean.cleanBatch({ rooms: [room(), room()] });
  assert.ok("error" in dup && dup.reasons.length === 1);
  const good = clean.cleanBatch({ full: true, rooms: [room(), room({ room_id: "local_b" })] });
  assert.equal(good.rooms.length, 2);
  assert.equal(good.full, true);
});

test("자리: 구역별로 앉히고 팀장이 맨 앞, 방이 늘면 줄이 늘어난다", () => {
  const rooms = [
    room({ room_id: "m", name: "3. 개발", sort_no: 3 }),
    room({ room_id: "l", name: "22 플랫폼운영팀", kind: "팀장", sort_no: 9 }),
    room({ room_id: "x", name: "신규 방", team: "이상한팀" }),
    room({ room_id: "c", name: "대표실", team: "대표실", kind: "대표" })
  ];
  const { seats } = layout.layoutOffice(rooms);
  const lead = seats.get("l"), mate = seats.get("m");
  assert.equal(lead.zone, "t22");
  assert.ok(lead.x < mate.x); // 팀장이 먼저
  assert.equal(seats.get("x").zone, "other");
  assert.equal(seats.get("c").zone, "ceo");
  const many = Array.from({ length: 12 }, (_, i) => room({ room_id: "r" + i, team: "02 프로젝트팀", sort_no: i }));
  const s2 = layout.layoutOffice(many).seats;
  assert.ok(s2.get("r11").y > s2.get("r0").y); // 3열이라 4줄
});

test("침대는 5개까지, 나머지 잠든 방은 책상에서 잔다", () => {
  const rooms = Array.from({ length: 7 }, (_, i) => room({ room_id: "s" + i, state: "잠", last_active_at: new Date(1e12 + i * 1000).toISOString() }));
  const { seats } = layout.layoutOffice(rooms);
  const places = layout.placeEveryone(rooms, seats);
  const inBed = [...places.values()].filter((p) => p.place === "수면실");
  assert.equal(inBed.length, 5);
  assert.equal([...places.values()].filter((p) => p.place === "책상").length, 2);
});

test("총괄 보고로 동시에 걷는 방은 3개까지", () => {
  const rooms = [room({ room_id: "gg", name: "총괄", team: "아폴론 총괄", kind: "총괄" }), ...Array.from({ length: 5 }, (_, i) => room({ room_id: "p" + i, place: "총괄자리" }))];
  const { seats } = layout.layoutOffice(rooms);
  const walking = [...layout.placeEveryone(rooms, seats).values()].filter((p) => p.place === "총괄자리");
  assert.equal(walking.length, 3);
});

test("회의는 방 3개씩, TF 회의실 2곳까지", () => {
  const rooms = Array.from({ length: 4 }, (_, i) => room({ room_id: "t" + i, place: "회의실", peers: ["t0", "t1", "t2", "t3"].filter((x) => x !== "t" + i) }));
  const { seats } = layout.layoutOffice(rooms);
  const meeting = [...layout.placeEveryone(rooms, seats).values()].filter((p) => p.place === "회의실");
  assert.equal(meeting.length, 4); // 3 + 1
});

test("말풍선: 처음 불러올 때 쌓인 것은 안 띄우고, 새 시각만 띄운다", () => {
  const t0 = Date.now();
  const iso = (ms) => new Date(ms).toISOString();
  let st = bubbles.emptyBubbleState();
  st = bubbles.stepBubbles(st, [room({ bubble: "완료", bubble_at: iso(t0 - 5000) })], t0, true);
  assert.equal(st.visible.length, 0);
  st = bubbles.stepBubbles(st, [room({ bubble: "완료", bubble_at: iso(t0 + 1000) })], t0 + 1500, false);
  assert.equal(st.visible.length, 1);
  assert.ok(phrases.PHRASES["완료"].includes(st.visible[0].text));
  // 같은 값이면 다시 띄우지 않음, 3초 뒤 사라짐
  st = bubbles.stepBubbles(st, [room({ bubble: "완료", bubble_at: iso(t0 + 1000) })], t0 + 5000, false);
  assert.equal(st.visible.length, 0);
});

test("말풍선: 같은 방은 20초 안에 새로 안 띄우고, 동시 4개까지, 막힘이 먼저", () => {
  const t0 = Date.now();
  const iso = (ms) => new Date(ms).toISOString();
  let st = bubbles.stepBubbles(bubbles.emptyBubbleState(), [room({ room_id: "a" })], t0, true);
  st = bubbles.stepBubbles(st, [room({ room_id: "a", bubble: "받음", bubble_at: iso(t0 + 100) })], t0 + 200, false);
  assert.equal(st.visible.length, 1);
  st = bubbles.stepBubbles(st, [room({ room_id: "a", bubble: "완료", bubble_at: iso(t0 + 4000) })], t0 + 4100, false);
  assert.equal(st.visible.length, 0); // 간격 20초 안
  const many = Array.from({ length: 6 }, (_, i) => room({ room_id: "m" + i, bubble: i === 5 ? "막힘" : "완료", bubble_at: iso(t0 + 50000) }));
  let s2 = bubbles.stepBubbles(bubbles.emptyBubbleState(), many.map((r) => ({ ...r, bubble: null, bubble_at: null })), t0 + 40000, true);
  s2 = bubbles.stepBubbles(s2, many, t0 + 50100, false);
  assert.equal(s2.visible.length, 4);
  assert.ok(s2.visible.some((b) => b.kind === "막힘"));
});

test("문구는 직전과 같은 것을 건너뛴다 · 문구에 이모지 없음", () => {
  for (const list of Object.values(phrases.PHRASES)) {
    assert.equal(list.length, 8);
    for (const text of list) assert.doesNotMatch(text, /\p{Extended_Pictographic}/u);
  }
  const first = phrases.pickPhrase("완료", null, 3);
  assert.notEqual(phrases.pickPhrase("완료", first, 3), first);
});

test("대표 판정: 메일 목록 + 직원표 직책 「대표」 + 익명 아님", async () => {
  const access = loadTs("lib/office/access.ts", {
    "next/server": { NextResponse: Response }, crypto: await import("node:crypto"),
    "@/lib/auth/get-api-user": { getApiUser: async () => null, getServiceSupabase: () => null }
  });
  const db = (position, error = null) => ({ from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: position ? { position } : null, error }) }) }) }) });
  const ceo = { id: "u1", email: "TJLee@apollonworks.com", is_anonymous: false };
  assert.equal(await access.isOfficeViewer(db("대표"), ceo), true);
  assert.equal(await access.isOfficeViewer(db("대표"), { ...ceo, is_anonymous: true }), false);
  assert.equal(await access.isOfficeViewer(db("대표"), { ...ceo, email: "apollon@apollonworks.com" }), false); // 공통 계정
  assert.equal(await access.isOfficeViewer(db("매니져"), ceo), false);
  assert.equal(await access.isOfficeViewer(db(null), ceo), false);
  assert.equal(await access.isOfficeViewer(db("대표", { message: "x" }), ceo), false);
});

test("받는 주소 토큰: 없거나 짧거나 틀리면 거절", async () => {
  const access = loadTs("lib/office/access.ts", {
    "next/server": { NextResponse: Response }, crypto: await import("node:crypto"),
    "@/lib/auth/get-api-user": { getApiUser: async () => null, getServiceSupabase: () => ({}) }
  });
  const req = (token) => ({ headers: { get: () => (token ? "Bearer " + token : "") } });
  const saved = process.env.OFFICE_INGEST_TOKEN;
  try {
    delete process.env.OFFICE_INGEST_TOKEN;
    assert.equal(access.requireOfficeIngestToken(req("x".repeat(30))).error.status, 503);
    process.env.OFFICE_INGEST_TOKEN = "short";
    assert.equal(access.requireOfficeIngestToken(req("short")).error.status, 503);
    process.env.OFFICE_INGEST_TOKEN = "t".repeat(32);
    assert.equal(access.requireOfficeIngestToken(req("wrong")).error.status, 401);
    assert.equal(access.requireOfficeIngestToken(req()).error.status, 401);
    assert.ok("admin" in access.requireOfficeIngestToken(req("t".repeat(32))));
  } finally {
    if (saved === undefined) delete process.env.OFFICE_INGEST_TOKEN; else process.env.OFFICE_INGEST_TOKEN = saved;
  }
});

test("그림 조각: 방마다 같은 사람이 나오고, 12명 모두 쓰고 빠진 동작은 대신 컷 · 파일이 실제로 있음", async () => {
  const sprites = loadTs("lib/office/sprites.ts");
  const fs = await import("node:fs");
  assert.equal(sprites.charIdFor("local_abc"), sprites.charIdFor("local_abc"));
  for (const char of sprites.ALL_CHARS) {
    for (const action of ["sit-type", "sit-idle", "meet", "sleep"]) {
      assert.ok(fs.existsSync("public" + sprites.spritePath(char, action)), `char${char} ${action}`);
    }
    for (let frame = 0; frame < 4; frame += 1) assert.ok(fs.existsSync("public" + sprites.spritePath(char, "walk", sprites.walkCut(char, frame))), `char${char} walk ${frame}`);
  }
  for (const src of [...Object.values(sprites.DESK_SRC), ...Object.values(sprites.PAPERS_SRC), sprites.STAR_SRC, sprites.BACKGROUND_SRC]) assert.ok(fs.existsSync("public" + src), src);
});

test("같이 일함: 일함 방끼리 peers 로 이어지고 팀이 2개 이상 섞여야 회의실 · 같은 팀끼리면 자리", () => {
  const a = room({ room_id: "a", team: "22 플랫폼운영팀", peers: ["b", "c"] });
  const b = room({ room_id: "b", team: "22 플랫폼운영팀", peers: ["a"] });
  const c = room({ room_id: "c", team: "9. AX", kind: "팀장", peers: ["a"] });
  const d = room({ room_id: "d", team: "22 플랫폼운영팀", peers: ["e"] });
  const e = room({ room_id: "e", team: "22 플랫폼운영팀", peers: ["d"] });
  const sleepy = room({ room_id: "f", team: "03 이미지/영상제작팀", state: "쉼", peers: ["a"] });
  const groups = layout.meetingGroups([a, b, c, d, e, sleepy]);
  assert.equal(groups.length, 1); // d·e 는 같은 팀뿐이라 제외, 쉼 방은 안 끌려감
  assert.deepEqual([...groups[0]].sort(), ["a", "b", "c"]);
  const { seats } = layout.layoutOffice([a, b, c, d, e]);
  const places = layout.placeEveryone([a, b, c, d, e], seats);
  assert.equal(places.get("a").place, "회의실");
  assert.equal(places.get("d").place, "책상");
});

test("총괄에 보고 중인 방은 총괄 책상 앞으로, 동시에 3개까지", () => {
  const rooms = [room({ room_id: "g", name: "아폴론 총괄", team: "아폴론 총괄", kind: "총괄" }), ...Array.from({ length: 5 }, (_, i) => room({ room_id: "r" + i }))];
  const { seats } = layout.layoutOffice(rooms);
  const places = layout.placeEveryone(rooms, seats, { reporting: new Map(["r0", "r1", "r2", "r3", "r4"].map((id) => [id, "g"])) });
  assert.equal([...places.values()].filter((p) => p.place === "총괄자리").length, 3);
  assert.equal(places.get("g").place, "책상");
});

test("말풍선: 일하는 방은 새 말이 없어도 15~30초 안에 「진행 중」 로 티를 낸다", () => {
  const t0 = Date.now();
  let st = bubbles.stepBubbles(bubbles.emptyBubbleState(), [room({ room_id: "w" })], t0, true);
  st = bubbles.stepBubbles(st, [room({ room_id: "w" })], t0 + 31000, false);
  assert.equal(st.visible.length, 1);
  assert.equal(st.visible[0].kind, "진행 중");
  const rest = bubbles.stepBubbles(bubbles.emptyBubbleState(), [room({ room_id: "z", state: "쉼" })], t0, true);
  assert.equal(bubbles.stepBubbles(rest, [room({ room_id: "z", state: "쉼" })], t0 + 60000, false).visible.length, 0);
});