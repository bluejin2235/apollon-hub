import { NextRequest, NextResponse } from "next/server";
import { canAccessLeaveOnServer, requireLeaveUser, requireOwnLeaveHistoryUser } from "@/lib/leave/access";
import { ensureAutoBirthday } from "@/lib/leave/birthday-auto";
import { buildLegacyResponse } from "@/lib/leave/legacy";
import { kstToday, loadLedger, loadLedgerHolidays, loadLedgerStaff } from "@/lib/leave/ledger-db";
import { monthGrid } from "@/lib/leave/annual";
import { buildAnnualPersonal, buildAnnualTeam, buildCalendarMonth } from "@/lib/leave/overview";

export const runtime = "nodejs";
const HISTORY_TIMEOUT_MS = 4_000;

/** 조회 범위에 따라 개인 자료 또는 전사 자료를 반환한다. */
export async function GET(request: NextRequest) {
  const scope = request.nextUrl.searchParams.get("scope");
  const gate = scope === "history" ? await requireOwnLeaveHistoryUser(request, true) : await requireLeaveUser(request, scope === "personal" ? "weekend-ledger" : "ledger");
  if ("error" in gate) return gate.error;
  const { admin, user } = gate;
  const asOf = kstToday();
  try {
    if (scope === "calendar") {
      const month = request.nextUrl.searchParams.get("month") ?? "";
      if (!/^20(?:2[1-9]|[3-9]\d)-(?:0[1-9]|1[0-2])$/.test(month)) {
        return NextResponse.json({ error: "조회할 달이 올바르지 않습니다." }, { status: 400 });
      }
      const grid = monthGrid(Number(month.slice(0, 4)), Number(month.slice(5)));
      return NextResponse.json({ events: await buildCalendarMonth(admin, grid[0].date < "2021-01-01" ? "2021-01-01" : grid[0].date, grid[grid.length - 1].date) });
    }
    if (scope === "team") return NextResponse.json(await buildAnnualTeam(admin, asOf, false));
    if (canAccessLeaveOnServer(user)) {
      await ensureAutoBirthday(admin, user.id, asOf).catch(() => console.error("생일 반차 지연 등록 실패"));
    }
    if (scope === "history") {
      const reads = {
        staff: Promise.resolve(loadLedgerStaff(admin, user.id)),
        holidays: Promise.resolve(loadLedgerHolidays(admin)),
        profile: Promise.resolve(admin.from("profiles").select("name").eq("id", user.id).maybeSingle())
      };
      const ledger = loadLedger(admin, user.id, asOf, { includeRequestDetails: true, includeCurrentBalance: true, includeNextYearBalance: true, reads });
      let historyTimer: ReturnType<typeof setTimeout> | undefined;
      try {
        const history = Promise.race([
          buildLegacyResponse(admin, user.id, false, true, asOf, ledger, reads).catch(() => null),
          new Promise<null>((resolve) => {
            historyTimer = setTimeout(() => resolve(null), HISTORY_TIMEOUT_MS);
          })
        ]).finally(() => clearTimeout(historyTimer));
        const [me, historyLegacy] = await Promise.all([
          buildAnnualPersonal(admin, user.id, user.email?.split("@")[0] ?? "", asOf, ledger, reads),
          history
        ]);
        if (me) return NextResponse.json({ ...me, historyLegacy }, { headers: { "Cache-Control": "private, no-store" } });
      } finally {
        clearTimeout(historyTimer);
      }
      return NextResponse.json({ error: "내 연차 자료를 불러오지 못했습니다." }, { status: 500 });
    }
    const personal = buildAnnualPersonal(admin, user.id, user.email?.split("@")[0] ?? "", asOf);
    const [me, team] = await Promise.all([personal, scope === "personal" ? null : buildAnnualTeam(admin, asOf)]);
    if (me) return NextResponse.json({ ...me, ...team }, { headers: { "Cache-Control": "private, no-store" } });
  } catch {
    return NextResponse.json({ error: "연차대장 자료를 불러오지 못했습니다." }, { status: 500 });
  }
  return NextResponse.json({ error: "내 연차 자료를 불러오지 못했습니다." }, { status: 500 });
}
