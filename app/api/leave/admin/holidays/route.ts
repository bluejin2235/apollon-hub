import { NextRequest, NextResponse } from "next/server";
import { requireLeaveCeo } from "@/lib/leave/access";

export const runtime = "nodejs";
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** 전사연휴 목록 (대표 관리 화면용) */
export async function GET(request: NextRequest) {
  const gate = await requireLeaveCeo(request);
  if ("error" in gate) return gate.error;
  const { data } = await gate.admin.from("leave_holidays").select("holiday_on, label, days").order("holiday_on");
  return NextResponse.json({ holidays: data ?? [] });
}

/** 전사연휴 등록·수정 (대표). 등록하면 전원 연차 장부에서 자동 차감된다. */
export async function POST(request: NextRequest) {
  const gate = await requireLeaveCeo(request);
  if ("error" in gate) return gate.error;
  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }
  const on = String(body.holidayOn ?? "");
  const label = String(body.label ?? "").trim().slice(0, 60);
  const days = body.days === undefined ? 1 : Number(body.days);
  if (!DATE_RE.test(on)) return NextResponse.json({ error: "날짜 형식" }, { status: 400 });
  if (!label) return NextResponse.json({ error: "이름(예: 설 연휴)을 적어 주세요." }, { status: 400 });
  if (![0.5, 1].includes(days)) return NextResponse.json({ error: "일수는 0.5 또는 1" }, { status: 400 });
  const { error } = await gate.admin.from("leave_holidays").upsert({ holiday_on: on, label, days }, { onConflict: "holiday_on" });
  if (error) return NextResponse.json({ error: "저장하지 못했습니다" }, { status: 500 });
  return NextResponse.json({ ok: true });
}

/** 전사연휴 삭제 (대표) */
export async function DELETE(request: NextRequest) {
  const gate = await requireLeaveCeo(request);
  if ("error" in gate) return gate.error;
  const on = request.nextUrl.searchParams.get("on") ?? "";
  if (!DATE_RE.test(on)) return NextResponse.json({ error: "날짜 형식" }, { status: 400 });
  const { error } = await gate.admin.from("leave_holidays").delete().eq("holiday_on", on);
  if (error) return NextResponse.json({ error: "삭제하지 못했습니다" }, { status: 500 });
  return NextResponse.json({ ok: true });
}
