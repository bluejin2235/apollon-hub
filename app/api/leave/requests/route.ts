import { readLeaveBody } from "@/lib/leave/json-body";
import { isActiveStaff } from "@/lib/leave/staff-status";
import { isLeaveStaffId } from "@/lib/leave/rules";
import { effectiveBirthdayDates } from "@/lib/leave/birthday";
import { after, NextRequest, NextResponse } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { leaveMailLive, notifyNegativeRequest, sendOwnLeaveStatusMail } from "@/lib/leave/mail";
import { createNotionEvent, mailConfirmed } from "@/lib/leave/request-confirmation";
import { notifyAllStaff } from "@/lib/leave/all-mail";
import { isMenstrualDateAllowed, isMenstrualPortion, MENSTRUAL_DATE_RANGE, MENSTRUAL_LIMIT } from "@/lib/leave/menstrual";
import { LEAVE_PAGE_SIZE, leaveYearPage } from "@/lib/leave/annual";
import { activeLeaveStatus, changeRequestUnavailable, loadOwnChangeResults, validLeaveDate } from "@/lib/leave/edit";
import { findLeaveOverlap } from "@/lib/leave/request-overlap";
import { canReadSickLedger, isLeaveCeo, requireLeaveUser, requireOwnLeaveHistoryUser } from "@/lib/leave/access";
import { isMissingLeaveColumn, kstToday, loadLedger, loadLedgerHolidays, type AnnualRequestApproval } from "@/lib/leave/ledger-db";
import { accruedMonthly } from "@/lib/leave/calc";
import { healthCheckLimitMessage, healthCheckUsedInYear, healthCheckUsedYears, healthCheckUses } from "@/lib/leave/health-check";
import { CERT_BUCKET } from "@/lib/leave/cert";
import { recalcCarryAfter } from "@/lib/leave/carry";
import { addedDebt, ledgerDebt } from "@/lib/leave/negative-guard";
import { BIRTH_MAX_SPLITS, congratsPlan, congratsReason, congratsRow } from "@/lib/leave/congrats";
import { HEALTH_CHECK_DB_PENDING, isHealthCheck, LEAVE_TYPES, requestDays, validLeaveRange, type LeaveType } from "@/lib/leave/rules";
import { accrualViolation, birthTotal, birthUsage, cancelLeave, editLeave, menstrualEligible, menstrualForbidden, menstrualUsed } from "@/lib/leave/request-edit";

export const runtime = "nodejs";

async function confirmMenstrual(admin: SupabaseClient, userId: string, body: Record<string, unknown>) {
  const date = String(body.startOn ?? "");
  const portion = body.portion;
  if (body.forUserId && body.forUserId !== userId) return NextResponse.json({ error: "보건 휴가는 본인만 신청할 수 있습니다." }, { status: 403 });
  if (!(await menstrualEligible(admin, userId))) return menstrualForbidden();
  if (!validLeaveDate(date) || !isMenstrualDateAllowed(date, kstToday())) return NextResponse.json({ error: MENSTRUAL_DATE_RANGE }, { status: 400 });
  if ((body.endOn !== undefined && body.endOn !== date) || !isMenstrualPortion(portion)) {
    return NextResponse.json({ error: "날짜와 종일·오전·오후 중 하나를 선택해 주세요." }, { status: 400 });
  }
  const used = await menstrualUsed(admin, userId, date);
  if (used === null) return NextResponse.json({ error: "보건 휴가 사용 내역을 확인하지 못했습니다." }, { status: 500 });
  if (used) return NextResponse.json({ error: MENSTRUAL_LIMIT, code: "menstrual_limit" }, { status: 409 });
  const overlap = await admin.from("leave_requests").select("leave_type").eq("user_id", userId)
    .in("status", ["confirmed", "requested"]).lte("start_on", date).gte("end_on", date).limit(1);
  if (overlap.error) return NextResponse.json({ error: "겹치는 일정을 확인하지 못했습니다." }, { status: 500 });
  if (overlap.data[0]?.leave_type === "menstrual") return NextResponse.json({ error: MENSTRUAL_LIMIT, code: "menstrual_limit" }, { status: 409 });
  if (overlap.data.length) return NextResponse.json({ error: "같은 날짜에 이미 신청한 일정이 있습니다." }, { status: 409 });
  const days = portion === "full" ? 1 : 0.5;
  const { data, error } = await admin.from("leave_requests").insert({
    user_id: userId, leave_type: "menstrual", start_on: date, end_on: date, days,
    menstrual_portion: portion, status: "confirmed"
  }).select("id").single();
  if (error?.code === "23505") {
    const monthly = error.message.includes("leave_requests_menstrual_month_uq") || await menstrualUsed(admin, userId, date);
    return NextResponse.json(monthly ? { error: MENSTRUAL_LIMIT, code: "menstrual_limit" } : { error: "같은 날짜에 이미 신청한 일정이 있습니다." }, { status: 409 });
  }
  if (error || !data) return NextResponse.json({ error: "신청을 저장하지 못했습니다." }, { status: 500 });
  after(() => sendOwnLeaveStatusMail(admin, userId, String(data.id), "menstrual", date, date, "신청 확정").then(() => undefined).catch(() => undefined));
  after(() => notifyAllStaff(admin, { source: "req", id: String(data.id), userId, type: "menstrual", startOn: date, endOn: date, days, action: "등록" }).then(() => undefined));
  return NextResponse.json({ id: data.id, status: "confirmed", days, mail: "off" });
}

/** 내 신청 목록 (병가 사유·나눔은 본인 것만 나간다) */
export async function GET(request: NextRequest) {
  const { searchParams } = request.nextUrl;
  // 다른 조회 분기의 권한은 그대로 두고 본인 상세·연도 조회만 허용한다.
  const ownHistory = (searchParams.get("id") || searchParams.has("year")) &&
    !["menstrualEligibility", "menstrualDate", "calendarId", "birthEvent"].some((key) => searchParams.has(key));
  const gate = ownHistory ? await requireOwnLeaveHistoryUser(request) : await requireLeaveUser(request);
  if ("error" in gate) return gate.error;
  if (searchParams.has("menstrualEligibility")) {
    return NextResponse.json({ eligible: await menstrualEligible(gate.admin, gate.user.id), today: kstToday() }, {
      headers: { "Cache-Control": "private, no-store" }
    });
  }
  const menstrualDate = request.nextUrl.searchParams.get("menstrualDate");
  if (menstrualDate !== null) {
    if (!(await menstrualEligible(gate.admin, gate.user.id))) return menstrualForbidden();
    if (!isMenstrualDateAllowed(menstrualDate, kstToday())) return NextResponse.json({ error: MENSTRUAL_DATE_RANGE }, { status: 400 });
    const used = await menstrualUsed(gate.admin, gate.user.id, menstrualDate);
    if (used === null) return NextResponse.json({ error: "보건 휴가 사용 내역을 확인하지 못했습니다." }, { status: 500 });
    return NextResponse.json({ remaining: used ? 0 : 1 }, { headers: { "Cache-Control": "private, no-store" } });
  }
  if (searchParams.has("healthCheckUsage")) {
    // 건강검진 반차를 이미 쓴 해 (올해부터). 신청 화면이 날짜를 고르기 전에 안내한다.
    const today = kstToday();
    const used = await healthCheckUsedYears(gate.admin, gate.user.id, today);
    if (!used) return NextResponse.json({ error: "건강검진 반차 사용 내역을 확인하지 못했습니다." }, { status: 500 });
    return NextResponse.json({ used, today }, { headers: { "Cache-Control": "private, no-store" } });
  }
  const calendarId = request.nextUrl.searchParams.get("calendarId");
  if (calendarId !== null) {
    const headers = { "Cache-Control": "private, no-store" };
    if (!/^[0-9a-f-]{36}$/i.test(calendarId)) return NextResponse.json({ reason: null }, { headers });
    const query = gate.admin.from("leave_requests").select("leave_type, reason, congrats_kind").eq("id", calendarId).eq("status", "confirmed");
    if (!(await isLeaveCeo(gate.admin, gate.user))) query.eq("user_id", gate.user.id);
    const { data, error } = await query.maybeSingle();
    if (error) return NextResponse.json({ error: "사유를 불러오지 못했습니다." }, { headers, status: 500 });
    return NextResponse.json({ reason: data?.leave_type === "congrats" ? congratsReason(data.congrats_kind, data.reason) : data?.reason ?? null }, { headers });
  }
  const birthEvent = request.nextUrl.searchParams.get("birthEvent");
  if (birthEvent !== null) {
    if (!validLeaveDate(birthEvent)) return NextResponse.json({ error: "출산일을 입력해 주세요." }, { status: 400 });
    const { data, error } = await birthUsage(gate.admin, gate.user.id, birthEvent);
    if (error) return NextResponse.json({ error: "배우자 출산 휴가 사용 내역을 불러오지 못했습니다." }, { status: 500 });
    return NextResponse.json({ birthUsed: birthTotal(data ?? []) });
  }
  const id = request.nextUrl.searchParams.get("id");
  if (id && !/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({ requests: [] });
  const congrats = request.nextUrl.searchParams.get("kind") === "congrats";
  const own = (portion: boolean) => {
    const table = gate.admin.from("leave_requests");
    const query = portion ? table.select("id, leave_type, start_on, end_on, days, status, congrats_kind, event_on, annual_days, sick_days, sick_pay_ratio, reason, registered_by, created_at, cert_path, cert_uploaded_at, sick_approved_at, decision_note, menstrual_portion") : table.select("id, leave_type, start_on, end_on, days, status, congrats_kind, event_on, annual_days, sick_days, sick_pay_ratio, reason, registered_by, created_at, cert_path, cert_uploaded_at, sick_approved_at, decision_note");
    return query.eq("user_id", gate.user.id);
  };
  if (!id && request.nextUrl.searchParams.has("year")) {
    const range = leaveYearPage(request.nextUrl.searchParams);
    if (!range) return NextResponse.json({ error: "조회 연도 또는 페이지가 올바르지 않습니다." }, { status: 400 });
    const load = (portion: boolean) => own(portion)
      .neq("status", "cancelled")
      .or(`and(start_on.lte.${range.end},end_on.gte.${range.start}),and(leave_type.in.(sick_work,sick_other),status.eq.confirmed,sick_approved_at.is.null,or(end_on.lt.${kstToday()},cert_path.not.is.null))`)
      .order("start_on", { ascending: false }).order("id").range(range.offset, range.offset + LEAVE_PAGE_SIZE);
    let result = await load(true);
    if (isMissingLeaveColumn(result.error, "menstrual_portion")) result = await load(false);
    const { data, error } = result;
    if (error) return NextResponse.json({ error: "연차 기록을 불러오지 못했습니다." }, { status: 500 });
    const rows = await withEffectiveBirthdays(gate.admin, data.slice(0, LEAVE_PAGE_SIZE));
    const ids = rows.filter((row) => activeLeaveStatus(row.status)).map((row) => row.id);
    const changes = await loadOwnChangeResults(gate.admin, gate.user.id, "request_id", ids);
    if (changes.error && !changeRequestUnavailable(changes.error)) return NextResponse.json({ error: "수정 요청을 불러오지 못했습니다." }, { status: 500 });
    return NextResponse.json({ requests: rows.map((row) => ({ change_requested: false, ...row, ...changes.results.get(row.id) })), hasMore: data.length > LEAVE_PAGE_SIZE }, { headers: { "Cache-Control": "private, no-store" } });
  }
  const load = (portion: boolean) => {
    const query = own(portion);
    if (id) query.eq("id", id);
    else if (congrats) query.eq("leave_type", "congrats").eq("status", "confirmed");
    return query.order("start_on", { ascending: false }).limit(100);
  };
  let result = await load(true);
  if (isMissingLeaveColumn(result.error, "menstrual_portion")) result = await load(false);
  const { data, error } = result;
  if (error && (congrats || id)) return NextResponse.json({ error: "경조 휴가 내역을 불러오지 못했습니다." }, { status: 500 });
  if (error) return NextResponse.json({ requests: [] });
  const rows = await Promise.all((await withEffectiveBirthdays(gate.admin, data ?? [])).map(async (row) => {
    if (!id || !row.cert_path) return row;
    const { data: file } = await gate.admin.storage.from(CERT_BUCKET).info(row.cert_path).catch(() => ({ data: null }));
    const info = file as { userMetadata?: { originalName?: unknown }; metadata?: { originalName?: unknown } } | null;
    const name = info?.userMetadata?.originalName ?? info?.metadata?.originalName;
    return { ...row, cert_name: typeof name === "string" ? name : row.cert_path.split("/").pop() };
  }));
  if (!id || !rows.some((row) => activeLeaveStatus(row.status))) {
    return NextResponse.json({ requests: rows }, { headers: { "Cache-Control": "private, no-store" } });
  }
  const changes = await loadOwnChangeResults(gate.admin, gate.user.id, "request_id", [id]);
  if (changes.error && !changeRequestUnavailable(changes.error)) return NextResponse.json({ error: "수정 요청을 불러오지 못했습니다." }, { status: 500 });
  return NextResponse.json({ requests: rows.map((row) => ({ change_requested: false, ...row, ...changes.results.get(row.id) })) }, { headers: { "Cache-Control": "private, no-store" } });
}

async function withEffectiveBirthdays<T extends { leave_type: string; reason: string | null; start_on: string; end_on: string }>(
  admin: Parameters<typeof loadLedgerHolidays>[0], rows: T[]
): Promise<T[]> {
  if (!rows.some((row) => row.leave_type === "birthday_half")) return rows;
  const { data, error } = await loadLedgerHolidays(admin);
  if (error) return rows;
  const holidays = new Set(data.map((row) => row.holiday_on));
  return rows.map((row) => effectiveBirthdayDates(row, holidays));
}

/**
 * 연차·반차·경조·병가 신청. 마이너스 연차·반차는 대표 승인 이후 확정한다.
 * - 경조휴가: congratsKind + eventOn (+ 배우자 출산은 startOn·wantDays) 으로 일수·기간을 서버가 정한다.
 * - 병가: 사유(reason)를 받아 등록만 한다. 연차/병가 나눔은 대표가 따로 한다.
 * - 대신 신청: forUserId. 대신 신청한 사람은 registered_by 에 남는다.
 */
export async function POST(request: NextRequest) {
  let gate = await requireLeaveUser(request);
  if ("error" in gate && gate.error.status !== 403) return gate.error;
  const body = await readLeaveBody(request);
  if (!body) return NextResponse.json({ error: "요청 본문은 객체여야 합니다." }, { status: 400 });
  const sickRequest = body?.leaveType === "sick_work" || body?.leaveType === "sick_other";
  if ("error" in gate && sickRequest) gate = await requireLeaveUser(request, "ledger");
  if ("error" in gate) return gate.error;
  if (body?.preview === true && !["annual", "half_am", "half_pm"].includes(String(body.leaveType))) {
    return NextResponse.json({ error: "미리 볼 신청 종류가 올바르지 않습니다." }, { status: 400 });
  }
  if (body?.leaveType === "menstrual") return confirmMenstrual(gate.admin, gate.user.id, body);
  const type = body?.leaveType as LeaveType;
  if (type === "birthday_half") return NextResponse.json({ error: "생일 반차는 자동 등록됩니다. 내 연차에서 확인해 주세요." }, { status: 400 });
  if (!LEAVE_TYPES.includes(type)) return NextResponse.json({ error: "신청 종류가 올바르지 않습니다." }, { status: 400 });

  const congratsKind = type === "congrats" ? String(body.congratsKind ?? "") : null;

  // 누구의 휴가인가 (대신 신청)
  let targetId = gate.user.id;
  const forUserId = String(body.forUserId ?? "");
  if (forUserId && forUserId !== gate.user.id) {
    if (!(await (sickRequest ? canReadSickLedger : isLeaveCeo)(gate.admin, gate.user))) {
      return NextResponse.json({ error: "이 신청을 대신 등록할 권한이 없습니다." }, { status: 403 });
    }
    const [staff, profile] = await Promise.all([
      gate.admin.from("leave_staff").select("hire_date, leave_date").eq("user_id", forUserId).maybeSingle(),
      gate.admin.from("profiles").select("status").eq("id", forUserId).maybeSingle()
    ]);
    if (!staff.data || profile.error || !isActiveStaff({ ...staff.data, status: profile.data?.status }, kstToday()) || !isLeaveStaffId(forUserId.toLowerCase())) return NextResponse.json({ error: "대신 신청할 직원을 찾지 못했습니다." }, { status: 400 });
    targetId = forUserId;
  }

  const holidayRows = await loadLedgerHolidays(gate.admin);
  if (holidayRows.error) return NextResponse.json({ error: "전사연휴를 읽지 못했습니다" }, { status: 500 });
  const holidays = new Set((holidayRows.data ?? []).map((h) => String(h.holiday_on)));

  let startOn = String(body.startOn ?? "");
  let endOn = String(body.endOn ?? startOn);
  if ((congratsKind === null || startOn !== "" || endOn !== "") && !validLeaveRange(startOn, endOn)) {
    return NextResponse.json({ error: "실제 날짜를 입력해 주세요. 신청 기간은 400일 이하여야 합니다." }, { status: 400 });
  }
  let days: number | null;
  let eventOn: string | null = null;
  let reason: string | null = null;

  if (congratsKind !== null) {
    reason = String(body.reason ?? "").trim().slice(0, 500) || null;
    eventOn = String(body.eventOn ?? "");
    if (!validLeaveDate(eventOn)) return NextResponse.json({ error: "경조사일을 올바르게 입력해 주세요." }, { status: 400 });
    let birth: { count: number; days: number } | undefined;
    if (congratsKind === "birth_spouse") {
      const { data: used, error } = await birthUsage(gate.admin, targetId, eventOn);
      if (error) return NextResponse.json({ error: "배우자 출산 휴가 사용 내역을 불러오지 못했습니다." }, { status: 500 });
      birth = birthTotal(used ?? []);
    } else {
      const { data: same } = await gate.admin
        .from("leave_requests").select("id").eq("user_id", targetId).eq("status", "confirmed").eq("congrats_kind", congratsKind).eq("event_on", eventOn).limit(1);
      if (same && same.length > 0) return NextResponse.json({ error: "같은 경조사로 이미 신청했습니다." }, { status: 409 });
    }
    const plan = congratsPlan({
      kind: congratsKind,
      eventOn,
      startOn: startOn || undefined,
      wantDays: body.wantDays === undefined ? undefined : Number(body.wantDays),
      holidays,
      birth
    });
    if (!plan.ok) return NextResponse.json({ error: plan.error }, { status: 400 });
    startOn = plan.startOn;
    endOn = plan.endOn;
    days = plan.days;
  } else {
    // 지난 날짜 잠금: 연차·반차 신규 신청은 오늘 포함 미래만 (지난 날짜는 대표에게 요청). 병가는 끝난 뒤 사후 신청이 가능하다.
    if (!type.startsWith("sick") && startOn < kstToday() && !(await isLeaveCeo(gate.admin, gate.user))) return NextResponse.json({ error: "지난 날짜는 신청할 수 없습니다. 대표에게 요청해 주세요." }, { status: 400 });
    if (type.startsWith("sick")) {
      reason = String(body.reason ?? "").trim().slice(0, 500);
      if (!reason) return NextResponse.json({ error: "병가 사유를 적어 주세요 (본인과 대표만 봅니다)." }, { status: 400 });
      // 증명서는 신청 때 받지 않는다. 병가가 끝난 뒤 본인이 올린다 (12-10 블루진).
      days = requestDays("annual", startOn, endOn, holidays);
    } else {
      days = requestDays(type, startOn, endOn, holidays);
    }
  }
  if (days === null) return NextResponse.json({ error: "쉴 수 있는 평일이 없거나 날짜가 맞지 않습니다 (반차는 하루만)." }, { status: 400 });

  // 건강검진 반차는 1년에 한 번만 (블루진 12-28). 승인은 필요 없고 바로 확정한다.
  if (isHealthCheck(type)) {
    const used = await healthCheckUsedInYear(gate.admin, targetId, startOn);
    if (used === null) return NextResponse.json({ error: "건강검진 반차 사용 내역을 확인하지 못했습니다." }, { status: 500 });
    if (used) return NextResponse.json({ error: healthCheckLimitMessage(used.startOn), code: "health_check_limit", usedOn: used.startOn }, { status: 409 });
  }

  // 겹치는 신청 막기
  const { data: dup, error: overlapError } = await findLeaveOverlap(gate.admin, targetId, startOn, endOn, undefined, holidays);
  if (overlapError) return NextResponse.json({ error: "겹치는 신청을 확인하지 못했습니다." }, { status: 500 });
  if (dup && dup.length > 0) return NextResponse.json({ error: "같은 날짜에 이미 신청한 연차가 있습니다." }, { status: 409 });

  // 1년 미만 입사자: 입사일 기준 매달 1일씩 생긴 만큼만 쓴다. 아직 안 생긴 연차는 미리 당겨 쓸 수 없고 마이너스도 안 된다 (취업규칙 대조 결정 5).
  const deducts = type === "annual" || type === "half_am" || type === "half_pm";
  let firstYear = false; // 입사 1년 미만
  let firstYearHire: string | null = null;
  if (deducts) {
    const { data: st } = await gate.admin.from("leave_staff").select("hire_date").eq("user_id", targetId).maybeSingle();
    const hire = st?.hire_date ? String(st.hire_date) : null;
    firstYear = !!hire && accruedMonthly(hire, startOn) !== null;
    firstYearHire = firstYear ? hire : null;
    if (hire && firstYear) {
      const bad = await accrualViolation(gate.admin, targetId, hire, { kind: type, date: startOn, endOn, days }, undefined, undefined, holidays);
      if (bad) return NextResponse.json({ error: `입사 1년 미만은 입사일 기준 매달 1일씩 생긴 연차만 쓸 수 있습니다 (${bad.date} 기준 생긴 ${bad.accrued.toFixed(2)}일, 그날까지 사용 ${bad.used.toFixed(2)}일). 아직 안 생긴 연차는 미리 쓸 수 없습니다.`, code: "not_accrued" }, { status: 400 });
    }
  }

  // 미리보기와 저장 모두 같은 장부 판정을 사용한다.
  let balance: AnnualRequestApproval | null = null;
  if (deducts || type === "sick_other") {
    try {
      const ledger = await loadLedger(gate.admin, targetId, kstToday(), {
        approval: { date: startOn, endOn, days, firstYear, singleUse: sickRequest },
        reads: { holidays: Promise.resolve(holidayRows) }
      });
      if (!ledger?.approval) throw new Error("연차 잔여 확인 불가");
      balance = ledger.approval;
    } catch {
      return NextResponse.json({ error: "연차 잔여를 확인하지 못했습니다. 잠시 뒤 다시 시도해 주세요." }, { status: 500 });
    }
    if (balance.status === "requested" && firstYear) return NextResponse.json({ error: "입사 1년 미만은 마이너스 연차를 신청할 수 없습니다.", code: "not_accrued" }, { status: 400 });
    // 병가(연차 대체)도 마이너스면 본인의 급여 공제 동의가 필요하다 — 대신 등록하는 사람이 동의를 넣을 수 없다 (빈틈 점검 12-23)
    if (balance.status === "requested" && targetId !== gate.user.id) return NextResponse.json({ error: "마이너스 연차는 급여 공제 동의가 필요해 본인이 직접 신청해야 합니다." }, { status: 403 });
    if (body.preview === true) return NextResponse.json(balance);
    if (body.expectedStatus && (body.expectedStatus !== balance.status ||
      (balance.status === "requested" && (body.expectedNegativeDays !== balance.negativeDays || body.expectedCumulativeNegativeDays !== balance.cumulativeNegativeDays ||
        body.expectedBalanceYear !== balance.balanceYear || body.expectedRemainingBefore !== balance.remainingBefore)))) {
      return NextResponse.json({ ...balance, code: "balance_changed", error: "연차 잔여가 바뀌었습니다. 신청 내용을 다시 확인해 주세요." }, { status: 409 });
    }
    if (balance.status === "requested" && body.negativeConsent !== true) {
      return NextResponse.json({ ...balance, error: "이번 신청으로 늘어나는 마이너스는 급여에서 공제합니다. 동의해 주세요.", code: "negative_consent_required" }, { status: 400 });
    }
  }
  const warnNegative = balance?.status === "requested";
  // 지난해 이전 날짜로 소급 입력하면 이월이 다시 계산되어 올해가 마이너스가 될 수 있다 — 저장 전 마이너스를 재 둔다
  const backfill = startOn < `${kstToday().slice(0, 4)}-01-01` && (deducts || type === "sick_other") && !warnNegative;
  const debtBefore = backfill ? await ledgerDebt(gate.admin, targetId) : 0;

  const { data: row, error } = await gate.admin
    .from("leave_requests")
    .insert({
      user_id: targetId,
      leave_type: type,
      start_on: startOn,
      end_on: endOn,
      days,
      reason,
      congrats_kind: congratsKind,
      event_on: eventOn,
      registered_by: targetId === gate.user.id ? null : gate.user.id,
      status: balance?.status ?? "confirmed",
      ...(warnNegative || (sickRequest && body.negativeConsent === true) ? { negative_consent_at: new Date().toISOString() } : {})
    })
    .select("id, created_at")
    .single();
  if (error?.code === "23505") return NextResponse.json({ error: "같은 날짜에 이미 신청한 연차가 있습니다." }, { status: 409 });
  if (error?.code === "P4091") return NextResponse.json({ error: error.message }, { status: 409 });
  if (error?.code === "P4092") return NextResponse.json({ error: error.message }, { status: 400 });
  // 종류 제약(leave_requests_leave_type_check)에 건강검진 반차가 아직 없으면 23514 로 막힌다
  if (error?.code === "23514" && isHealthCheck(type)) return NextResponse.json({ error: HEALTH_CHECK_DB_PENDING, code: "health_check_unavailable" }, { status: 409 });
  if (error || !row) return NextResponse.json({ error: "저장하지 못했습니다" }, { status: 500 });
  // 같은 사람의 신청이 동시에 들어오면 둘 다 「잔여 충분」으로 보고 확정될 수 있다. 저장한 뒤 이 건을 뺀 장부로 다시 판정해
  // 이 건 때문에 마이너스가 생기면 확정을 거두고 다시 신청하게 한다(다시 신청하면 대표 승인 요청으로 간다).
  if (balance?.status === "confirmed" && (deducts || type === "sick_other")) {
    const again = await loadLedger(gate.admin, targetId, kstToday(), {
      approval: { date: startOn, endOn, days, firstYear, singleUse: sickRequest, excludeId: String(row.id) },
      reads: { holidays: Promise.resolve(holidayRows) }
    }).then((ledger) => ledger?.approval ?? null).catch(() => null);
    if (!again || again.status !== "confirmed") {
      const { error: undoErr } = await gate.admin.from("leave_requests").update({ status: "cancelled" }).eq("id", row.id).eq("status", "confirmed");
      if (undoErr) return NextResponse.json({ error: "신청을 확인하지 못했습니다. 내 내역에서 확인해 주세요." }, { status: 500 });
      if (!again) return NextResponse.json({ error: "연차 잔여를 다시 확인하지 못해 신청을 거두었습니다. 잠시 뒤 다시 시도해 주세요." }, { status: 500 });
      return NextResponse.json({ ...again, code: "balance_changed", error: "같은 때에 다른 신청이 먼저 들어와 연차가 모자라게 되어 신청을 거두었습니다. 다시 신청하면 대표 승인 요청으로 넘어갑니다." }, { status: 409 });
    }
  }
  // 같은 사람이 동시에 두 번 신청했을 때: 저장한 뒤 다시 세어, 먼저 저장된 건이 따로 있으면 이번 건을 거둔다
  if (isHealthCheck(type)) {
    const first = (await healthCheckUses(gate.admin, targetId, startOn))?.find((use) => use.startOn.slice(0, 4) === startOn.slice(0, 4));
    if (first && row.id != null && first.id !== String(row.id)) {
      const { error: undoErr } = await gate.admin.from("leave_requests").update({ status: "cancelled" }).eq("id", row.id).eq("status", "confirmed");
      if (undoErr) return NextResponse.json({ error: "신청을 확인하지 못했습니다. 내 내역에서 확인해 주세요." }, { status: 500 });
      return NextResponse.json({ error: healthCheckLimitMessage(first.startOn), code: "health_check_limit", usedOn: first.startOn }, { status: 409 });
    }
  }
  if (balance?.status === "requested") {
    after(() => notifyNegativeRequest(gate.admin, targetId, String(row.id), type, startOn, endOn, { days, ...balance }).catch(() => undefined));
    return NextResponse.json({ ...balance, ok: true, id: row.id, days, startOn, endOn, warnNegative, notion: "skipped", mail: "off" });
  }
  const birthRule = congratsKind === "birth_spouse" ? congratsRow(congratsKind) : undefined;
  if (birthRule && eventOn) {
    const { data: used, error: usageError } = await birthUsage(gate.admin, targetId, eventOn);
    const total = birthTotal(used ?? []);
    if (usageError || total.count > BIRTH_MAX_SPLITS || total.days > birthRule.days) {
      const { error: undoError } = await gate.admin.from("leave_requests")
        .update({ status: "cancelled" }).eq("id", row.id).eq("status", "confirmed");
      if (undoError) return NextResponse.json({ error: "신청을 확인하지 못했습니다. 내 내역에서 확인해 주세요." }, { status: 500 });
      if (usageError) return NextResponse.json({ error: "사용 내역을 확인하지 못해 신청을 거두었습니다. 다시 시도해 주세요." }, { status: 500 });
      return NextResponse.json({ error: "동시에 들어온 신청으로 사용 한도를 넘어 이번 신청을 거두었습니다. 사용 내역을 다시 확인해 주세요." }, { status: 409 });
    }
  }
  // 같은 사람이 동시에 신청했을 때를 막는다: 저장한 뒤 다시 한 번 합계를 보고, 넘으면 방금 건을 거둔다
  if (firstYearHire && (await accrualViolation(gate.admin, targetId, firstYearHire, null, { createdAt: String(row.created_at), id: String(row.id) }, undefined, holidays))) {
    const { error: undoErr } = await gate.admin.from("leave_requests").update({ status: "cancelled" }).eq("id", row.id);
    if (undoErr) return NextResponse.json({ error: "신청을 확인하지 못했습니다. 내 내역에서 확인해 주세요." }, { status: 500 });
    return NextResponse.json({ error: "같은 때에 다른 신청이 먼저 들어와 생긴 연차를 넘게 되어 신청을 거두었습니다. 다시 확인해 주세요.", code: "not_accrued" }, { status: 409 });
  }

  // 지난해 이전 날짜로 소급 입력하면 이미 만든 이월·이월 마이너스를 다시 계산한다
  if (startOn < `${kstToday().slice(0, 4)}-01-01`) await recalcCarryAfter(gate.admin, targetId, startOn, kstToday());
  if (backfill) {
    const added = addedDebt(debtBefore, await ledgerDebt(gate.admin, targetId));
    if (added === null || added > 0) {
      await gate.admin.from("leave_requests").update({ status: "cancelled" }).eq("id", row.id).eq("status", "confirmed");
      await recalcCarryAfter(gate.admin, targetId, startOn, kstToday()).catch(() => undefined);
      return added === null
        ? NextResponse.json({ error: "연차 잔여를 다시 확인하지 못해 소급 입력을 거두었습니다. 잠시 뒤 다시 시도해 주세요." }, { status: 500 })
        : NextResponse.json({ code: "negative_after_carry", negativeDays: added, error: `이 소급 입력으로 이월이 줄어 올해 연차가 ${added.toFixed(2)}일 마이너스가 됩니다. 마이너스는 대표 승인이 필요해 저장하지 않았습니다.` }, { status: 409 });
    }
  }

  // 노션 일정 (실패해도 신청은 확정. 나중에 다시 보낼 수 있게 notion_page_id 가 비어 있음으로 남는다)
  const notion = await createNotionEvent(gate.admin, targetId, gate.user.email, type, startOn, endOn, String(row.id));
  await mailConfirmed(gate.admin, targetId, String(row.id), type, startOn, endOn, days, false, notion);
  await notifyAllStaff(gate.admin, { source: "req", id: String(row.id), userId: targetId, type, startOn, endOn, days, action: "등록" });
  return NextResponse.json({ ok: true, id: row.id, status: "confirmed", days, startOn, endOn, warnNegative, notion, mail: leaveMailLive() ? "sent" : "off" });
}

export async function PATCH(request: NextRequest) {
  const gate = await requireLeaveUser(request);
  if ("error" in gate) return gate.error;
  const body = await readLeaveBody(request);
  const id = String(body?.id ?? "");
  if (!body || !/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({ error: "신청 번호 형식이 올바르지 않습니다." }, { status: 400 });
  return editLeave(gate.admin, gate.user, await isLeaveCeo(gate.admin, gate.user), id, body);
}

export async function DELETE(request: NextRequest) {
  const gate = await requireLeaveUser(request);
  if ("error" in gate) return gate.error;
  const id = request.nextUrl.searchParams.get("id") ?? "";
  if (!/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({ error: "신청 번호 형식이 올바르지 않습니다." }, { status: 400 });
  return cancelLeave(gate.admin, gate.user, await isLeaveCeo(gate.admin, gate.user), id);
}
