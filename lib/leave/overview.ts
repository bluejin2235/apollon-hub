import type { SupabaseClient } from "@supabase/supabase-js";
import { kstToday, loadLedger, sampleLedger, type LeaveLedger } from "@/lib/leave/ledger-db";
import { nameMap } from "@/lib/leave/names";
import { addDays, summarizeLedger } from "@/lib/leave/calc";
import { isWeekend, type LeaveType } from "@/lib/leave/rules";
import { LIST_TYPES, type AnnualOverview, type AnnualTeam, type MyLeave, type PendingLeave, type StaffBalance, type StaffRecords, type TeamEvent } from "@/lib/leave/annual";

const TEAM_KIND: Record<string, TeamEvent["kind"]> = {
  annual: "whole",
  half: "afternoon",
  half_am: "morning",
  half_pm: "afternoon",
  sick_work: "sick",
  sick_other: "sick",
  sick: "sick",
  congrats: "congrats",
  birthday_half: "birthday_half",
  menstrual: "off",
  refresh: "refresh",
  refresh_use: "refresh"
};

async function readAll<T>(read: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: unknown }>): Promise<T[]> {
  const rows: T[] = [];
  const pageSize = 500;
  for (let from = 0; ; from += pageSize) {
    const { data, error } = await read(from, from + pageSize - 1);
    if (error || !data) throw new Error("연차대장 자료를 불러오지 못했습니다.");
    rows.push(...data);
    if (data.length < pageSize) return rows;
  }
}

export async function buildAnnualPersonal(admin: SupabaseClient, userId: string, fallbackName: string, asOf = kstToday()): Promise<AnnualOverview | null> {
  const year = asOf.slice(0, 4);
  const [staffQ, profQ, mineQ, holQ, ownLedger, pendQ] = await Promise.all([
    admin.from("leave_staff").select("hire_date, dept, position, birthday_month, birthday_day").eq("user_id", userId).maybeSingle(),
    admin.from("profiles").select("name").eq("id", userId).maybeSingle(),
    admin.from("leave_requests").select("id, leave_type, start_on, end_on, days, reason").eq("user_id", userId).eq("status", "confirmed").in("leave_type", LIST_TYPES).order("start_on", { ascending: true }),
    admin.from("leave_holidays").select("holiday_on, label, kind"),
    loadLedger(admin, userId, asOf),
    admin
      .from("leave_requests")
      .select("id, leave_type, start_on, end_on, days, status, decision_note, reason")
      .eq("user_id", userId)
      .in("status", ["requested", "rejected"])
      .in("leave_type", LIST_TYPES)
      .order("start_on", { ascending: true })
  ]);
  if (mineQ.error || holQ.error) return null;

  const pending: PendingLeave[] = (pendQ.data ?? []).map((r) => ({
    id: String(r.id),
    type: r.leave_type as LeaveType,
    startOn: String(r.start_on),
    endOn: String(r.end_on),
    days: Number(r.days),
    status: r.status as "requested" | "rejected",
    requestReason: r.leave_type === "birthday_half" ? r.reason : null,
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
    changeRequested: open.has(String(r.id)),
    requestReason: r.leave_type === "birthday_half" ? r.reason : null
  }));

  let ledger = ownLedger;
  const sample = !ledger && process.env.NODE_ENV !== "production";
  if (sample) ledger = sampleLedger(asOf);
  const uses = (ledger?.uses ?? []).filter((u) => u.date.slice(0, 4) === year);
  const lots = ledger?.lots ?? [];
  const refreshLots = lots.filter((lot) => lot.kind === "refresh");
  const refreshIds = new Set(refreshLots.map((lot) => lot.id));
  const carryLots = lots.filter((lot) => lot.kind === "carryover" && lot.grantedOn.slice(0, 4) === year);
  const carryIds = new Set(carryLots.map((lot) => lot.id));
  const grantIds = new Set(lots.filter((lot) => lot.kind === "annual" && lot.grantedOn.slice(0, 4) === year).map((lot) => lot.id));
  const requestDebits: NonNullable<AnnualOverview["requestDebits"]> = {};
  const holidayDebits: NonNullable<AnnualOverview["holidayDebits"]> = {};
  const refreshByDate = new Map<string, number>();
  for (const use of uses) {
    const holiday = use.id.startsWith("h:");
    if (!holiday && !use.id.startsWith("r:") && !use.id.startsWith("s:")) continue;
    const refresh = use.from.reduce((sum, part) => sum + (refreshIds.has(part.lotId) ? part.days : 0), 0);
    if (!holiday && refresh > 0) refreshByDate.set(use.date, (refreshByDate.get(use.date) ?? 0) + refresh);
    const carry = use.from.reduce((sum, part) => sum + (carryIds.has(part.lotId) ? part.days : 0), 0);
    const grant = use.from.reduce((sum, part) => sum + (grantIds.has(part.lotId) ? part.days : 0), 0);
    if (carry > 0 || grant > 0) {
      const debits = holiday ? holidayDebits : requestDebits;
      debits[use.id.slice(2)] = { refresh, carry, grant };
    }
  }
  const balance = summarizeLedger(ledger, year);
  const { carryRemain, carryExpired } = balance;
  const carryExp = carryLots.find((l) => l.expiresOn)?.expiresOn ?? null;
  const fmtLong = (d: string) => `${+d.slice(0, 4)}년 ${+d.slice(5, 7)}월 ${+d.slice(8, 10)}일`;
  const carryNote = carryExpired > 0 && carryExp ? `이월분 ${carryExpired.toFixed(2)}일은 ${fmtLong(carryExp)} 소멸` : carryRemain > 0 && carryExp ? `이월분은 ${fmtLong(carryExp)}까지 사용` : null;

  const body: AnnualOverview = {
    asOf,
    requestDebits,
    holidayDebits,
    me: {
      userId,
      name: String(profQ.data?.name ?? fallbackName),
      dept: (staffQ.data?.dept as string | null) ?? null,
      position: (staffQ.data?.position as string | null) ?? null,
      hireDate: staffQ.data?.hire_date ? String(staffQ.data.hire_date) : null,
      birthday: staffQ.data?.birthday_month && staffQ.data?.birthday_day ? `${String(staffQ.data.birthday_month).padStart(2, "0")}-${String(staffQ.data.birthday_day).padStart(2, "0")}` : null
    },
    pending,
    balance: {
      ...balance,
      refreshUsed: uses.flatMap((use) => use.from).filter((part) => refreshIds.has(part.lotId)).reduce((sum, part) => sum + part.days, 0),
      refreshExpires: [...new Set(refreshLots.flatMap((lot) => lot.remaining > 0 && lot.expiresOn ? [lot.expiresOn] : []))].sort(),
      carry: carryRemain,
      carryNote,
      grantNote: `올해 부여분은 ${year}년 12월 31일까지 사용`,
      usedPast: uses.filter((u) => u.date < asOf).reduce((a, u) => a + u.days, 0),
      usedPlanned: uses.filter((u) => u.date >= asOf).reduce((a, u) => a + u.days, 0),
      sample
    },
    mine,
    refreshUses: [...refreshByDate].map(([date, days]) => ({ kind: "refresh", startOn: date, endOn: date, days })),
    holidays: (holQ.data ?? []).map((h) => ({ date: String(h.holiday_on), label: (h.label as string | null) ?? null, kind: String(h.kind ?? "company") }))
  };
  return body;
}

export async function buildCalendarMonth(admin: SupabaseClient, first: string, last: string): Promise<TeamEvent[]> {
  const [requests, imported] = await Promise.all([
    readAll((from, to) => admin.from("leave_requests")
      .select("id, user_id, leave_type, start_on, end_on, days").eq("status", "confirmed")
      .gte("end_on", first).lte("start_on", last).order("id").range(from, to)),
    readAll((from, to) => admin.from("leave_legacy_daily")
      .select("user_id, person_name, kind, start_on, end_on, days").neq("kind", "company_holiday")
      .gte("end_on", first).lte("start_on", last).order("id").range(from, to))
  ]);
  const ids = [...new Set(requests.map((row) => String(row.user_id)))];
  const names = new Map((await Promise.all(Array.from({ length: Math.ceil(ids.length / 100) }, (_, i) =>
    nameMap(admin, ids.slice(i * 100, (i + 1) * 100))
  ))).flatMap((map) => [...map]));
  const events: TeamEvent[] = requests.map((row) => ({
    ...(row.leave_type === "menstrual" ? {} : { requestId: String(row.id), days: Number(row.days) }),
    date: row.start_on, startOn: row.start_on, endOn: row.end_on,
    userId: String(row.user_id), name: names.get(String(row.user_id)) || "이름 미등록", kind: TEAM_KIND[row.leave_type] ?? "other"
  }));
  const key = (event: TeamEvent) => JSON.stringify([event.userId, event.kind, event.startOn, event.endOn, event.days]);
  const existing = new Set(events.map(key));
  for (const row of imported) {
    const event: TeamEvent = {
      date: row.start_on, startOn: row.start_on, endOn: row.end_on,
      ...(row.kind === "menstrual" ? {} : { days: Number(row.days) }),
      userId: row.user_id ? String(row.user_id) : "", name: row.person_name, kind: TEAM_KIND[row.kind] ?? "other"
    };
    if (!row.user_id || !existing.has(key(event))) events.push(event);
  }
  const debits = new Map<string, TeamEvent[]>();
  for (const event of events) {
    if (!event.requestId || !["whole", "morning", "afternoon", "sick"].includes(event.kind) || event.date < first || event.date > last) continue;
    const bucket = debits.get(event.userId) ?? [];
    bucket.push(event);
    debits.set(event.userId, bucket);
  }
  const jobs = [...debits];
  let next = 0;
  const markers = await Promise.all(Array.from({ length: Math.min(8, jobs.length) }, async () => {
    const result: TeamEvent[] = [];
    while (next < jobs.length) {
      const [userId, candidates] = jobs[next++];
      const debited = refreshDebits(await loadLedger(admin, userId, kstToday()));
      for (const { requestId, date, name } of candidates) {
        if (debited.has(`r:${requestId}`) || debited.has(`s:${requestId}`)) result.push({ date, name, userId, kind: "refresh" });
      }
    }
    return result;
  }));
  return events.concat(markers.flat());
}

function refreshDebits(ledger: LeaveLedger | null): Set<string> {
  const refreshLots = new Set(ledger?.lots.filter((lot) => lot.kind === "refresh").map((lot) => lot.id));
  return new Set(ledger?.uses.filter((use) => use.from.some((source) => refreshLots.has(source.lotId))).map((use) => use.id));
}

export async function buildAnnualTeam(admin: SupabaseClient, asOf = kstToday(), includeCalendar = true): Promise<AnnualTeam> {
  const year = asOf.slice(0, 4);
  const firstDate = addDays(asOf, -62);
  const lastDate = addDays(asOf, 400);
  const firstRecordDate = [firstDate, year + "-01-01"].sort()[0];
  const [teamRows, staffRows, usageRows] = await Promise.all([
    includeCalendar ? readAll((from, to) => admin.from("leave_requests").select("id, user_id, leave_type, start_on, end_on, days").eq("status", "confirmed").gte("end_on", firstRecordDate).lte("start_on", lastDate).order("id").range(from, to)) : [],
    readAll((from, to) => admin.from("leave_staff").select("user_id, dept, birthday_month, birthday_day, leave_date").order("user_id").range(from, to)),
    readAll((from, to) => admin.from("leave_legacy_usage").select("user_id, year, carry_in, grant_days, refresh, monthly, remaining").gte("year", 2021).lt("year", year).order("id").range(from, to))
  ]);
  const activeStaff = staffRows.filter((row) => !row.leave_date);
  const staffIds = activeStaff.map((row) => String(row.user_id));
  const ledgerIds = [...new Set([...staffIds, ...teamRows.map((row) => String(row.user_id))])];
  const nameIds = [...new Set([...staffRows.map((row) => String(row.user_id)), ...ledgerIds])];
  const ledgers = new Map<string, LeaveLedger | null>();
  let next = 0;
  const [names] = await Promise.all([
    Promise.all(Array.from({ length: Math.ceil(nameIds.length / 100) }, (_, i) => nameMap(admin, nameIds.slice(i * 100, (i + 1) * 100))))
      .then((maps) => new Map(maps.flatMap((map) => [...map]))),
    Promise.all(Array.from({ length: Math.min(8, ledgerIds.length) }, async () => {
      while (next < ledgerIds.length) {
        const id = ledgerIds[next++];
        ledgers.set(id, await loadLedger(admin, id, asOf));
      }
    }))
  ]);

  const records = new Map<string, StaffRecords>(staffIds.map((id) => [id, { years: [] }]));
  const nullable = (value: unknown) => value == null ? null : Number(value);
  for (const row of usageRows) {
    const monthly = Array.from({ length: 12 }, (_, i) => Number(row.monthly?.[i] ?? 0));
    records.get(String(row.user_id))?.years.push({
      year: Number(row.year), monthly, used: monthly.reduce((sum, days) => sum + days, 0),
      carry: nullable(row.carry_in), grant: nullable(row.grant_days), refresh: nullable(row.refresh), remaining: nullable(row.remaining)
    });
  }
  for (const [id, record] of records) {
    const ledger = ledgers.get(id) ?? null;
    if (!ledger) continue;
    const balance = summarizeLedger(ledger, year);
    const monthly = Array.from({ length: 12 }, () => 0);
    for (const use of ledger.uses) {
      if (use.date.startsWith(year)) monthly[Number(use.date.slice(5, 7)) - 1] += use.days;
    }
    const { carryGiven, carryUsed, carryRemain, carryExpired, grant, grantUsed, grantRemain, refreshGiven, used, remaining } = balance;
    record.years.push({ year: Number(year), carry: carryGiven, carryUsed, carryRemain, carryExpired, grant, grantUsed, grantRemain, refresh: refreshGiven, used, remaining, monthly });
  }

  const team: TeamEvent[] = [];
  const refreshUses = new Map(includeCalendar ? [...ledgers].map(([id, ledger]) => [id, refreshDebits(ledger)] as const) : []);
  for (const row of teamRows) {
    const id = String(row.user_id);
    const kind = TEAM_KIND[String(row.leave_type)] ?? "other";
    const name = names.get(id) || "이름 미등록";
    const start = String(row.start_on);
    const end = String(row.end_on);
    for (let date = start < firstRecordDate ? firstRecordDate : start; date <= end && date <= lastDate; date = addDays(date, 1)) {
      if (kind !== "congrats" && kind !== "off" && isWeekend(date)) continue;
      team.push({ ...(kind === "off" ? {} : { requestId: String(row.id), days: Number(row.days) }), startOn: start, endOn: end, date, userId: id, name, kind });
    }
    // 자동 차감된 리프레시는 장부의 사용일(신청 시작일)에 표시한다.
    const debited = refreshUses.get(id);
    if (kind !== "refresh" && start >= firstDate && (debited?.has(`r:${row.id}`) || debited?.has(`s:${row.id}`))) {
      team.push({ date: start, userId: id, name, kind: "refresh" });
    }
  }

  const birthdays = activeStaff.filter((row) => row.birthday_month && row.birthday_day).map((row) => ({
    userId: String(row.user_id),
    name: names.get(String(row.user_id)) || "이름 미등록",
    month: Number(row.birthday_month),
    day: Number(row.birthday_day)
  }));
  const everyone: StaffBalance[] = activeStaff.map((row) => {
    const id = String(row.user_id);
    return {
      userId: id,
      name: names.get(id) || "이름 미등록",
      dept: row.dept ?? null,
      ...summarizeLedger(ledgers.get(id) ?? null, year)
    };
  }).sort((a, b) => a.name.localeCompare(b.name, "ko"));

  const formerStaff = staffRows.filter((row) => row.leave_date).map((row) => ({
    userId: String(row.user_id), name: names.get(String(row.user_id)) || "이름 미등록", dept: row.dept ?? null
  })).sort((a, b) => a.name.localeCompare(b.name, "ko"));

  return { asOf, everyone, formerStaff, team, birthdays, records: Object.fromEntries(records) };
}
