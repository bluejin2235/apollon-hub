import { NextRequest, NextResponse } from "next/server";
import { requireLeaveUser } from "@/lib/leave/access";
import { validLeaveDate } from "@/lib/leave/edit";
import { requestDays } from "@/lib/leave/rules";
import { accumulatedSickDays, exceedsSickYearLimit, loadSickYear } from "@/lib/leave/sick-limit";

export const runtime = "nodejs";

export async function GET(request: NextRequest) {
  const gate = await requireLeaveUser(request);
  if ("error" in gate) return gate.error;
  const start = request.nextUrl.searchParams.get("start") ?? "";
  const end = request.nextUrl.searchParams.get("end") ?? "";
  if (!validLeaveDate(start) || !validLeaveDate(end) || end < start) {
    return NextResponse.json({ error: "병가 기간을 올바르게 선택해 주세요." }, { status: 400 });
  }
  try {
    const [rows, holidays] = await Promise.all([
      loadSickYear(gate.admin, gate.user.id, start.slice(0, 4)),
      gate.admin.from("leave_holidays").select("holiday_on").gte("holiday_on", start).lte("holiday_on", end)
    ]);
    if (holidays.error) throw holidays.error;
    const accumulated = accumulatedSickDays(rows);
    const days = requestDays("sick_other", start, end, new Set(holidays.data.map((row) => row.holiday_on))) ?? 0;
    const warning = days > 0 && exceedsSickYearLimit("sick_other", accumulated, days) ? { accumulated, days } : null;
    return NextResponse.json({ warning }, { headers: { "Cache-Control": "private, no-store" } });
  } catch {
    return NextResponse.json({ error: "병가 누적 일수를 확인하지 못했습니다." }, { status: 500 });
  }
}
