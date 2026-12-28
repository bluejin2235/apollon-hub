import { annualUses, annualPhase, annualRecord, firstDayAmount, lockedEnd, ongoingEdit, usedNotice } from "./in-progress-edit";
import { changeDays, readChangeTarget } from "./change-request";
import { annualChangeDays, isAnnualKind } from "./ongoing-change";
import { findLeaveOverlap } from "./request-overlap";
import { loadLedgerHolidays } from "./ledger-db";
import { NextResponse } from "next/server";
import type { SupabaseClient, User } from "@supabase/supabase-js";
import { leaveMailLive } from "@/lib/leave/mail";
import { createNotionEvent, mailConfirmed } from "@/lib/leave/request-confirmation";
import { isMenstrualDateAllowed, isMenstrualPortion, MENSTRUAL_DATE_RANGE, MENSTRUAL_LIMIT } from "@/lib/leave/menstrual";
import { activeLeaveStatus, canRequestChange, changeRequestUnavailable, validLeaveDate } from "@/lib/leave/edit";
import { changeWeekend } from "@/lib/leave/weekend-edit";
import { getCalendarSink } from "@/lib/leave/notion-sink";
import { notifyAllStaff } from "@/lib/leave/all-mail";
import { isMissingLeaveColumn, kstToday, loadLedger, sickAnnualDays } from "@/lib/leave/ledger-db";
import { addedDebt, ledgerDebt } from "@/lib/leave/negative-guard";
import { recalcCarryAfter } from "@/lib/leave/carry";
import { accruedMonthly, addDays } from "@/lib/leave/calc";
import { congratsPlan } from "@/lib/leave/congrats";
import { healthCheckLimitMessage, healthCheckUsedInYear } from "@/lib/leave/health-check";
import { HEALTH_CHECK_DB_PENDING, isHealthCheck, LEAVE_TYPES, LEAVE_TYPE_LABEL, requestDays, validLeaveRange, type LeaveType } from "@/lib/leave/rules";

export function birthUsage(admin: SupabaseClient, userId: string, eventOn: string, exceptId?: string) {
  const query = admin.from("leave_requests").select("days").eq("user_id", userId)
    .eq("leave_type", "congrats").eq("status", "confirmed").eq("congrats_kind", "birth_spouse").eq("event_on", eventOn);
  return exceptId ? query.neq("id", exceptId) : query;
}

export function birthTotal(rows: { days: number | null }[]) {
  return { count: rows.length, days: rows.reduce((sum, row) => sum + Number(row.days ?? 0), 0) };
}

export async function menstrualUsed(admin: SupabaseClient, userId: string, date: string, exceptId?: string) {
  const first = date.slice(0, 7) + "-01";
  const last = new Date(first + "T00:00:00Z");
  last.setUTCMonth(last.getUTCMonth() + 1, 0);
  const end = last.toISOString().slice(0, 10);
  const query = admin.from("leave_requests").select("id").eq("user_id", userId).eq("leave_type", "menstrual")
      .in("status", ["confirmed", "requested"]).gte("start_on", first).lte("start_on", end).limit(1);
  if (exceptId) query.neq("id", exceptId);
  const [requests, imported] = await Promise.all([
    query,
    admin.from("leave_legacy_daily").select("id").eq("user_id", userId).eq("kind", "menstrual")
      .gte("end_on", first).lte("start_on", end).limit(1)
  ]);
  if (requests.error || imported.error) return null;
  return requests.data.length > 0 || imported.data.length > 0;
}

export async function menstrualEligible(admin: SupabaseClient, userId: string) {
  const { data, error } = await admin.from("leave_staff").select("gender").eq("user_id", userId).maybeSingle();
  return !error && data?.gender === "F";
}

export function menstrualForbidden() {
  return NextResponse.json({ error: "보건 휴가 신청 대상이 아닙니다." }, { status: 403 });
}

/**
 * 입사 1년 미만: 「그때까지 쓴 합 ≤ 그때까지 생긴 월차」를 날짜순으로 검사한다 (이미 잡힌 미래 예약까지). 넘는 첫 날을 돌려준다.
 * 여러 날 신청과 기존 예약을 근무일별로 합쳐 발생 전 사용을 막는다.
 * upTo: 동시 신청을 가릴 때 쓴다 — 이 신청보다 먼저 저장된 건(created_at, id 순)만 합한다.
 */
export async function accrualViolation(admin: SupabaseClient, userId: string, hire: string, extra: { kind: string; date: string; endOn: string; days: number } | null, upTo?: { createdAt: string; id: string }, exceptId?: string, calendar?: ReadonlySet<string>): Promise<{ date: string; accrued: number; used: number } | null> {
  const { data, error } = await admin.from("leave_requests").select("id, leave_type, start_on, end_on, days, created_at").eq("user_id", userId).eq("status", "confirmed").in("leave_type", ["annual", "half_am", "half_pm"]);
  if (error) throw error;
  if (!calendar) {
    const result = await loadLedgerHolidays(admin);
    if (result.error) throw result.error;
    calendar = new Set(result.data.map(row => String(row.holiday_on)));
  }
  const today = kstToday();
  let rows = (data ?? []).filter((row) => row.id !== exceptId);
  if (upTo) rows = rows.filter((x) => String(x.created_at) < upTo.createdAt || (String(x.created_at) === upTo.createdAt && String(x.id) <= upTo.id));
  const list = [...rows.map((x) => ({ kind: String(x.leave_type), date: String(x.start_on), endOn: String(x.end_on ?? x.start_on), days: Number(x.days ?? 0) })), ...(extra ? [extra] : [])];
  const daily = new Map<string, number>();
  for (const u of list) {
    for (const day of annualUses(u.date, u.endOn, u.days, firstDayAmount(u.kind, u.days), calendar, today)) {
      daily.set(day.date, (daily.get(day.date) ?? 0) + day.days);
    }
  }
  let used = 0;
  for (const date of [...daily.keys()].sort()) {
    used += daily.get(date)!;
    const accrued = accruedMonthly(hire, date);
    if (accrued !== null && used > accrued + 1e-9) return { date, accrued, used };
  }
  return null;
}
export async function editLeave(admin: SupabaseClient, user: Pick<User, "id" | "email">, ceo: boolean, id: string, body: Record<string, unknown>, action?: string | { preview: true; unlocked?: boolean }) {
  const preview = typeof action === "object";
  const changeRequestId = typeof action === "string" ? action : undefined;
  // 수정 요청은 대표이사 승인으로 반영되므로 이미 쓴 날 · 종류 잠금 없이 계산한다 (12-24 시안). 마이너스는 공제 동의 + 대표 승인으로만.
  const unlocked = !!changeRequestId || (typeof action === "object" && action.unlocked === true);
  if (body.leaveType === "weekend") return changeWeekend(admin, user.id, ceo, id, body, false);
  const { data: cur, error: readError } = await admin.from("leave_requests").select("*").eq("id", id).maybeSingle();
  if (readError) return NextResponse.json({ error: "휴가를 확인하지 못했습니다." }, { status: 500 });
  if (!cur || !activeLeaveStatus(cur.status)) return NextResponse.json({ error: "수정할 휴가를 찾지 못했습니다." }, { status: 404 });
  if (cur.leave_type === "birthday_half") return NextResponse.json({ error: "생일 반차 날짜는 내 연차에서 수정 요청을 보내고 대표가 승인하면 바뀝니다." }, { status: 403 });
  const today = kstToday();
  const original = annualRecord(cur);
  const phase = annualPhase(original, today);
  if (preview && (cur.user_id !== user.id || cur.status !== "confirmed" || phase !== "ongoing")) {
    return NextResponse.json({ error: "연차 상태가 바뀌었습니다. 다시 확인해 주세요." }, { status: 409 });
  }
  if (!preview && !changeRequestId && (phase === "ongoing" || phase === "ended")) {
    return NextResponse.json({ error: "시작한 연차는 수정 요청을 통해 변경해 주세요." }, { status: 403 });
  }
  let lockedThrough = phase === "ongoing" && !unlocked ? today : null;
  let consentAt: string | null = null;
  let consentDays = 0;
  if (!ceo && (cur.user_id !== user.id || (!preview && cur.start_on < today))) return NextResponse.json({ error: "본인의 오늘 이후 휴가만 직접 수정할 수 있습니다." }, { status: 403 });
  if (!preview && (cur.start_on < today || changeRequestId)) {
    if (!canRequestChange(cur.status, false)) return NextResponse.json({ error: "확정된 휴가의 요청만 처리할 수 있습니다." }, { status: 409 });
    const query = admin.from("leave_change_requests").select("*").eq("request_id", id).eq("status", "open");
    if (changeRequestId) query.eq("id", changeRequestId);
    const pending = await query.maybeSingle();
    if (pending.error && !changeRequestUnavailable(pending.error)) return NextResponse.json({ error: "수정 요청을 확인하지 못했습니다." }, { status: 500 });
    if (!pending.data) return NextResponse.json({ error: "지난 휴가는 메시지함의 수정 요청을 통해 처리해 주세요." }, { status: 403 });
    lockedThrough = unlocked ? null : lockedEnd(original, today, pending.data.created_at);
    const target = readChangeTarget(pending.data);
    if (changeRequestId && pending.data.user_id === cur.user_id &&
        target.newStartOn === body.startOn && target.newEndOn === body.endOn) {
      consentAt = pending.data.created_at;
      consentDays = Number(pending.data.negative_consent_days ?? 0);
    }
  }
  const targetId = String(cur.user_id);
  const type = body.leaveType ?? cur.leave_type;
  const annualKinds = ["annual", "half_am", "half_pm"];
  const deducts = annualKinds.includes(cur.leave_type);
  // 건강검진 반차는 오전 ↔ 오후만 바꿀 수 있다 (연차 · 반차로는 바꿀 수 없다)
  if (type !== cur.leave_type && !(deducts && typeof type === "string" && annualKinds.includes(type)) &&
      !(isHealthCheck(cur.leave_type) && isHealthCheck(type))) {
    return NextResponse.json({ error: "이 휴가의 종류는 바꿀 수 없습니다." }, { status: 400 });
  }
  if (type !== "menstrual" && !LEAVE_TYPES.includes(type as LeaveType)) return NextResponse.json({ error: "휴가 종류가 올바르지 않습니다." }, { status: 400 });
  const kind = type as LeaveType | "menstrual";
  let startOn = String(body.startOn ?? cur.start_on);
  let endOn = String(body.endOn ?? startOn);
  if (!lockedThrough && !validLeaveRange(startOn, endOn)) return NextResponse.json({ error: "실제 날짜를 입력해 주세요. 신청 기간은 400일 이하여야 합니다." }, { status: 400 });

  const changes: Record<string, unknown> = {};
  let days: number | null;
  let annualDays: number | null = null;
  let holidays: Set<string> | undefined;
  if (kind === "menstrual") {
    if (!(await menstrualEligible(admin, targetId))) return menstrualForbidden();
    if (!isMenstrualDateAllowed(startOn, today)) return NextResponse.json({ error: MENSTRUAL_DATE_RANGE }, { status: 400 });
    const portion = body.portion ?? cur.menstrual_portion ?? (Number(cur.days) === 1 ? "full" : "am");
    if (!isMenstrualPortion(portion) || startOn !== endOn) return NextResponse.json({ error: "날짜와 종일·오전·오후를 확인해 주세요." }, { status: 400 });
    const used = await menstrualUsed(admin, targetId, startOn, id);
    if (used === null) return NextResponse.json({ error: "보건 휴가 사용 내역을 확인하지 못했습니다." }, { status: 500 });
    if (used) return NextResponse.json({ error: MENSTRUAL_LIMIT, code: "menstrual_limit" }, { status: 409 });
    if (cur.menstrual_portion !== undefined || body.portion !== undefined) changes.menstrual_portion = portion;
    days = portion === "full" ? 1 : 0.5;
  } else {
    const { data: hol, error } = await loadLedgerHolidays(admin);
    if (error) return NextResponse.json({ error: "휴일을 확인하지 못했습니다." }, { status: 500 });
    holidays = new Set((hol ?? []).map((h) => String(h.holiday_on)));
    if (kind === "congrats") {
      const birth = cur.congrats_kind === "birth_spouse";
      if (birth && body.eventOn !== undefined && body.eventOn !== cur.event_on) {
        return NextResponse.json({ error: "배우자 출산일은 직접 변경할 수 없습니다." }, { status: 400 });
      }
      const eventOn = String(birth ? cur.event_on ?? "" : body.eventOn ?? startOn);
      if (!validLeaveDate(eventOn)) return NextResponse.json({ error: "경조사일을 입력해 주세요." }, { status: 400 });
      const used = birth
        ? await birthUsage(admin, targetId, eventOn, id)
        : await admin.from("leave_requests").select("days").eq("user_id", targetId).eq("congrats_kind", cur.congrats_kind)
          .eq("event_on", eventOn).in("status", ["confirmed", "requested"]).neq("id", id).limit(1);
      if (used.error) return NextResponse.json({ error: "경조 휴가 내역을 확인하지 못했습니다." }, { status: 500 });
      if (!birth && used.data.length) return NextResponse.json({ error: "같은 경조사로 이미 신청했습니다." }, { status: 409 });
      const requestedEndOn = changeRequestId && typeof body.requestedEndOn === "string" ? body.requestedEndOn : null;
      const wantDays = birth && requestedEndOn ? requestDays("annual", startOn, requestedEndOn, holidays) ?? 0 : Number(body.wantDays ?? cur.days);
      const plan = congratsPlan({ kind: cur.congrats_kind, eventOn, startOn, holidays,
        ...(birth ? { birth: birthTotal(used.data), wantDays } : {}) });
      if (!plan.ok) return NextResponse.json({ error: plan.error }, { status: 400 });
      if (requestedEndOn && requestedEndOn !== plan.endOn) {
        return NextResponse.json({ error: "경조 휴가 규정에 따른 종료일은 " + plan.endOn + "입니다." }, { status: 400 });
      }
      ({ startOn, endOn, days } = plan);
      if (!birth) changes.event_on = eventOn;
    } else {
      if (ceo && (!changeRequestId || body.endOn === undefined) && kind.startsWith("sick") && body.leaveReason === undefined && startOn === endOn) {
        const duration = (Date.parse(cur.end_on) - Date.parse(cur.start_on)) / 86400000;
        if (duration > 0) endOn = addDays(startOn, duration);
      }
      if (lockedThrough) {
        const plan = ongoingEdit(original, lockedThrough, { kind, startOn, endOn }, holidays);
        if (plan.days == null) return NextResponse.json({ error: plan.error }, { status: 400 });
        days = plan.days;
      } else if (deducts && unlocked && isAnnualKind(kind)) {
        days = annualChangeDays(kind, startOn, endOn, holidays, original);
      } else if (deducts && changeRequestId) {
        days = changeDays(original, { kind, startOn, endOn }, holidays, today);
      } else days = requestDays(kind, startOn, endOn, holidays);
      if (kind === "sick_work" || kind === "sick_other") {
        const reason = String(body.leaveReason ?? cur.reason ?? "").trim().slice(0, 500);
        if (!reason) return NextResponse.json({ error: "병가 사유를 적어 주세요." }, { status: 400 });
        changes.reason = reason;
        if (startOn !== cur.start_on || endOn !== cur.end_on) {
          Object.assign(changes, { sick_approved_at: null, cert_path: null, cert_uploaded_at: null });
        }
        const splitChanged = cur.annual_days != null && Number(cur.days) !== days;
        if (splitChanged) Object.assign(changes, { annual_days: null, sick_days: null, sick_pay_ratio: null, sick_approved_at: null });
        annualDays = !splitChanged && cur.annual_days != null ? Number(cur.annual_days) : kind === "sick_other" ? days : 0;
      }
    }
  }
  if (days === null) return NextResponse.json({ error: "쉴 수 있는 평일이 없거나 날짜가 맞지 않습니다." }, { status: 400 });
  if (isHealthCheck(kind)) {
    // 1년에 한 번: 자기 자신은 세지 않는다 (날짜 · 오전↔오후 수정은 통과, 이미 쓴 다른 해로 옮기는 것은 거절)
    const used = await healthCheckUsedInYear(admin, targetId, startOn, id);
    if (used === null) return NextResponse.json({ error: "건강검진 반차 사용 내역을 확인하지 못했습니다." }, { status: 500 });
    if (used) return NextResponse.json({ error: healthCheckLimitMessage(used.startOn), code: "health_check_limit", usedOn: used.startOn }, { status: 409 });
  }
  if (!ceo && !preview && startOn < today) return NextResponse.json({ error: "변경할 시작일은 오늘 이후여야 합니다." }, { status: 403 });
  if (deducts) annualDays = days;
  const { data: dup, error: duplicateError } = await findLeaveOverlap(admin, targetId, startOn, endOn, id, holidays);
  if (duplicateError) return NextResponse.json({ error: "겹치는 휴가를 확인하지 못했습니다." }, { status: 500 });
  if (dup.length) return NextResponse.json({ error: "같은 날짜에 이미 신청한 휴가가 있습니다." }, { status: 409 });

  let warnNegative = false;
  let negativeDays = 0;
  let balances: { year: string; remaining: number }[] | undefined;
  let reassess: (() => Promise<number | null>) | null = null;
  if (annualDays !== null && annualDays > 0) {
    try {
      let hire: string | undefined;
      if (deducts) {
        const { data: staff, error } = await admin.from("leave_staff").select("hire_date").eq("user_id", targetId).maybeSingle();
        if (error) throw error;
        hire = staff?.hire_date;
        const bad = staff?.hire_date && await accrualViolation(admin, targetId, staff.hire_date, { kind, date: startOn, endOn, days }, undefined, id, holidays);
        if (bad) return NextResponse.json({ error: `입사 1년 미만은 발생한 연차만 쓸 수 있습니다 (${bad.date} 기준 ${bad.accrued}일, 사용 ${bad.used}일).`, code: "not_accrued" }, { status: 400 });
      }
      const firstYear = (date: string) => !!hire && accruedMonthly(hire, date) !== null;
      const approvalDays = annualDays;
      const assess = () => loadLedger(admin, targetId, today, { approval: {
        excludeId: id, date: startOn, endOn, days: approvalDays, firstYear: firstYear(startOn), singleUse: !deducts, firstDay: firstDayAmount(kind, days ?? 0),
        ...(cur.status === "confirmed" ? { original: {
          date: cur.start_on, endOn: cur.end_on,
          days: deducts ? Number(cur.days) : sickAnnualDays(cur.leave_type, cur.days, cur.annual_days),
          firstYear: firstYear(cur.start_on), singleUse: !deducts, firstDay: firstDayAmount(original.kind, original.days)
        } } : {})
      } });
      reassess = () => assess().then((ledger) => ledger?.approval?.negativeDays ?? null).catch(() => null);
      const ledger = await loadLedger(admin, targetId, today, { approval: {
        excludeId: id, date: startOn, endOn, days: annualDays, firstYear: firstYear(startOn), singleUse: !deducts, firstDay: firstDayAmount(kind, days),
        ...(cur.status === "confirmed" ? { original: {
          date: cur.start_on, endOn: cur.end_on,
          days: deducts ? Number(cur.days) : sickAnnualDays(cur.leave_type, cur.days, cur.annual_days),
          firstYear: firstYear(cur.start_on), singleUse: !deducts, firstDay: firstDayAmount(original.kind, original.days)
        } } : {})
      } });
      if (!ledger?.approval) throw new Error("연차 잔여 확인 불가");
      balances = ledger.approval.balances;
      negativeDays = ledger.approval.negativeDays;
      warnNegative = negativeDays > 0;
      if ((lockedThrough || unlocked) && warnNegative && firstYear(startOn)) return NextResponse.json({ error: "입사 1년 미만은 마이너스 연차를 신청할 수 없습니다." }, { status: 400 });
    } catch {
      return NextResponse.json({ error: "연차 잔여를 확인하지 못했습니다." }, { status: 500 });
    }
  }
  if (preview) return NextResponse.json({ days, negativeDays, balances });
  if (warnNegative && changeRequestId) {
    if (!consentAt || !(consentDays >= negativeDays)) return NextResponse.json({
      error: "변경할 날짜와 초과 일수에 대한 공제 동의가 필요합니다. 반려 후 다시 요청해 주세요."
    }, { status: 409 });
    changes.negative_consent_at = consentAt;
    changes.decided_by = user.id;
    changes.decided_at = new Date().toISOString();
  } else if (cur.status === "confirmed" && warnNegative) return NextResponse.json({
    error: "잔여 연차가 부족해 수정할 수 없습니다. 기존 휴가를 취소한 뒤 새로 신청해 주세요. 마이너스 연차는 대표 승인이 필요합니다."
  }, { status: 409 });
  else if (warnNegative && (ceo && (changeRequestId || targetId !== user.id))) return NextResponse.json({
    error: "공제 동의가 필요합니다. 직원이 기존 휴가를 취소한 뒤 새로 신청해 주세요.", code: "negative_consent_required", negativeDays
  }, { status: 409 });
  else if (warnNegative && body.negativeConsent !== true) return NextResponse.json({
    error: "초과 사용 일수의 급여 공제에 동의해 주세요.", code: "negative_consent_required", negativeDays
  }, { status: 400 });
  else if (warnNegative) changes.negative_consent_at = new Date().toISOString();

  const earliestOn = cur.start_on < startOn ? cur.start_on : startOn;
  const backfill = annualDays !== null && cur.status === "confirmed" && !warnNegative && earliestOn < `${today.slice(0, 4)}-01-01`;
  const debtBefore = backfill ? await ledgerDebt(admin, targetId, today) : 0;
  const { data: updated, error } = await admin.from("leave_requests")
    .update({ ...changes, leave_type: kind, start_on: startOn, end_on: endOn, days })
    .eq("id", id).eq("status", cur.status).eq("leave_type", cur.leave_type).eq("start_on", cur.start_on).eq("end_on", cur.end_on).eq("days", cur.days)
    .select("id").maybeSingle();
  if (isMissingLeaveColumn(error, "menstrual_portion")) return NextResponse.json({ error: "보건 휴가 시간대 저장에 필요한 데이터베이스 변경이 아직 적용되지 않았습니다." }, { status: 409 });
  if (error?.code === "P4091" || error?.code === "P4092") return NextResponse.json({ error: error.message }, { status: 409 });
  if (error?.code === "23514" && isHealthCheck(kind)) return NextResponse.json({ error: HEALTH_CHECK_DB_PENDING }, { status: 409 });
  if (error?.code === "23505") return NextResponse.json({
    error: error.message.includes("leave_requests_menstrual_month_uq") ? MENSTRUAL_LIMIT : "같은 날짜에 이미 신청한 휴가가 있습니다."
  }, { status: 409 });
  if (error) return NextResponse.json({ error: "저장하지 못했습니다." }, { status: 500 });
  if (!updated) return NextResponse.json({ error: "휴가가 이미 변경되었습니다. 다시 불러와 주세요." }, { status: 409 });
  // 확정된 휴가를 늘리는 수정과 다른 신청이 동시에 저장되면 둘 다 「잔여 충분」으로 통과할 수 있다.
  // 저장한 뒤 다시 판정해 승인 없이 마이너스가 생겼으면 원래 내용으로 되돌린다 (빈틈 점검 12-23).
  if (reassess && cur.status === "confirmed" && !warnNegative) {
    const negativeAfter = await reassess();
    if (negativeAfter === null || negativeAfter > 0) {
      await admin.from("leave_requests")
        .update({ leave_type: cur.leave_type, start_on: cur.start_on, end_on: cur.end_on, days: cur.days, ...Object.fromEntries(Object.keys(changes).map((key) => [key, (cur as Record<string, unknown>)[key] ?? null])) })
        .eq("id", id).eq("status", cur.status).eq("start_on", startOn).eq("end_on", endOn).eq("days", days);
      return NextResponse.json(negativeAfter === null
        ? { error: "연차 잔여를 다시 확인하지 못해 수정을 되돌렸습니다. 잠시 뒤 다시 시도해 주세요." }
        : { error: "같은 때에 다른 신청이 먼저 들어와 연차가 모자라게 되어 수정을 되돌렸습니다. 마이너스 연차는 대표 승인이 필요합니다.", code: "balance_changed", negativeDays: negativeAfter },
      { status: negativeAfter === null ? 500 : 409 });
    }
  }

  const earliest = cur.start_on < startOn ? cur.start_on : startOn;
  if (annualDays !== null && earliest < `${today.slice(0, 4)}-01-01`) await recalcCarryAfter(admin, targetId, earliest, today);
  if (backfill) {
    // 지난해 휴가를 늘리면 이월이 줄어 올해가 마이너스가 될 수 있다 — 승인 없이 생겼으면 되돌린다 (빈틈 점검 12-23)
    const added = addedDebt(debtBefore, await ledgerDebt(admin, targetId, today));
    if (added === null || added > 0) {
      await admin.from("leave_requests")
        .update({ leave_type: cur.leave_type, start_on: cur.start_on, end_on: cur.end_on, days: cur.days, ...Object.fromEntries(Object.keys(changes).map((key) => [key, (cur as Record<string, unknown>)[key] ?? null])) })
        .eq("id", id).eq("start_on", startOn).eq("end_on", endOn).eq("days", days);
      await recalcCarryAfter(admin, targetId, earliest, today).catch(() => undefined);
      return NextResponse.json(added === null
        ? { error: "연차 잔여를 다시 확인하지 못해 수정을 되돌렸습니다. 잠시 뒤 다시 시도해 주세요." }
        : { code: "negative_after_carry", negativeDays: added, error: `이 수정으로 이월이 줄어 올해 연차가 ${added.toFixed(2)}일 마이너스가 됩니다. 마이너스는 대표 승인이 필요해 되돌렸습니다.` },
      { status: added === null ? 500 : 409 });
    }
  }
  let notion: "created" | "skipped" | "failed" = "skipped";
  if (kind !== "menstrual" && cur.status === "confirmed") {
    if (!kind.startsWith("sick")) {
      if (cur.notion_page_id) await getCalendarSink().cancel(cur.notion_page_id).catch(() => undefined);
      notion = await createNotionEvent(admin, targetId, user.email, kind, startOn, endOn, id);
    } else if (cur.notion_page_id) {
      const names = await admin.from("profiles").select("name").eq("id", targetId).maybeSingle();
      await getCalendarSink().update(cur.notion_page_id, { title: `${names.data?.name ?? ""} ${LEAVE_TYPE_LABEL[kind]}`, start: startOn, end: endOn, leaveType: kind }).catch(() => undefined);
    }
    if (!changeRequestId) await mailConfirmed(admin, targetId, id, kind, startOn, endOn, days, true, notion, warnNegative);
  }
  if (cur.status === "confirmed") await notifyAllStaff(admin, { source: "req", id, userId: targetId, type: kind, startOn, endOn, days, action: "수정",
    // 직접 수정은 위의 조건부 저장이 한 번만 성공하므로 처리 시각으로 구분한다(같은 날짜로 되돌리는 재수정도 알림)
    stamp: changeRequestId ?? new Date().toISOString() });
  return NextResponse.json({ ok: true, id, days, startOn, endOn, warnNegative, notion, mail: leaveMailLive() ? "sent" : "off" });
}

export async function cancelLeave(admin: SupabaseClient, user: Pick<User, "id">, ceo: boolean, id: string, changeRequestId?: string) {
  const today = kstToday();
  const { data: cur, error } = await admin.from("leave_requests").select("status, start_on, end_on, days, user_id, notion_page_id, leave_type").eq("id", id).maybeSingle();
  if (error) return NextResponse.json({ error: "휴가를 확인하지 못했습니다." }, { status: 500 });
  if (!cur && ceo && !changeRequestId) return changeWeekend(admin, user.id, ceo, id, {}, true);
  if (!cur || !activeLeaveStatus(cur.status)) return NextResponse.json({ error: "취소할 휴가를 찾지 못했습니다." }, { status: 404 });
  if (cur.leave_type === "birthday_half") return NextResponse.json({ error: "생일 반차는 직접 취소할 수 없습니다." }, { status: 403 });
  const phase = annualPhase(annualRecord(cur), today);
  // 진행 중 연차도 수정 요청(취소)을 대표이사가 승인하면 취소할 수 있다 (12-24 시안)
  if ((phase === "ongoing" || phase === "ended") && !changeRequestId) return NextResponse.json({
    error: phase === "ongoing" ? usedNotice(cur.start_on, today) : "지난 연차는 수정 요청으로만 취소할 수 있습니다."
  }, { status: 403 });
  if (!ceo && (cur.user_id !== user.id || cur.start_on < today)) return NextResponse.json({ error: "본인의 오늘 이후 휴가만 직접 취소할 수 있습니다." }, { status: 403 });
  if (cur.start_on < today || changeRequestId) {
    if (!canRequestChange(cur.status, false)) return NextResponse.json({ error: "확정된 휴가의 요청만 처리할 수 있습니다." }, { status: 409 });
    const query = admin.from("leave_change_requests").select("id").eq("request_id", id).eq("status", "open");
    if (changeRequestId) query.eq("id", changeRequestId);
    const pending = await query.maybeSingle();
    if (pending.error && !changeRequestUnavailable(pending.error)) return NextResponse.json({ error: "수정 요청을 확인하지 못했습니다." }, { status: 500 });
    if (!pending.data) return NextResponse.json({ error: "지난 휴가는 메시지함의 수정 요청을 통해 처리해 주세요." }, { status: 403 });
  }
  const cancelled = await admin.from("leave_requests").update({ status: "cancelled" }).eq("id", id)
    .eq("status", cur.status).eq("start_on", cur.start_on).select("id").maybeSingle();
  if (cancelled.error) return NextResponse.json({ error: "취소하지 못했습니다." }, { status: 500 });
  if (!cancelled.data) return NextResponse.json({ error: "휴가가 이미 변경되었습니다. 다시 불러와 주세요." }, { status: 409 });
  if (cur.start_on < `${today.slice(0, 4)}-01-01`) await recalcCarryAfter(admin, cur.user_id, cur.start_on, today);
  if (cur.notion_page_id) await getCalendarSink().cancel(cur.notion_page_id).catch(() => undefined);
  if (cur.status === "confirmed") await notifyAllStaff(admin, { source: "req", id, userId: cur.user_id, type: cur.leave_type, startOn: cur.start_on, endOn: cur.end_on, days: cur.days, action: "취소" });
  return NextResponse.json({ ok: true });
}
