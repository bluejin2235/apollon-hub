import { NextRequest, NextResponse } from "next/server";
import { requireOfficeIngestToken } from "@/lib/office/access";
import { cleanBatch } from "@/lib/office/clean";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_BYTES = 512 * 1024;

/**
 * 회사 PC 프로그램이 10~20초마다 올린다. Authorization: Bearer OFFICE_INGEST_TOKEN
 * 본문: { full: true, rooms: [{ room_id, name, team, kind, state, ... }] } (최대 200)
 * full: true 이면 이번 묶음에 없는 방은 조직에서 빠진 것으로 보고 지운다 (팀장 · 팀원이 바뀌면 자리가 바뀜).
 * 하나라도 틀리면 422 (PC 가 성공으로 오해하지 않게). 이때 아무것도 저장하지 않는다.
 */
export async function POST(request: NextRequest) {
  const gate = requireOfficeIngestToken(request);
  if ("error" in gate) return gate.error;

  const raw = await request.text();
  if (Buffer.byteLength(raw) > MAX_BYTES) return NextResponse.json({ error: "too large" }, { status: 413 });
  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }
  const batch = cleanBatch(body);
  if ("error" in batch) return NextResponse.json({ ok: false, ...batch }, { status: batch.reasons ? 422 : 400 });

  const startedAt = new Date().toISOString();
  const rows = batch.rooms.map((room) => ({ ...room, seen_at: startedAt }));
  const { error } = await gate.admin.from("office_room_status").upsert(rows, { onConflict: "room_id" });
  if (error) return NextResponse.json({ ok: false, error: "저장 실패" }, { status: 500 });

  let removed = 0;
  if (batch.full) {
    const del = await gate.admin.from("office_room_status").delete().lt("seen_at", startedAt).select("room_id");
    if (del.error) return NextResponse.json({ ok: false, error: "빠진 방 정리 실패" }, { status: 500 });
    removed = del.data?.length ?? 0;
  }
  return NextResponse.json({ ok: true, count: rows.length, removed });
}
