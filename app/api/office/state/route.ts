import { NextRequest, NextResponse } from "next/server";
import { requireOfficeViewer } from "@/lib/office/access";
import type { OfficeRoom, OfficeSnapshot } from "@/lib/office/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const COLUMNS = "room_id,name,team,kind,role_line,state,place,last_active_at,bubble,bubble_at,bubble_to,task,backlog,peers,sort_no,seen_at";

/** 대표 계정만 읽는다. 화면이 10초마다 부른다. */
export async function GET(request: NextRequest) {
  const gate = await requireOfficeViewer(request);
  if ("error" in gate) return gate.error;
  const { data, error } = await gate.admin.from("office_room_status").select(COLUMNS).order("sort_no", { ascending: true, nullsFirst: false }).limit(300);
  if (error) {
    const missing = error.code === "42P01" || /does not exist|schema cache/i.test(error.message ?? "");
    return NextResponse.json({ error: missing ? "table_missing" : "읽지 못했습니다" }, { status: missing ? 503 : 500, headers: { "Cache-Control": "no-store" } });
  }
  const rows = (data ?? []) as (OfficeRoom & { seen_at: string })[];
  const lastReportAt = rows.reduce<string | null>((latest, row) => (!latest || row.seen_at > latest ? row.seen_at : latest), null);
  const rooms: OfficeRoom[] = rows.map((row) => { const room: Partial<typeof row> = { ...row }; delete room.seen_at; return room as OfficeRoom; });
  const body: OfficeSnapshot = { rooms, serverTime: new Date().toISOString(), lastReportAt };
  return NextResponse.json(body, { headers: { "Cache-Control": "no-store" } });
}
