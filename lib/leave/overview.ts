import { departedProfileIds, isActiveStaff, employedInYear } from "@/lib/leave/staff-status";
import type { SupabaseClient } from "@supabase/supabase-js";
import { kstToday, loadLedger, loadLedgerHolidays, loadLedgerStaff, sampleLedger, type LeaveLedger, type LedgerReads } from "@/lib/leave/ledger-db";
import { birthdaySearchEnd, effectiveBirthdayDates, staffBirthday } from "@/lib/leave/birthday";
import { nameMap } from "@/lib/leave/names";
import { addDays, summarizeLedger } from "@/lib/leave/calc";
import { isLeaveStaffId, isWeekend, workdayRange, type LeaveType } from "@/lib/leave/rules";
import { showHealthLeave, LIST_TYPES, type AnnualOverview, type AnnualTeam, type MyLeave, type PendingLeave, type StaffBalance, type StaffRecords, type TeamEvent } from "@/lib/leave/annual";

const isCalendarKind = (kind: string) => kind !== "refresh" && kind !== "refresh_use";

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
  health_am: "health_am",
  health_pm: "health_pm"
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

export async function buildAnnualPersonal(admin: SupabaseClient, userId: string, fallbackName: string, asOf = kstToday(), ledgerPromise = loadLedger(admin, userId, asOf, { includeNextYearBalance: true }), reads?: LedgerReads & { profile: PromiseLike<{ data: { name: string | null } | null }> }): Promise<AnnualOverview | null> {
  const year = asOf.slice(0, 4);
  const minePromise = Promise.resolve(admin.from("leave_requests").select("id, leave_type, start_on, end_on, days, reason, event_on").eq("user_id", userId).eq("status", "confirmed").in("leave_type", LIST_TYPES).order("start_on", { ascending: true }))
    .then(async ({ data, error }) => {
      const rows = data ?? [];
      const openQ = !error && rows.length
        ? await admin.from("leave_change_requests").select("request_id").eq("status", "open").in("request_id", rows.map((row) => String(row.id)))
        : null;
      return { rows, error, open: new Set((openQ?.data ?? []).map((row) => String(row.request_id))) };
    });
  const [staffQ, profQ, mineQ, holQ, ownLedger, pendQ] = await Promise.all([
    reads?.staff ?? loadLedgerStaff(admin, userId),
    reads?.profile ?? admin.from("profiles").select("name").eq("id", userId).maybeSingle(),
    minePromise,
    reads?.holidays ?? loadLedgerHolidays(admin),
    ledgerPromise,
    admin
      .from("leave_requests")
      .select("id, leave_type, start_on, end_on, days, status, decision_note, reason, event_on")
      .eq("user_id", userId)
      .or("status.in.(requested,rejected),and(status.eq.cancelled,leave_type.eq.birthday_half)")
      .in("leave_type", LIST_TYPES)
      .order("start_on", { ascending: true })
  ]);
  if (mineQ.error || holQ.error) return null;

  const holidays = new Set(holQ.data.map((row) => row.holiday_on));
  const pending: PendingLeave[] = (pendQ.data ?? []).map((row) => effectiveBirthdayDates(row, holidays)).map((r) => ({
    id: String(r.id),
    type: r.leave_type as LeaveType,
    startOn: String(r.start_on),
    endOn: String(r.end_on),
    days: Number(r.days),
    status: r.status as PendingLeave["status"],
    birthdayEventOn: r.leave_type === "birthday_half" ? r.event_on : null,
    requestReason: r.leave_type === "birthday_half" ? r.reason : null,
    note: (r.decision_note as string | null) ?? null
  }));
  const requestDays = new Map<string, number>();
  for (const use of ownLedger?.uses ?? []) {
    if (!use.id.startsWith("r:")) continue;
    const id = use.id.slice(2);
    requestDays.set(id, (requestDays.get(id) ?? 0) + use.days);
  }
  const mine: MyLeave[] = mineQ.rows.map((row) => effectiveBirthdayDates(row, holidays)).map((r) => ({
    id: String(r.id),
    type: r.leave_type as LeaveType,
    startOn: String(r.start_on),
    endOn: String(r.end_on),
    days: ownLedger && r.leave_type !== "birthday_half" ? requestDays.get(String(r.id)) ?? 0 : Number(r.days),
    changeRequested: mineQ.open.has(String(r.id)),
    birthdayEventOn: r.leave_type === "birthday_half" ? r.event_on : null,
    requestReason: r.leave_type === "birthday_half" ? r.reason : null
  }));

  let ledger = ownLedger;
  const sample = !ledger && process.env.NODE_ENV !== "production";
  if (sample) ledger = sampleLedger(asOf);
  const uses = (ledger?.uses ?? []).filter((u) => u.date.slice(0, 4) === year);
  const lots = ledger?.lots ?? [];
  const refreshLots = lots.filter((lot) => lot.kind === "refresh" && lot.grantedOn <= asOf);
  const refreshIds = new Set(refreshLots.map((lot) => lot.id));
  const carryLots = lots.filter((lot) => lot.kind === "carryover" && lot.grantedOn.slice(0, 4) === year);
  const carryIds = new Set(carryLots.map((lot) => lot.id));
  const grantIds = new Set(lots.filter((lot) => lot.kind === "annual" && lot.grantedOn.slice(0, 4) === year).map((lot) => lot.id));
  const requestDebits: NonNullable<AnnualOverview["requestDebits"]> = {};
  const holidayDebits: NonNullable<AnnualOverview["holidayDebits"]> = {};
  const companyHolidayUsed = { days: 0, refresh: 0, carry: 0, grant: 0 };
  const refreshByDate = new Map<string, number>();
  for (const use of uses) {
    const holiday = use.id.startsWith("h:");
    if (!holiday && !use.id.startsWith("r:") && !use.id.startsWith("s:")) continue;
    const refresh = use.from.reduce((sum, part) => sum + (refreshIds.has(part.lotId) ? part.days : 0), 0);
    if (!holiday && refresh > 0) refreshByDate.set(use.date, (refreshByDate.get(use.date) ?? 0) + refresh);
    const carry = use.from.reduce((sum, part) => sum + (carryIds.has(part.lotId) ? part.days : 0), 0);
    const grant = use.from.reduce((sum, part) => sum + (grantIds.has(part.lotId) ? part.days : 0), 0);
    if (holiday) {
      companyHolidayUsed.days += use.days;
      companyHolidayUsed.refresh += refresh;
      companyHolidayUsed.carry += carry;
      companyHolidayUsed.grant += grant;
    }
    if (refresh > 0 || carry > 0 || grant > 0) {
      const debits = holiday ? holidayDebits : requestDebits;
      const id = use.id.slice(2);
      const previous = debits[id];
      debits[id] = {
        refresh: (previous?.refresh ?? 0) + refresh,
        carry: (previous?.carry ?? 0) + carry,
        grant: (previous?.grant ?? 0) + grant
      };
    }
  }
  const previousYearAdvance = { carry: 0, grant: 0, refresh: 0 };
  for (const use of uses.filter((entry) => entry.id.startsWith("d:"))) {
    for (const part of use.from) {
      if (carryIds.has(part.lotId)) previousYearAdvance.carry += part.days;
      if (grantIds.has(part.lotId)) previousYearAdvance.grant += part.days;
      if (refreshIds.has(part.lotId)) previousYearAdvance.refresh += part.days;
    }
  }
  const balance = ledger?.currentBalance ?? summarizeLedger(ledger, year);
  const { carryRemain, carryExpired } = balance;
  const carryExp = carryLots.find((l) => l.expiresOn)?.expiresOn ?? null;
  const fmtLong = (d: string) => `${+d.slice(0, 4)}년 ${+d.slice(5, 7)}월 ${+d.slice(8, 10)}일`;
  const carryNote = carryExpired > 0 && carryExp ? `이월분 ${carryExpired.toFixed(2)}일은 ${fmtLong(carryExp)} 소멸` : carryRemain > 0 && carryExp ? `이월분은 ${fmtLong(carryExp)}까지 사용` : null;

  const birthday = staffBirthday(staffQ.data);
  const body: AnnualOverview = {
    asOf,
    nextYearBalance: ownLedger?.nextYearBalance,
    ledgerYears: [...new Set(lots.map((lot) => Number(lot.grantedOn.slice(0, 4))))],
    requestDebits,
    holidayDebits,
    companyHolidayUsed,
    me: {
      showHealth: showHealthLeave(staffQ.data?.gender),
      userId,
      name: String(profQ.data?.name ?? fallbackName),
      dept: (staffQ.data?.dept as string | null) ?? null,
      position: (staffQ.data?.position as string | null) ?? null,
      hireDate: staffQ.data?.hire_date ? String(staffQ.data.hire_date) : null,
      birthday: birthday ? `${String(birthday.month).padStart(2, "0")}-${String(birthday.day).padStart(2, "0")}` : null
    },
    pending,
    balance: {
      ...balance,
      nextYearUsed: ledger?.debt ?? 0,
      previousYearAdvance,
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

async function loadCalendarRequests(admin: SupabaseClient, first: string, last: string, holidayPromise: ReturnType<typeof loadLedgerHolidays>) {
  const { data, error } = await holidayPromise;
  if (error) throw error;
  const holidays = new Set(data.map((row) => row.holiday_on));
  const through = birthdaySearchEnd(last, holidays);
  const rows = await readAll((from, to) => admin.from("leave_requests")
    .select("id, user_id, leave_type, start_on, end_on, days, reason").eq("status", "confirmed")
    .gte("end_on", first).lte("start_on", through).order("id").range(from, to));
  return rows.filter((row) => isLeaveStaffId(row.user_id))
    .map((row) => effectiveBirthdayDates(row, holidays)).flatMap(row => {
      if (!["half_am", "half_pm"].includes(row.leave_type) || row.start_on === row.end_on) return [row];
      const tail = workdayRange(addDays(row.start_on, 1), row.end_on, holidays);
      return [
        { ...row, end_on: row.start_on, days: 0.5 },
        ...(tail ? [{ ...row, leave_type: "annual", start_on: tail.first, end_on: tail.last, days: tail.days }] : [])
      ];
    }).filter((row) => row.end_on >= first && row.start_on <= last);
}

export async function buildCalendarMonth(admin: SupabaseClient, first: string, last: string): Promise<TeamEvent[]> {
  const [requests, imported] = await Promise.all([
    loadCalendarRequests(admin, first, last, loadLedgerHolidays(admin)),
    readAll((from, to) => admin.from("leave_legacy_daily")
      .select("user_id, person_name, kind, start_on, end_on, days").neq("kind", "company_holiday")
      .gte("end_on", first).lte("start_on", last).order("id").range(from, to))
  ]);
  const ids = [...new Set(requests.map((row) => String(row.user_id)))];
  const names = new Map((await Promise.all(Array.from({ length: Math.ceil(ids.length / 100) }, (_, i) =>
    nameMap(admin, ids.slice(i * 100, (i + 1) * 100))
  ))).flatMap((map) => [...map]));
  const events: TeamEvent[] = requests.filter((row) => isCalendarKind(row.leave_type)).map((row) => ({
    ...(row.leave_type === "menstrual" ? {} : { requestId: String(row.id), days: Number(row.days) }),
    date: row.start_on, startOn: row.start_on, endOn: row.end_on,
    userId: String(row.user_id), name: names.get(String(row.user_id)) || "이름 미등록", kind: TEAM_KIND[row.leave_type] ?? "other"
  }));
  const key = (event: TeamEvent) => JSON.stringify([event.userId, event.kind, event.startOn, event.endOn, event.days]);
  const existing = new Set(events.map(key));
  for (const row of imported) {
    if (!isLeaveStaffId(row.user_id) || !isCalendarKind(row.kind)) continue;
    const event: TeamEvent = {
      date: row.start_on, startOn: row.start_on, endOn: row.end_on,
      ...(row.kind === "menstrual" ? {} : { days: Number(row.days) }),
      userId: row.user_id ? String(row.user_id) : "", name: row.person_name, kind: TEAM_KIND[row.kind] ?? "other"
    };
    if (!row.user_id || !existing.has(key(event))) events.push(event);
  }
  // 1월 달력의 앞쪽에는 전년도 12월도 들어가므로 가운데 날짜로 표시 연도를 정한다.
  const year = addDays(first, 14).slice(0, 4);
  const employees = [...new Set(events.map(event => event.userId).filter(Boolean))];
  const hidden = new Set<string>();
  for (let i = 0; i < employees.length; i += 100) {
    const batch = employees.slice(i, i + 100);
    const [staff, departed] = await Promise.all([
      admin.from("leave_staff").select("user_id, leave_date").in("user_id", batch),
      departedProfileIds(admin, batch)
    ]);
    if (staff.error) throw staff.error;
    const dates = new Map(staff.data.map(row => [row.user_id, row.leave_date]));
    for (const id of batch) {
      const leave_date = dates.get(id);
      if ((departed.has(id) || !isActiveStaff({ leave_date })) && leave_date?.slice(0, 4) !== year) hidden.add(id);
    }
  }
  return events.filter(event => !hidden.has(event.userId));
}

export async function buildAnnualTeam(admin: SupabaseClient, asOf = kstToday(), includeCalendar = true): Promise<AnnualTeam> {
  const year = asOf.slice(0, 4);
  const firstDate = addDays(asOf, -62);
  const lastDate = addDays(asOf, 400);
  const firstRecordDate = [firstDate, year + "-01-01"].sort()[0];
  const holidayPromise = loadLedgerHolidays(admin);
  const [teamRows, allStaffRows, usageRows, health, archivedHealth, holidayRows] = await Promise.all([
    includeCalendar ? loadCalendarRequests(admin, firstRecordDate, lastDate, holidayPromise) : [],
    readAll((from, to) => admin.from("leave_staff").select("user_id, dept, gender, birthday_month, birthday_day, hire_date, leave_date").order("user_id").range(from, to)),
    readAll((from, to) => admin.from("leave_legacy_usage").select("user_id, year, carry_in, grant_days, refresh, monthly, remaining").gte("year", 2021).lt("year", year).order("id").range(from, to)),
    readAll((from, to) => admin.from("leave_requests").select("user_id, start_on, days")
      .eq("leave_type", "menstrual").eq("status", "confirmed").lte("start_on", asOf).order("id").range(from, to)),
    readAll((from, to) => admin.from("leave_legacy_daily").select("user_id, start_on, days")
      .eq("kind", "menstrual").lte("start_on", asOf).order("id").range(from, to)),
    holidayPromise
  ]);
  if (holidayRows.error) throw holidayRows.error;
  const staffRows = allStaffRows.filter((row) => isLeaveStaffId(row.user_id));
  const inactive = await departedProfileIds(admin, staffRows.map(row => row.user_id));
  const activeStaff = staffRows.filter((row) => !inactive.has(row.user_id) && isActiveStaff(row, asOf));
  const former = staffRows.filter((row) => inactive.has(row.user_id) || !isActiveStaff({ leave_date: row.leave_date }, asOf));
  const staffIds = [...activeStaff, ...former.filter((row) => row.leave_date && employedInYear(row, Number(year)))].map((row) => String(row.user_id));
  const nameIds = [...new Set([...staffRows, ...teamRows].map((row) => String(row.user_id)))];
  const ledgers = new Map<string, LeaveLedger | null>();
  let next = 0;
  const [names] = await Promise.all([
    Promise.all(Array.from({ length: Math.ceil(nameIds.length / 100) }, (_, i) => nameMap(admin, nameIds.slice(i * 100, (i + 1) * 100))))
      .then((maps) => new Map(maps.flatMap((map) => [...map]))),
    Promise.all(Array.from({ length: Math.min(8, staffIds.length) }, async () => {
      while (next < staffIds.length) {
        const id = staffIds[next++];
        ledgers.set(id, await loadLedger(admin, id, asOf, { reads: { holidays: holidayPromise } }));
      }
    }))
  ]);

  const people = new Map(staffRows.map((row) => [String(row.user_id), row]));
  const records = new Map<string, StaffRecords>([...people.keys()].map((id) => [id, { years: [] }]));
  const nullable = (value: unknown) => value == null ? null : Number(value);
  for (const row of usageRows) {
    const person = people.get(String(row.user_id));
    if (!person || !employedInYear(person, Number(row.year))) continue;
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
  const holidays = new Set(holidayRows.data.map(row => row.holiday_on));
  for (const row of teamRows) {
    if (!isCalendarKind(row.leave_type)) continue;
    const id = String(row.user_id);
    const kind = TEAM_KIND[String(row.leave_type)] ?? "other";
    const name = names.get(id) || "이름 미등록";
    const start = String(row.start_on);
    const end = String(row.end_on);
    for (let date = start < firstRecordDate ? firstRecordDate : start; date <= end && date <= lastDate; date = addDays(date, 1)) {
      if (kind !== "congrats" && kind !== "off" && isWeekend(date)) continue;
      if (kind === "whole" && holidays.has(date)) continue;
      team.push({ ...(kind === "off" ? {} : { requestId: String(row.id), days: Number(row.days) }), startOn: start, endOn: end, date, userId: id, name, kind });
    }
  }

  const birthdays = activeStaff.filter((row) => row.birthday_month && row.birthday_day).map((row) => ({
    userId: String(row.user_id),
    name: names.get(String(row.user_id)) || "이름 미등록",
    month: Number(row.birthday_month),
    day: Number(row.birthday_day)
  }));
  const healthByUser = new Map<string, Record<string, number>>();
  const seen = new Set<string>();
  for (const row of [...health, ...archivedHealth]) {
    const key = row.user_id + ":" + row.start_on;
    if (seen.has(key)) continue;
    seen.add(key);
    const totals = healthByUser.get(row.user_id) ?? {};
    const y = row.start_on.slice(0, 4);
    totals[y] = (totals[y] ?? 0) + Number(row.days);
    healthByUser.set(row.user_id, totals);
  }
  const balances = (rows: typeof staffRows, departed: boolean): StaffBalance[] => rows.map((row) => {
    const id = String(row.user_id);
    return {
      userId: id,
      name: names.get(id) || "이름 미등록",
      dept: row.dept ?? null,
      departed,
      healthDays: showHealthLeave(row.gender) ? healthByUser.get(id) ?? {} : undefined,
      firstYear: row.hire_date ? Number(row.hire_date.slice(0, 4)) : undefined,
      lastYear: row.leave_date ? Number(row.leave_date.slice(0, 4)) : undefined,
      ...summarizeLedger(ledgers.get(id) ?? null, year)
    };
  }).sort((a, b) => a.name.localeCompare(b.name, "ko"));

  const everyone = balances(activeStaff, false);
  const formerStaff = balances(former, true);

  return { asOf, everyone, formerStaff, team, birthdays, records: Object.fromEntries(records) };
}
