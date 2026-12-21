import { isActiveStaff } from "./staff-status";
import { createHash } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { AUTO_BIRTHDAY_REASON, birthdayOn, birthdayRuleDate, staffBirthday } from "./birthday";
import { loadLedgerHolidays, loadLedgerStaff } from "./ledger-db";
import { findLeaveOverlap } from "./request-overlap";
import { LEAVE_TEST_USER_IDS } from "./rules";
import { notifyAllStaff } from "./all-mail";

function allStaffEnabled() {
  const deployment = process.env.VERCEL_ENV;
  return (deployment ? deployment === "production" : process.env.NODE_ENV === "production")
    && process.env.LEAVE_AUTO_BIRTHDAY === "1";
}

export function autoBirthdayAllowed(userId: string) {
  const deployment = process.env.VERCEL_ENV;
  const production = deployment ? deployment === "production" : process.env.NODE_ENV === "production";
  return production ? allStaffEnabled() : LEAVE_TEST_USER_IDS.has(userId);
}

// 수동 신청과 자동 등록이 같은 직원·생일 연도의 기본 키를 사용한다.
async function birthdayRequestId(admin: SupabaseClient, userId: string, eventOn: string) {
  const seed = `생일 반차:${userId}:${eventOn.slice(0, 4)}`;
  // 반려 기록을 보존하면서 다음 신청도 수동·자동 등록이 동일한 키를 사용한다.
  for (let attempt = 0; ; attempt++) {
    const hash = createHash("sha256").update(attempt ? `${seed}:${attempt}` : seed).digest("hex");
    const id = `${hash.slice(0, 8)}-${hash.slice(8, 12)}-8${hash.slice(13, 16)}-8${hash.slice(17, 20)}-${hash.slice(20, 32)}`;
    const { data, error } = await admin.from("leave_requests").select("id").eq("id", id).eq("status", "rejected").limit(1);
    if (error) throw error;
    if (!data.length) return id;
  }
}

async function birthdayExists(admin: SupabaseClient, userId: string, eventOn: string) {
  const year = eventOn.slice(0, 4);
  const { data, error } = await admin.from("leave_requests").select("id").eq("user_id", userId)
    .eq("leave_type", "birthday_half").neq("status", "rejected").or(
      `and(event_on.gte.${year}-01-01,event_on.lte.${year}-12-31),and(event_on.is.null,start_on.gte.${year}-01-01,start_on.lte.${year}-12-31)`
    ).limit(1);
  if (error) throw error;
  return data.length > 0;
}

type BirthdayPlan = { userId: string; startOn: string; eventOn: string };

async function planBirthdays(admin: SupabaseClient, userId: string, asOf: string, holidays: ReadonlySet<string>): Promise<BirthdayPlan[]> {
  if (!autoBirthdayAllowed(userId)) return [];
  const { data, error } = await loadLedgerStaff(admin, userId);
  if (error) throw error;
  const birthday = staffBirthday(data);
  if (!birthday || !data || !isActiveStaff(data, asOf)) return [];
  const year = Number(asOf.slice(0, 4));
  const years = asOf.slice(5, 7) === "12" ? [year, year + 1] : [year];
  const plans: BirthdayPlan[] = [];
  for (const birthdayYear of years) {
    const startOn = birthdayRuleDate(birthdayYear, birthday.month, birthday.day, holidays);
    if (startOn < asOf || !isActiveStaff(data, startOn)) continue;
    const eventOn = birthdayOn(birthdayYear, birthday.month, birthday.day);
    if (!await birthdayExists(admin, userId, eventOn)) plans.push({ userId, startOn, eventOn });
  }
  return plans;
}

async function birthdayHolidays(admin: SupabaseClient, asOf: string) {
  const year = Number(asOf.slice(0, 4));
  const { data, error } = await loadLedgerHolidays(admin, year - 1, year + 1);
  if (error) throw error;
  return new Set(data.map((row) => row.holiday_on));
}

type BirthdayResult = "created" | "skipped" | "overlap" | "failed";

async function insertBirthday(admin: SupabaseClient, plan: BirthdayPlan, asOf: string): Promise<Exclude<BirthdayResult, "failed">> {
  if (!autoBirthdayAllowed(plan.userId) || plan.startOn < asOf) return "skipped";
  if (await birthdayExists(admin, plan.userId, plan.eventOn)) return "skipped";
  const id = await birthdayRequestId(admin, plan.userId, plan.eventOn);
  const overlap = await findLeaveOverlap(admin, plan.userId, plan.startOn, plan.startOn);
  if (overlap.error) throw overlap.error;
  if (overlap.data.length) return "overlap";
  const { error } = await admin.from("leave_requests").insert({
    id,
    user_id: plan.userId, leave_type: "birthday_half", status: "confirmed",
    start_on: plan.startOn, end_on: plan.startOn, event_on: plan.eventOn,
    days: 0.5, annual_days: 0, reason: AUTO_BIRTHDAY_REASON
  });
  if (!error) {
    await notifyAllStaff(admin, { source: "req", id, userId: plan.userId, type: "birthday_half", startOn: plan.startOn, endOn: plan.startOn, days: 0.5, action: "등록" });
    return "created";
  }
  if (error.code === "23505" && await birthdayExists(admin, plan.userId, plan.eventOn)) return "skipped";
  throw error;
}

export async function ensureAutoBirthday(admin: SupabaseClient, userId: string, asOf: string) {
  if (!autoBirthdayAllowed(userId)) return [];
  const plans = await planBirthdays(admin, userId, asOf, await birthdayHolidays(admin, asOf));
  const results = [];
  for (const plan of plans) {
    results.push({ ...plan, result: await insertBirthday(admin, plan, asOf) });
  }
  return results;
}

export async function previewAutoBirthdays(admin: SupabaseClient, asOf: string) {
  const userIds: string[] = [];
  if (allStaffEnabled()) {
    for (let offset = 0; ; offset += 500) {
      const { data, error } = await admin.from("leave_staff").select("user_id, hire_date, leave_date")
        .order("user_id").range(offset, offset + 499);
      if (error) throw error;
      userIds.push(...data.filter((row) => isActiveStaff(row, asOf)).map((row) => String(row.user_id)));
      if (data.length < 500) break;
    }
  } else {
    userIds.push(...[...LEAVE_TEST_USER_IDS].filter(autoBirthdayAllowed));
  }
  if (!userIds.length) return [];
  const holidays = await birthdayHolidays(admin, asOf);
  const plans: BirthdayPlan[] = [];
  for (let i = 0; i < userIds.length; i += 20) {
    const batch = await Promise.all(userIds.slice(i, i + 20).map((id) => planBirthdays(admin, id, asOf, holidays)));
    plans.push(...batch.flat());
  }
  return plans;
}

export async function executeAutoBirthdays(admin: SupabaseClient, plans: BirthdayPlan[], asOf: string) {
  const results: { userId: string; startOn: string; eventOn: string; result: BirthdayResult }[] = [];
  const byUser = new Map<string, BirthdayPlan[]>();
  for (const plan of plans) {
    const userPlans = byUser.get(plan.userId) ?? [];
    userPlans.push(plan);
    byUser.set(plan.userId, userPlans);
  }
  const groups = [...byUser.values()];
  for (let i = 0; i < groups.length; i += 20) {
    const batch = await Promise.all(groups.slice(i, i + 20).map(async (userPlans) => {
      const rows = [];
      for (const plan of userPlans) {
        rows.push({ ...plan, result: await insertBirthday(admin, plan, asOf).catch(() => "failed" as const) });
      }
      return rows;
    }));
    results.push(...batch.flat());
  }
  return { created: results.filter((row) => row.result === "created").length,
    skipped: results.filter((row) => row.result === "skipped" || row.result === "overlap").length,
    overlap: results.filter((row) => row.result === "overlap").length,
    failed: results.filter((row) => row.result === "failed").length, results };
}
