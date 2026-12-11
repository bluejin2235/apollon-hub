import type { SupabaseClient } from "@supabase/supabase-js";
import { kstToday, loadLedger, sampleLedger } from "@/lib/leave/ledger-db";
import { nameMap } from "@/lib/leave/names";
import { addDays } from "@/lib/leave/calc";
import { isWeekend, type LeaveType } from "@/lib/leave/rules";
import { LIST_TYPES, type AnnualOverview, type MyLeave, type PendingLeave, type TeamEvent } from "@/lib/leave/annual";

/** 연차·반차 새 화면이 한 번에 쓰는 자료: 내 잔여·내 휴가·팀 일정·휴일. 병가·경조 사유는 나가지 않는다. 못 불러오면 null. */
export async function buildAnnualOverview(admin: SupabaseClient, userId: string, fallbackName: string): Promise<AnnualOverview | null> {
  const asOf = kstToday();
  const year = asOf.slice(0, 4);

  const [staffQ, profQ, mineQ, teamQ, holQ] = await Promise.all([
    admin.from("leave_staff").select("hire_date, dept, position, birthday_month, birthday_day").eq("user_id", userId).maybeSingle(),
    admin.from("profiles").select("name").eq("id", userId).maybeSingle(),
    admin.from("leave_requests").select("id, leave_type, start_on, end_on, days").eq("user_id", userId).eq("status", "confirmed").in("leave_type", LIST_TYPES).order("start_on", { ascending: true }),
    admin.from("leave_requests").select("user_id, leave_type, start_on, end_on").eq("status", "confirmed").in("leave_type", LIST_TYPES).gte("end_on", addDays(asOf, -62)).lte("start_on", addDays(asOf, 400)),
    admin.from("leave_holidays").select("holiday_on, label, kind")
  ]);
  if (mineQ.error || teamQ.error || holQ.error) return null;

  const pendQ = await admin
    .from("leave_requests")
    .select("id, leave_type, start_on, end_on, days, reason, status, decision_note")
    .eq("user_id", userId)
    .in("status", ["requested", "rejected"])
    .in("leave_type", LIST_TYPES)
    .order("start_on", { ascending: true });
  const pending: PendingLeave[] = (pendQ.data ?? []).map((r) => ({
    id: String(r.id),
    type: r.leave_type as LeaveType,
    startOn: String(r.start_on),
    endOn: String(r.end_on),
    days: Number(r.days),
    reason: (r.reason as string | null) ?? null,
    status: r.status as "requested" | "rejected",
    note: (r.decision_note as string | null) ?? null
  }));
  const mineRows = mineQ.data ?? [];
  const ids = mineRows.map((r) => String(r.id));
  const openQ = ids.length ? await admin.from("leave_change_requests").select("request_id").eq("status", "open").in("request_id", ids) : { data: [] as { request_id: string }[] };
  const open = new Set((openQ.data ?? []).map((r) => String(r.request_id)));
  const mine: MyLeave[] = mineRows.map((r) => ({
    id: String(r.id),
    type: r.leave_type as LeaveType,
    startOn: String(r.start_on),
    endOn: String(r.end_on),
    days: Number(r.days),
    changeRequested: open.has(String(r.id))
  }));

  // 팀 일정: 연차·반차만 날짜별로 펼친다 (주말은 건너뜀)
  const teamRows = teamQ.data ?? [];
  const names = await nameMap(admin, teamRows.map((r) => String(r.user_id)));
  const team: TeamEvent[] = [];
  for (const r of teamRows) {
    const kind = r.leave_type === "half_am" ? "morning" : r.leave_type === "half_pm" ? "afternoon" : r.leave_type === "birthday_half" ? "afternoon" : "whole";
    for (let d = String(r.start_on), g = 0; d <= String(r.end_on) && g < 60; d = addDays(d, 1), g++) {
      if (isWeekend(d)) continue;
      team.push({ date: d, userId: String(r.user_id), name: names.get(String(r.user_id)) ?? "", kind });
    }
  }

  // 생일: 직원 정보(leave_staff)의 월·일을 해마다 달력에 표시. 재직자만.
  const bdQ = await admin.from("leave_staff").select("user_id, birthday_month, birthday_day").is("leave_date", null).not("birthday_month", "is", null);
  const bdRows = bdQ.data ?? [];
  const bdNames = await nameMap(admin, bdRows.map((r) => String(r.user_id)));
  const birthdays = bdRows.map((r) => ({ userId: String(r.user_id), name: bdNames.get(String(r.user_id)) ?? "", month: Number(r.birthday_month), day: Number(r.birthday_day) }));

  // 내 잔여 (기록이 없는 로컬에서는 예시, 운영에서는 0)
  let ledger = await loadLedger(admin, userId, asOf).catch(() => null);
  let sample = false;
  if (!ledger && process.env.NODE_ENV !== "production") {
    ledger = sampleLedger(asOf);
    sample = true;
  }
  const lots = ledger?.lots ?? [];
  const uses = (ledger?.uses ?? []).filter((u) => u.date.slice(0, 4) === year);
  const grantLots = lots.filter((l) => l.kind === "annual" && l.grantedOn.slice(0, 4) === year);
  const carryLots = lots.filter((l) => l.kind === "carryover");
  const carryRemain = carryLots.reduce((a, l) => a + l.remaining, 0);
  const carryExpired = carryLots.reduce((a, l) => a + l.expired, 0);
  const carryExp = carryLots.find((l) => l.expiresOn)?.expiresOn ?? null;
  const fmtLong = (d: string) => `${+d.slice(0, 4)}년 ${+d.slice(5, 7)}월 ${+d.slice(8, 10)}일`;
  const carryNote = carryExpired > 0 && carryExp ? `이월분 ${carryExpired.toFixed(2)}일은 ${fmtLong(carryExp)} 소멸` : carryRemain > 0 && carryExp ? `이월분은 ${fmtLong(carryExp)}까지 사용` : null;

  const usage = new Map<number, { used: number; planned: number }>();
  for (const u of uses) {
    const m = +u.date.slice(5, 7);
    const cur = usage.get(m) ?? { used: 0, planned: 0 };
    if (u.date < asOf) cur.used += u.days;
    else cur.planned += u.days;
    usage.set(m, cur);
  }

  const body: AnnualOverview = {
    asOf,
    me: {
      name: String(profQ.data?.name ?? fallbackName),
      dept: (staffQ.data?.dept as string | null) ?? null,
      position: (staffQ.data?.position as string | null) ?? null,
      hireDate: staffQ.data?.hire_date ? String(staffQ.data.hire_date) : null,
      birthday: staffQ.data?.birthday_month && staffQ.data?.birthday_day ? `${String(staffQ.data.birthday_month).padStart(2, "0")}-${String(staffQ.data.birthday_day).padStart(2, "0")}` : null
    },
    pending,
    balance: {
      remaining: ledger?.totalRemaining ?? 0,
      grant: grantLots.reduce((a, l) => a + l.days, 0),
      carry: carryRemain,
      carryGiven: carryLots.reduce((x, l) => x + l.days, 0),
      carryNote,
      grantNote: `올해 부여분은 ${year}년 12월 31일까지 사용`,
      used: uses.reduce((a, u) => a + u.days, 0),
      usedPast: uses.filter((u) => u.date < asOf).reduce((a, u) => a + u.days, 0),
      usedPlanned: uses.filter((u) => u.date >= asOf).reduce((a, u) => a + u.days, 0),
      refreshRemaining: lots.filter((l) => l.kind === "refresh").reduce((a, l) => a + l.remaining, 0),
      sample
    },
    usage: Array.from(usage.entries()).sort((a, b) => a[0] - b[0]).map(([month, v]) => ({ month, ...v })),
    mine,
    team,
    birthdays,
    holidays: (holQ.data ?? []).map((h) => ({ date: String(h.holiday_on), label: (h.label as string | null) ?? null, kind: String(h.kind ?? "company") }))
  };
  return body;
}
