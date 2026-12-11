import type { SupabaseClient } from "@supabase/supabase-js";
import { kstToday, loadLedger, sampleLedger, type LeaveLedger } from "@/lib/leave/ledger-db";
import { nameMap } from "@/lib/leave/names";
import { addDays } from "@/lib/leave/calc";
import { isWeekend, type LeaveType } from "@/lib/leave/rules";
import { LIST_TYPES, type AnnualOverview, type AnnualTeam, type MyLeave, type PendingLeave, type StaffBalance, type TeamEvent } from "@/lib/leave/annual";

const TEAM_KIND: Record<string, TeamEvent["kind"]> = {
  annual: "whole",
  half_am: "morning",
  half_pm: "afternoon",
  sick_work: "sick",
  sick_other: "sick",
  sick: "sick",
  congrats: "congrats",
  birthday_half: "birthday_half",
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

function summarizeLedger(ledger: LeaveLedger | null, year: string) {
  const lots = ledger?.lots ?? [];
  const carryLots = lots.filter((lot) => lot.kind === "carryover");
  const uses = (ledger?.uses ?? []).filter((use) => use.date.slice(0, 4) === year);
  return {
    remaining: ledger?.totalRemaining ?? 0,
    grant: lots.filter((lot) => lot.kind === "annual" && lot.grantedOn.slice(0, 4) === year).reduce((sum, lot) => sum + lot.days, 0),
    carryGiven: carryLots.reduce((sum, lot) => sum + lot.days, 0),
    refreshRemaining: lots.filter((lot) => lot.kind === "refresh").reduce((sum, lot) => sum + lot.remaining, 0),
    refreshGiven: lots.filter((lot) => lot.kind === "refresh").reduce((sum, lot) => sum + lot.days, 0),
    used: uses.reduce((sum, use) => sum + use.days, 0)
  };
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
  const carryLots = (ledger?.lots ?? []).filter((l) => l.kind === "carryover");
  const carryRemain = carryLots.reduce((a, l) => a + l.remaining, 0);
  const carryExpired = carryLots.reduce((a, l) => a + l.expired, 0);
  const carryExp = carryLots.find((l) => l.expiresOn)?.expiresOn ?? null;
  const fmtLong = (d: string) => `${+d.slice(0, 4)}년 ${+d.slice(5, 7)}월 ${+d.slice(8, 10)}일`;
  const carryNote = carryExpired > 0 && carryExp ? `이월분 ${carryExpired.toFixed(2)}일은 ${fmtLong(carryExp)} 소멸` : carryRemain > 0 && carryExp ? `이월분은 ${fmtLong(carryExp)}까지 사용` : null;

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
      ...summarizeLedger(ledger, year),
      carry: carryRemain,
      carryNote,
      grantNote: `올해 부여분은 ${year}년 12월 31일까지 사용`,
      usedPast: uses.filter((u) => u.date < asOf).reduce((a, u) => a + u.days, 0),
      usedPlanned: uses.filter((u) => u.date >= asOf).reduce((a, u) => a + u.days, 0),
      sample
    },
    mine,
    holidays: (holQ.data ?? []).map((h) => ({ date: String(h.holiday_on), label: (h.label as string | null) ?? null, kind: String(h.kind ?? "company") }))
  };
  return body;
}

export async function buildAnnualTeam(admin: SupabaseClient, asOf = kstToday()): Promise<AnnualTeam> {
  const year = asOf.slice(0, 4);
  const firstDate = addDays(asOf, -62);
  const lastDate = addDays(asOf, 400);
  const [teamRows, staffRows] = await Promise.all([
    readAll((from, to) => admin.from("leave_requests").select("id, user_id, leave_type, start_on, end_on").eq("status", "confirmed").gte("end_on", firstDate).lte("start_on", lastDate).order("id").range(from, to)),
    readAll((from, to) => admin.from("leave_staff").select("user_id, dept, birthday_month, birthday_day").is("leave_date", null).order("user_id").range(from, to))
  ]);
  const staffIds = staffRows.map((row) => String(row.user_id));
  const ledgerIds = [...new Set([...staffIds, ...teamRows.map((row) => String(row.user_id))])];
  const ledgers = new Map<string, LeaveLedger | null>();
  let next = 0;
  const [names] = await Promise.all([
    Promise.all(Array.from({ length: Math.ceil(ledgerIds.length / 100) }, (_, i) => nameMap(admin, ledgerIds.slice(i * 100, (i + 1) * 100))))
      .then((maps) => new Map(maps.flatMap((map) => [...map]))),
    Promise.all(Array.from({ length: Math.min(8, ledgerIds.length) }, async () => {
      while (next < ledgerIds.length) {
        const id = ledgerIds[next++];
        ledgers.set(id, await loadLedger(admin, id, asOf));
      }
    }))
  ]);

  const team: TeamEvent[] = [];
  const refreshUses = new Map<string, Set<string>>();
  for (const [id, ledger] of ledgers) {
    if (!ledger) continue;
    const refreshLots = new Set(ledger.lots.filter((lot) => lot.kind === "refresh").map((lot) => lot.id));
    refreshUses.set(id, new Set(ledger.uses.filter((use) => use.from.some((source) => refreshLots.has(source.lotId))).map((use) => use.id)));
  }
  for (const row of teamRows) {
    const id = String(row.user_id);
    const kind = TEAM_KIND[String(row.leave_type)] ?? "other";
    const name = names.get(id) || "이름 미등록";
    const start = String(row.start_on);
    const end = String(row.end_on);
    for (let date = start < firstDate ? firstDate : start; date <= end && date <= lastDate; date = addDays(date, 1)) {
      if (kind !== "congrats" && isWeekend(date)) continue;
      team.push({ date, userId: id, name, kind });
    }
    // 자동 차감된 리프레시는 장부의 사용일(신청 시작일)에 표시한다.
    const debited = refreshUses.get(id);
    if (kind !== "refresh" && start >= firstDate && (debited?.has(`r:${row.id}`) || debited?.has(`s:${row.id}`))) {
      team.push({ date: start, userId: id, name, kind: "refresh" });
    }
  }

  const birthdays = staffRows.filter((row) => row.birthday_month && row.birthday_day).map((row) => ({
    userId: String(row.user_id),
    name: names.get(String(row.user_id)) || "이름 미등록",
    month: Number(row.birthday_month),
    day: Number(row.birthday_day)
  }));
  const everyone: StaffBalance[] = staffRows.map((row) => {
    const id = String(row.user_id);
    return {
      userId: id,
      name: names.get(id) || "이름 미등록",
      dept: row.dept ?? null,
      ...summarizeLedger(ledgers.get(id) ?? null, year)
    };
  }).sort((a, b) => a.name.localeCompare(b.name, "ko"));

  return { asOf, everyone, team, birthdays };
}
