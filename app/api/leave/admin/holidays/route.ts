import { readLeaveBody } from "@/lib/leave/json-body";
import { NextRequest, NextResponse } from "next/server";
import { requireLeaveCeo } from "@/lib/leave/access";
import { isLeaveStaffId } from "@/lib/leave/rules";
import { isActiveStaff, kstToday } from "@/lib/leave/staff-status";
import { addedDebt, ledgerDebts, negativeCheckFailed, negativeConfirmResponse } from "@/lib/leave/negative-guard";
import type { SupabaseClient } from "@supabase/supabase-js";

// 전사연휴는 전원의 연차에서 자동으로 빠진다. 그 때문에 누군가 마이너스가 되면 대표가 「마이너스 승인」을 확인해야 남긴다 (빈틈 점검 12-23).
async function activeStaffIds(admin: SupabaseClient) {
  const { data, error } = await admin.from("leave_staff").select("user_id, leave_date");
  if (error) return null;
  return (data ?? []).filter((row) => isLeaveStaffId(String(row.user_id)) && isActiveStaff(row, kstToday())).map((row) => String(row.user_id));
}

async function guardHolidayChange(admin: SupabaseClient, on: string, confirmNegative: boolean, write: () => PromiseLike<{ error: unknown }>, undo: () => PromiseLike<unknown>) {
  const staff = await activeStaffIds(admin);
  if (!staff) return NextResponse.json({ error: "직원 목록을 확인하지 못했습니다." }, { status: 500 });
  const before = await ledgerDebts(admin, staff, undefined, on);
  const { error } = await write();
  if (error) return NextResponse.json({ error: "저장하지 못했습니다" }, { status: 500 });
  const after = await ledgerDebts(admin, staff, undefined, on);
  let worst = 0;
  for (const id of staff) {
    const added = addedDebt(before.get(id) ?? null, after.get(id) ?? null);
    if (added === null) { await undo(); return negativeCheckFailed(); }
    worst = Math.max(worst, added);
  }
  if (worst > 0 && !confirmNegative) { await undo(); return negativeConfirmResponse(worst, "직원"); }
  return NextResponse.json({ ok: true, ...(worst > 0 ? { negativeDays: worst } : {}) });
}

export const runtime = "nodejs";
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** 휴일 목록: 법정 공휴일·대체공휴일(public) + 전사연휴(company) (대표 관리 화면용) */
export async function GET(request: NextRequest) {
  const gate = await requireLeaveCeo(request);
  if ("error" in gate) return gate.error;
  const { data } = await gate.admin.from("leave_holidays").select("holiday_on, label, days, kind").order("holiday_on");
  return NextResponse.json({ holidays: data ?? [] });
}

/** 휴일 등록·수정 (대표). 전사연휴는 전원 연차 장부에서 자동 차감, 법정 공휴일은 차감 없이 그날을 연차로 안 센다. */
export async function POST(request: NextRequest) {
  const gate = await requireLeaveCeo(request);
  if ("error" in gate) return gate.error;
  const body = await readLeaveBody(request);
  if (!body) return NextResponse.json({ error: "요청 본문은 객체여야 합니다." }, { status: 400 });
  const on = String(body.holidayOn ?? "");
  const label = String(body.label ?? "").trim().slice(0, 60);
  const days = body.days === undefined ? 1 : Number(body.days);
  const kind = body.kind === "public" ? "public" : "company";
  if (!DATE_RE.test(on)) return NextResponse.json({ error: "날짜 형식" }, { status: 400 });
  if (!label) return NextResponse.json({ error: "이름(예: 설 연휴)을 적어 주세요." }, { status: 400 });
  if (![0.5, 1].includes(days)) return NextResponse.json({ error: "일수는 0.5 또는 1" }, { status: 400 });
  const previous = await gate.admin.from("leave_holidays").select("holiday_on, label, days, kind").eq("holiday_on", on).maybeSingle();
  if (previous.error) return NextResponse.json({ error: "기존 휴일을 확인하지 못했습니다." }, { status: 500 });
  return guardHolidayChange(gate.admin, on, body.confirmNegative === true,
    () => gate.admin.from("leave_holidays").upsert({ holiday_on: on, label, days, kind }, { onConflict: "holiday_on" }),
    () => previous.data ? gate.admin.from("leave_holidays").upsert(previous.data, { onConflict: "holiday_on" }) : gate.admin.from("leave_holidays").delete().eq("holiday_on", on));
}

/** 전사연휴 삭제 (대표) */
export async function DELETE(request: NextRequest) {
  const gate = await requireLeaveCeo(request);
  if ("error" in gate) return gate.error;
  const on = request.nextUrl.searchParams.get("on") ?? "";
  if (!DATE_RE.test(on)) return NextResponse.json({ error: "날짜 형식" }, { status: 400 });
  const previous = await gate.admin.from("leave_holidays").select("holiday_on, label, days, kind").eq("holiday_on", on).maybeSingle();
  if (previous.error) return NextResponse.json({ error: "기존 휴일을 확인하지 못했습니다." }, { status: 500 });
  if (!previous.data) return NextResponse.json({ ok: true });
  const saved = previous.data;
  // 법정 공휴일을 지우면 그날 잡힌 연차가 다시 차감되어 마이너스가 될 수 있다
  return guardHolidayChange(gate.admin, on, request.nextUrl.searchParams.get("confirmNegative") === "true",
    () => gate.admin.from("leave_holidays").delete().eq("holiday_on", on),
    () => gate.admin.from("leave_holidays").upsert(saved, { onConflict: "holiday_on" }));
}
