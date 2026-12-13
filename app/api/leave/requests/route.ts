import { after, NextRequest, NextResponse } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { leaveMailLive, notifyCeoBirthdayRequest, notifyCeoMenstrualConfirmed, sendLeaveConfirmedMail } from "@/lib/leave/mail";
import { isMenstrualDateAllowed, isMenstrualPortion, MENSTRUAL_DATE_RANGE, MENSTRUAL_LIMIT } from "@/lib/leave/menstrual";
import { LEAVE_PAGE_SIZE, leaveYearPage } from "@/lib/leave/annual";
import { activeLeaveStatus, changeRequestUnavailable, validLeaveDate } from "@/lib/leave/edit";
import { changeWeekend } from "@/lib/leave/weekend-edit";
import { birthdayRuleDate } from "@/lib/leave/birthday";
import { isLeaveCeo, requireLeaveUser } from "@/lib/leave/access";
import { getCalendarSink } from "@/lib/leave/notion-sink";
import { isMissingLeaveColumn, kstToday, loadLedger } from "@/lib/leave/ledger-db";
import { recalcCarryAfter } from "@/lib/leave/carry";
import { accruedMonthly, addDays } from "@/lib/leave/calc";
import { BIRTH_MAX_SPLITS, congratsPlan, congratsReason, congratsRow } from "@/lib/leave/congrats";
import { LEAVE_TYPES, LEAVE_TYPE_LABEL, requestDays, type LeaveType } from "@/lib/leave/rules";

export const runtime = "nodejs";
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

async function birthdayEligibility(admin: SupabaseClient, userId: string, startOn: string, holidays: Set<string>, exceptId?: string) {
  const year = startOn.slice(0, 4);
  const duplicate = admin.from("leave_requests").select("id").eq("user_id", userId)
    .eq("leave_type", "birthday_half").in("status", ["confirmed", "requested"])
    .gte("start_on", year + "-01-01").lte("start_on", year + "-12-31").limit(1);
  if (exceptId) duplicate.neq("id", exceptId);
  const [staff, existing] = await Promise.all([
    admin.from("leave_staff").select("birthday_month, birthday_day").eq("user_id", userId).maybeSingle(),
    duplicate
  ]);
  if (staff.error || existing.error) return { error: NextResponse.json({ error: "생일 반차 기록을 확인하지 못했습니다." }, { status: 500 }) };
  if (!staff.data?.birthday_month || !staff.data?.birthday_day) return { error: NextResponse.json({ error: "생일이 등록되지 않았습니다. 관리자에게 알려 주세요.", code: "no_birthday" }, { status: 400 }) };
  if (existing.data.length) return { error: NextResponse.json({ error: "생일 반차는 한 해에 한 번만 쓸 수 있습니다." }, { status: 409 }) };
  return { ruleDate: birthdayRuleDate(Number(year), Number(staff.data.birthday_month), Number(staff.data.birthday_day), holidays) };
}

function birthUsage(admin: SupabaseClient, userId: string, eventOn: string, exceptId?: string) {
  const query = admin.from("leave_requests").select("days").eq("user_id", userId)
    .eq("leave_type", "congrats").eq("status", "confirmed").eq("congrats_kind", "birth_spouse").eq("event_on", eventOn);
  return exceptId ? query.neq("id", exceptId) : query;
}

function birthTotal(rows: { days: number | null }[]) {
  return { count: rows.length, days: rows.reduce((sum, row) => sum + Number(row.days ?? 0), 0) };
}

async function menstrualUsed(admin: SupabaseClient, userId: string, date: string, exceptId?: string) {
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

async function menstrualEligible(admin: SupabaseClient, userId: string) {
  const { data, error } = await admin.from("leave_staff").select("gender").eq("user_id", userId).maybeSingle();
  return !error && data?.gender === "F";
}

function menstrualForbidden() {
  return NextResponse.json({ error: "생리 휴가 신청 대상이 아닙니다." }, { status: 403 });
}

async function confirmMenstrual(admin: SupabaseClient, userId: string, body: Record<string, unknown>) {
  const date = String(body.startOn ?? "");
  const portion = body.portion;
  if (body.forUserId && body.forUserId !== userId) return NextResponse.json({ error: "생리 휴가는 본인만 신청할 수 있습니다." }, { status: 403 });
  if (!(await menstrualEligible(admin, userId))) return menstrualForbidden();
  if (!isMenstrualDateAllowed(date, kstToday())) return NextResponse.json({ error: MENSTRUAL_DATE_RANGE }, { status: 400 });
  if ((body.endOn !== undefined && body.endOn !== date) || !isMenstrualPortion(portion)) {
    return NextResponse.json({ error: "날짜와 종일·오전·오후 중 하나를 선택해 주세요." }, { status: 400 });
  }
  const used = await menstrualUsed(admin, userId, date);
  if (used === null) return NextResponse.json({ error: "생리 휴가 사용 내역을 확인하지 못했습니다." }, { status: 500 });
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
  const mail = await notifyCeoMenstrualConfirmed(admin, userId, date, portion).catch(() => false);
  return NextResponse.json({ id: data.id, status: "confirmed", days, mail: mail ? "sent" : leaveMailLive() ? "failed" : "off" });
}

/** 내 신청 목록 (병가 사유·나눔은 본인 것만 나간다) */
export async function GET(request: NextRequest) {
  const gate = await requireLeaveUser(request);
  if ("error" in gate) return gate.error;
  if (request.nextUrl.searchParams.has("menstrualEligibility")) {
    return NextResponse.json({ eligible: await menstrualEligible(gate.admin, gate.user.id), today: kstToday() }, {
      headers: { "Cache-Control": "private, no-store" }
    });
  }
  const menstrualDate = request.nextUrl.searchParams.get("menstrualDate");
  if (menstrualDate !== null) {
    if (!(await menstrualEligible(gate.admin, gate.user.id))) return menstrualForbidden();
    if (!isMenstrualDateAllowed(menstrualDate, kstToday())) return NextResponse.json({ error: MENSTRUAL_DATE_RANGE }, { status: 400 });
    const used = await menstrualUsed(gate.admin, gate.user.id, menstrualDate);
    if (used === null) return NextResponse.json({ error: "생리 휴가 사용 내역을 확인하지 못했습니다." }, { status: 500 });
    return NextResponse.json({ remaining: used ? 0 : 1 }, { headers: { "Cache-Control": "private, no-store" } });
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
    if (!DATE_RE.test(birthEvent)) return NextResponse.json({ error: "출산일을 입력해 주세요." }, { status: 400 });
    const { data, error } = await birthUsage(gate.admin, gate.user.id, birthEvent);
    if (error) return NextResponse.json({ error: "배우자 출산 휴가 사용 내역을 불러오지 못했습니다." }, { status: 500 });
    return NextResponse.json({ birthUsed: birthTotal(data ?? []) });
  }
  const id = request.nextUrl.searchParams.get("id");
  if (id && !/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({ requests: [] });
  const congrats = request.nextUrl.searchParams.get("kind") === "congrats";
  const own = (portion: boolean) => {
    const table = gate.admin.from("leave_requests");
    const query = portion ? table.select("id, leave_type, start_on, end_on, days, status, congrats_kind, event_on, annual_days, sick_days, sick_pay_ratio, reason, registered_by, created_at, cert_path, sick_approved_at, decision_note, menstrual_portion") : table.select("id, leave_type, start_on, end_on, days, status, congrats_kind, event_on, annual_days, sick_days, sick_pay_ratio, reason, registered_by, created_at, cert_path, sick_approved_at, decision_note");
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
    const rows = data.slice(0, LEAVE_PAGE_SIZE);
    const ids = rows.filter((row) => activeLeaveStatus(row.status)).map((row) => row.id);
    const changes = ids.length ? await gate.admin.from("leave_change_requests").select("request_id")
      .eq("user_id", gate.user.id).eq("status", "open").in("request_id", ids) : null;
    if (changes?.error && !changeRequestUnavailable(changes.error)) return NextResponse.json({ error: "수정 요청을 불러오지 못했습니다." }, { status: 500 });
    const open = new Set(changes?.data?.map((row) => row.request_id));
    return NextResponse.json({ requests: rows.map((row) => ({ ...row, change_requested: open.has(row.id) })), hasMore: data.length > LEAVE_PAGE_SIZE }, { headers: { "Cache-Control": "private, no-store" } });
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
  if (error && (congrats || id)) return NextResponse.json({ error: "경조 연차 내역을 불러오지 못했습니다." }, { status: 500 });
  if (error) return NextResponse.json({ requests: [] });
  const rows = data ?? [];
  if (!id || !rows.some((row) => activeLeaveStatus(row.status))) {
    return NextResponse.json({ requests: rows }, { headers: { "Cache-Control": "private, no-store" } });
  }
  const pending = await gate.admin.from("leave_change_requests").select("id").eq("user_id", gate.user.id)
    .eq("request_id", id).eq("status", "open").maybeSingle();
  if (pending.error && !changeRequestUnavailable(pending.error)) return NextResponse.json({ error: "수정 요청을 불러오지 못했습니다." }, { status: 500 });
  return NextResponse.json({ requests: rows.map((row) => ({ ...row, change_requested: !!pending.data })) }, { headers: { "Cache-Control": "private, no-store" } });
}

/**
 * 연차·반차·경조·병가 신청 (승인 없음 → 바로 확정 → 노션 통합 캘린더에 일정).
 * - 경조휴가: congratsKind + eventOn (+ 배우자 출산은 startOn·wantDays) 으로 일수·기간을 서버가 정한다.
 * - 병가: 사유(reason)를 받아 등록만 한다. 연차/병가 나눔은 대표가 따로 한다.
 * - 대신 신청: forUserId (본인 또는 동료가 등록 — 위키 규정). 대신 신청한 사람은 registered_by 에 남는다.
 */
export async function POST(request: NextRequest) {
  const gate = await requireLeaveUser(request);
  if ("error" in gate) return gate.error;
  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "요청 형식이 올바르지 않습니다." }, { status: 400 });
  }
  if (body?.leaveType === "menstrual") return confirmMenstrual(gate.admin, gate.user.id, body);
  const type = body?.leaveType as LeaveType;
  if (!LEAVE_TYPES.includes(type)) return NextResponse.json({ error: "신청 종류가 올바르지 않습니다." }, { status: 400 });

  const congratsKind = type === "congrats" ? String(body.congratsKind ?? "") : null;

  // 누구의 휴가인가 (대신 신청)
  let targetId = gate.user.id;
  const forUserId = String(body.forUserId ?? "");
  if (forUserId && forUserId !== gate.user.id) {
    if (type !== "sick_work" && type !== "sick_other" && !(await isLeaveCeo(gate.admin, gate.user))) {
      return NextResponse.json({ error: "이 신청을 대신 등록할 권한이 없습니다." }, { status: 403 });
    }
    const { data: t } = await gate.admin.from("leave_staff").select("user_id").eq("user_id", forUserId).maybeSingle();
    if (!t) return NextResponse.json({ error: "대신 신청할 직원을 찾지 못했습니다." }, { status: 400 });
    targetId = forUserId;
  }

  const { data: hol, error: hErr } = await gate.admin.from("leave_holidays").select("holiday_on");
  if (hErr) return NextResponse.json({ error: "전사연휴를 읽지 못했습니다" }, { status: 500 });
  const holidays = new Set((hol ?? []).map((h) => String(h.holiday_on)));

  let startOn = String(body.startOn ?? "");
  let endOn = String(body.endOn ?? startOn);
  let days: number | null;
  let eventOn: string | null = null;
  let reason: string | null = null;

  if (congratsKind !== null) {
    reason = String(body.reason ?? "").trim().slice(0, 500) || null;
    eventOn = String(body.eventOn ?? "");
    if (!DATE_RE.test(eventOn)) return NextResponse.json({ error: "경조사일을 입력해 주세요." }, { status: 400 });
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
      startOn: DATE_RE.test(startOn) ? startOn : undefined,
      wantDays: body.wantDays === undefined ? undefined : Number(body.wantDays),
      holidays,
      birth
    });
    if (!plan.ok) return NextResponse.json({ error: plan.error }, { status: 400 });
    startOn = plan.startOn;
    endOn = plan.endOn;
    days = plan.days;
  } else {
    if (!DATE_RE.test(startOn) || !DATE_RE.test(endOn)) return NextResponse.json({ error: "날짜 형식" }, { status: 400 });
    // 지난 날짜 잠금: 연차·반차·생일 반차 신규 신청은 오늘 포함 미래만 (지난 날짜는 대표에게 요청). 병가는 끝난 뒤 사후 신청이 가능하다.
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

  // 생일 반차 (순서도 3): 생일 당일 오후, 휴무면 직전 근무일 오후만 바로 확정. 벗어나면 대표 승인 요청(3-1).
  let needsApproval = false;
  if (type === "birthday_half") {
    const eligibility = await birthdayEligibility(gate.admin, targetId, startOn, holidays);
    if (eligibility.error) return eligibility.error;
    if (startOn !== eligibility.ruleDate) {
      reason = String(body.reason ?? "").trim().slice(0, 500);
      if (!reason) return NextResponse.json({ error: "생일 당일 오후가 아닌 날짜는 대표 승인이 필요합니다. 사유를 적어 주세요.", code: "reason_required" }, { status: 400 });
      needsApproval = true;
    }
  }

  // 겹치는 신청 막기
  const { data: dup } = await gate.admin
    .from("leave_requests")
    .select("id")
    .eq("user_id", targetId)
    .in("status", ["confirmed", "requested"])
    .lte("start_on", endOn)
    .gte("end_on", startOn)
    .limit(1);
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
      const bad = await accrualViolation(gate.admin, targetId, hire, { date: startOn, endOn, days });
      if (bad) return NextResponse.json({ error: `입사 1년 미만은 입사일 기준 매달 1일씩 생긴 연차만 쓸 수 있습니다 (${bad.date} 기준 생긴 ${bad.accrued.toFixed(2)}일, 그날까지 사용 ${bad.used.toFixed(2)}일). 아직 안 생긴 연차는 미리 쓸 수 없습니다.`, code: "not_accrued" }, { status: 400 });
    }
  }

  // 마이너스: 사용일 기준으로 이 신청 때문에 마이너스가 늘어나는지 본다 (만료되는 리프레시·미래 예약 반영). 늘어나면 급여 공제 동의가 있어야 신청된다 (취업규칙 대조 결정 6).
  let warnNegative = false;
  if (deducts) {
    try {
      // 한 번 읽은 자료로 추가 전·후를 같이 계산한다 (사이에 예약이 바뀌어도 오판하지 않음)
      const after = await loadLedger(gate.admin, targetId, kstToday(), { extraUses: [{ id: "new", date: startOn, days }] });
      warnNegative = (after?.debt ?? 0) > (after?.debtBase ?? 0);
    } catch {
      return NextResponse.json({ error: "연차 잔여를 확인하지 못했습니다. 잠시 뒤 다시 시도해 주세요." }, { status: 500 }); // 조회 실패는 동의 검사를 통과시키지 않는다
    }
    if (warnNegative && firstYear) return NextResponse.json({ error: "입사 1년 미만은 마이너스 연차를 신청할 수 없습니다.", code: "not_accrued" }, { status: 400 });
    if (warnNegative && targetId !== gate.user.id) return NextResponse.json({ error: "마이너스 연차는 급여 공제 동의가 필요해 본인이 직접 신청해야 합니다." }, { status: 403 });
  }
  if (warnNegative && body.negativeConsent !== true) {
    return NextResponse.json({ error: "마이너스 일수는 급여에서 공제합니다. 확인(동의)하면 신청할 수 있습니다.", code: "negative_consent_required" }, { status: 400 });
  }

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
      ...(needsApproval ? { status: "requested" } : {}),
      ...(warnNegative ? { negative_consent_at: new Date().toISOString() } : {})
    })
    .select("id, created_at")
    .single();
  if (error?.code === "23505") return NextResponse.json({ error: "같은 날짜에 이미 신청한 연차가 있습니다." }, { status: 409 });
  if (error?.code === "P4091") return NextResponse.json({ error: error.message }, { status: 409 });
  if (error?.code === "P4092") return NextResponse.json({ error: error.message }, { status: 400 });
  if (error || !row) return NextResponse.json({ error: "저장하지 못했습니다" }, { status: 500 });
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
  if (firstYearHire && (await accrualViolation(gate.admin, targetId, firstYearHire, null, { createdAt: String(row.created_at), id: String(row.id) }))) {
    const { error: undoErr } = await gate.admin.from("leave_requests").update({ status: "cancelled" }).eq("id", row.id);
    if (undoErr) return NextResponse.json({ error: "신청을 확인하지 못했습니다. 내 내역에서 확인해 주세요." }, { status: 500 });
    return NextResponse.json({ error: "같은 때에 다른 신청이 먼저 들어와 생긴 연차를 넘게 되어 신청을 거두었습니다. 다시 확인해 주세요.", code: "not_accrued" }, { status: 409 });
  }

  // 지난해 이전 날짜로 소급 입력하면 이미 만든 이월·이월 마이너스를 다시 계산한다
  if (startOn < `${kstToday().slice(0, 4)}-01-01`) await recalcCarryAfter(gate.admin, targetId, startOn, kstToday());

  if (needsApproval) {
    // 대표 승인 전에는 확정이 아니다: 노션·확인 메일 없이 대표에게 승인 요청 메일만 (3-1)
    await notifyCeoBirthdayRequest(gate.admin, targetId, String(row.id), startOn, reason ?? "").catch(() => undefined);
    return NextResponse.json({ ok: true, id: row.id, days, startOn, endOn, warnNegative: false, pending: true, notion: "skipped", mail: leaveMailLive() ? "sent" : "off" });
  }

  // 노션 일정 (실패해도 신청은 확정. 나중에 다시 보낼 수 있게 notion_page_id 가 비어 있음으로 남는다)
  const notion = await createNotionEvent(gate.admin, targetId, gate.user.email, type, startOn, endOn, String(row.id));
  if (type === "birthday_half") {
    const confirmedDays = days;
    if (leaveMailLive()) {
      after(() => mailConfirmed(gate.admin, targetId, String(row.id), type, startOn, endOn, confirmedDays, false, notion, warnNegative));
    }
    return NextResponse.json({ ok: true, id: row.id, days, startOn, endOn, warnNegative, notion });
  }
  await mailConfirmed(gate.admin, targetId, String(row.id), type, startOn, endOn, days, false, notion, warnNegative);
  return NextResponse.json({ ok: true, id: row.id, days, startOn, endOn, warnNegative, notion, mail: leaveMailLive() ? "sent" : "off" });
}

/**
 * 입사 1년 미만: 「그때까지 쓴 합 ≤ 그때까지 생긴 월차」를 날짜순으로 검사한다 (이미 잡힌 미래 예약까지). 넘는 첫 날을 돌려준다.
 * 여러 날 신청은 첫날에는 1일(반차 0.5)만, 마지막 날에는 전체를 썼다고 본다 (기간 중 월차가 생기는 경우를 허용).
 * upTo: 동시 신청을 가릴 때 쓴다 — 이 신청보다 먼저 저장된 건(created_at, id 순)만 합한다.
 */
async function accrualViolation(admin: SupabaseClient, userId: string, hire: string, extra: { date: string; endOn: string; days: number } | null, upTo?: { createdAt: string; id: string }, exceptId?: string): Promise<{ date: string; accrued: number; used: number } | null> {
  const { data, error } = await admin.from("leave_requests").select("id, start_on, end_on, days, created_at").eq("user_id", userId).eq("status", "confirmed").in("leave_type", ["annual", "half_am", "half_pm"]);
  if (error && exceptId) throw error;
  let rows = (data ?? []).filter((row) => row.id !== exceptId);
  if (upTo) rows = rows.filter((x) => String(x.created_at) < upTo.createdAt || (String(x.created_at) === upTo.createdAt && String(x.id) <= upTo.id));
  const list = [...rows.map((x) => ({ date: String(x.start_on), endOn: String(x.end_on ?? x.start_on), days: Number(x.days ?? 0) })), ...(extra ? [extra] : [])].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  let used = 0;
  for (const u of list) {
    const first = Math.min(u.days, 1);
    const a1 = accruedMonthly(hire, u.date);
    if (a1 !== null && used + first > a1 + 1e-9) return { date: u.date, accrued: a1, used: used + first };
    used += u.days;
    const a2 = accruedMonthly(hire, u.endOn);
    if (a2 !== null && used > a2 + 1e-9) return { date: u.endOn, accrued: a2, used };
  }
  return null;
}
async function createNotionEvent(admin: SupabaseClient, targetId: string, email: string | null | undefined, type: LeaveType, startOn: string, endOn: string, rowId: string): Promise<"created" | "skipped" | "failed"> {
  const sink = getCalendarSink();
  if (sink.mode !== "notion") return "skipped";
  try {
    const [{ data: staff }, { data: prof }] = await Promise.all([
      admin.from("leave_staff").select("notion_user_id").eq("user_id", targetId).maybeSingle(),
      admin.from("profiles").select("name").eq("id", targetId).maybeSingle()
    ]);
    const name = String(prof?.name ?? email?.split("@")[0] ?? "");
    const r = await sink.create({
      title: `${name} ${LEAVE_TYPE_LABEL[type]}`,
      start: startOn,
      end: endOn,
      leaveType: type,
      attendeeNotionUserId: (staff?.notion_user_id as string | null) ?? null
    });
    await admin.from("leave_requests").update({ notion_page_id: r.pageId }).eq("id", rowId);
    // 일정을 만드는 사이에 취소됐으면 방금 만든 일정을 바로 거둔다
    const { data: now } = await admin.from("leave_requests").select("status").eq("id", rowId).maybeSingle();
    if (now?.status === "cancelled") {
      await sink.cancel(r.pageId).catch(() => undefined);
      return "skipped";
    }
    return "created";
  } catch {
    return "failed";
  }
}

/** 본인 확인 메일 (연차·반차·생일 반차만). 실패해도 신청은 그대로. */
async function mailConfirmed(admin: SupabaseClient, targetId: string, id: string, type: LeaveType, startOn: string, endOn: string, days: number, edited: boolean, notion: "created" | "skipped" | "failed", minus = false): Promise<void> {
  if (!leaveMailLive()) return;
  if (!(type === "annual" || type === "half_am" || type === "half_pm" || type === "birthday_half")) return;
  try {
    const ledger = await loadLedger(admin, targetId, kstToday()).catch(() => null);
    const remainingAfter = ledger?.totalRemaining ?? 0;
    await sendLeaveConfirmedMail(admin, targetId, { id, type, startOn, endOn, days, remainingAfter, edited, notion, minusDays: minus && remainingAfter < 0 ? Math.round(-remainingAfter * 100) / 100 : 0 });
  } catch {
    /* 메일 실패는 신청을 막지 않는다 */
  }
}

export async function PATCH(request: NextRequest) {
  const gate = await requireLeaveUser(request);
  if ("error" in gate) return gate.error;
  const body = await request.json().catch(() => null) as Record<string, unknown> | null;
  const id = String(body?.id ?? "");
  if (!body || !/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({ error: "신청 번호 형식이 올바르지 않습니다." }, { status: 400 });
  const { admin, user } = gate;
  const ceo = await isLeaveCeo(admin, user);
  if (body.leaveType === "weekend") return changeWeekend(admin, user.id, ceo, id, body, false);
  const { data: cur, error: readError } = await admin.from("leave_requests").select("*").eq("id", id).maybeSingle();
  if (readError) return NextResponse.json({ error: "휴가를 확인하지 못했습니다." }, { status: 500 });
  if (!cur || !activeLeaveStatus(cur.status)) return NextResponse.json({ error: "수정할 휴가를 찾지 못했습니다." }, { status: 404 });
  const today = kstToday();
  if (!ceo && (cur.user_id !== user.id || cur.start_on < today)) return NextResponse.json({ error: "본인의 오늘 이후 휴가만 직접 수정할 수 있습니다." }, { status: 403 });
  if (cur.start_on < today) {
    const pending = await admin.from("leave_change_requests").select("id").eq("request_id", id).eq("status", "open").maybeSingle();
    if (pending.error && !changeRequestUnavailable(pending.error)) return NextResponse.json({ error: "수정 요청을 확인하지 못했습니다." }, { status: 500 });
    if (!pending.data) return NextResponse.json({ error: "지난 휴가는 승인함의 수정 요청을 통해 처리해 주세요." }, { status: 403 });
  }
  const targetId = String(cur.user_id);
  const type = body.leaveType ?? cur.leave_type;
  const annualKinds = ["annual", "half_am", "half_pm"];
  const deducts = annualKinds.includes(cur.leave_type);
  if (type !== cur.leave_type && !(deducts && typeof type === "string" && annualKinds.includes(type))) {
    return NextResponse.json({ error: "이 휴가의 종류는 바꿀 수 없습니다." }, { status: 400 });
  }
  if (type !== "menstrual" && !LEAVE_TYPES.includes(type as LeaveType)) return NextResponse.json({ error: "휴가 종류가 올바르지 않습니다." }, { status: 400 });
  const kind = type as LeaveType | "menstrual";
  let startOn = String(body.startOn ?? cur.start_on);
  let endOn = String(body.endOn ?? startOn);
  if (!validLeaveDate(startOn) || !validLeaveDate(endOn)) return NextResponse.json({ error: "날짜를 올바르게 입력해 주세요." }, { status: 400 });

  const changes: Record<string, unknown> = {};
  let days: number | null;
  let annualDays: number | null = null;
  if (kind === "menstrual") {
    if (!(await menstrualEligible(admin, targetId))) return menstrualForbidden();
    if (!isMenstrualDateAllowed(startOn, today)) return NextResponse.json({ error: MENSTRUAL_DATE_RANGE }, { status: 400 });
    const portion = body.portion ?? cur.menstrual_portion ?? (Number(cur.days) === 1 ? "full" : "am");
    if (!isMenstrualPortion(portion) || startOn !== endOn) return NextResponse.json({ error: "날짜와 종일·오전·오후를 확인해 주세요." }, { status: 400 });
    const used = await menstrualUsed(admin, targetId, startOn, id);
    if (used === null) return NextResponse.json({ error: "생리 휴가 사용 내역을 확인하지 못했습니다." }, { status: 500 });
    if (used) return NextResponse.json({ error: MENSTRUAL_LIMIT, code: "menstrual_limit" }, { status: 409 });
    if (cur.menstrual_portion !== undefined || body.portion !== undefined) changes.menstrual_portion = portion;
    days = portion === "full" ? 1 : 0.5;
  } else {
    const { data: hol, error } = await admin.from("leave_holidays").select("holiday_on");
    if (error) return NextResponse.json({ error: "휴일을 확인하지 못했습니다." }, { status: 500 });
    const holidays = new Set((hol ?? []).map((h) => String(h.holiday_on)));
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
      const plan = congratsPlan({ kind: cur.congrats_kind, eventOn, startOn, holidays,
        ...(birth ? { birth: birthTotal(used.data), wantDays: Number(body.wantDays ?? cur.days) } : {}) });
      if (!plan.ok) return NextResponse.json({ error: plan.error }, { status: 400 });
      ({ startOn, endOn, days } = plan);
      if (!birth) changes.event_on = eventOn;
    } else {
      if (ceo && kind.startsWith("sick") && body.leaveReason === undefined && startOn === endOn) {
        const duration = (Date.parse(cur.end_on) - Date.parse(cur.start_on)) / 86400000;
        if (duration > 0) endOn = addDays(startOn, duration);
      }
      days = requestDays(kind, startOn, endOn, holidays);
      if (kind === "birthday_half") {
        const eligibility = await birthdayEligibility(admin, targetId, startOn, holidays, id);
        if (eligibility.error) return eligibility.error;
        if (startOn !== eligibility.ruleDate) {
          return NextResponse.json({ error: "기준일 밖 날짜는 대표 승인이 필요합니다. 수정 요청으로 사유를 적어 주세요" }, { status: 400 });
        }
      }
      if (kind === "sick_work" || kind === "sick_other") {
        const reason = String(body.leaveReason ?? cur.reason ?? "").trim().slice(0, 500);
        if (!reason) return NextResponse.json({ error: "병가 사유를 적어 주세요." }, { status: 400 });
        changes.reason = reason;
        const splitChanged = cur.annual_days != null && Number(cur.days) !== days;
        if (splitChanged) Object.assign(changes, { annual_days: null, sick_days: null, sick_pay_ratio: null, sick_approved_at: null });
        annualDays = !splitChanged && cur.annual_days != null ? Number(cur.annual_days) : kind === "sick_other" ? days : 0;
      }
    }
  }
  if (days === null) return NextResponse.json({ error: "쉴 수 있는 평일이 없거나 날짜가 맞지 않습니다." }, { status: 400 });
  if (!ceo && startOn < today) return NextResponse.json({ error: "변경할 시작일은 오늘 이후여야 합니다." }, { status: 403 });
  if (deducts) annualDays = days;
  const { data: dup, error: duplicateError } = await admin.from("leave_requests").select("id").eq("user_id", targetId)
    .in("status", ["confirmed", "requested"]).neq("id", id).lte("start_on", endOn).gte("end_on", startOn).limit(1);
  if (duplicateError) return NextResponse.json({ error: "겹치는 휴가를 확인하지 못했습니다." }, { status: 500 });
  if (dup.length) return NextResponse.json({ error: "같은 날짜에 이미 신청한 휴가가 있습니다." }, { status: 409 });

  let warnNegative = false;
  if (annualDays !== null && annualDays > 0) {
    try {
      if (deducts) {
        const { data: staff, error } = await admin.from("leave_staff").select("hire_date").eq("user_id", targetId).maybeSingle();
        if (error) throw error;
        const bad = staff?.hire_date && await accrualViolation(admin, targetId, staff.hire_date, { date: startOn, endOn, days }, undefined, id);
        if (bad) return NextResponse.json({ error: `입사 1년 미만은 발생한 연차만 쓸 수 있습니다 (${bad.date} 기준 ${bad.accrued}일, 사용 ${bad.used}일).`, code: "not_accrued" }, { status: 400 });
      }
      const ledger = await loadLedger(admin, targetId, today, { replaceRequest: { id, date: startOn, days: annualDays } });
      warnNegative = (ledger?.debt ?? 0) > (ledger?.debtBase ?? 0);
    } catch {
      return NextResponse.json({ error: "연차 잔여를 확인하지 못했습니다." }, { status: 500 });
    }
  }
  if (warnNegative && body.negativeConsent !== true) return NextResponse.json({
    error: "초과 사용 일수의 급여 공제에 동의해 주세요.", code: "negative_consent_required"
  }, { status: 400 });
  if (warnNegative) changes.negative_consent_at = new Date().toISOString();

  const { data: updated, error } = await admin.from("leave_requests")
    .update({ ...changes, leave_type: kind, start_on: startOn, end_on: endOn, days })
    .eq("id", id).eq("status", cur.status).eq("leave_type", cur.leave_type).eq("start_on", cur.start_on).eq("end_on", cur.end_on).eq("days", cur.days)
    .select("id").maybeSingle();
  if (isMissingLeaveColumn(error, "menstrual_portion")) return NextResponse.json({ error: "생리 휴가 시간대 저장에 필요한 데이터베이스 변경이 아직 적용되지 않았습니다." }, { status: 409 });
  if (error?.code === "P4091" || error?.code === "P4092") return NextResponse.json({ error: error.message }, { status: 409 });
  if (error?.code === "23505") return NextResponse.json({
    error: error.message.includes("leave_requests_menstrual_month_uq") ? MENSTRUAL_LIMIT : "같은 날짜에 이미 신청한 휴가가 있습니다."
  }, { status: 409 });
  if (error) return NextResponse.json({ error: "저장하지 못했습니다." }, { status: 500 });
  if (!updated) return NextResponse.json({ error: "휴가가 이미 변경되었습니다. 다시 불러와 주세요." }, { status: 409 });

  const earliest = cur.start_on < startOn ? cur.start_on : startOn;
  if (annualDays !== null && earliest < `${today.slice(0, 4)}-01-01`) await recalcCarryAfter(admin, targetId, earliest, today);
  let notion: "created" | "skipped" | "failed" = "skipped";
  if (kind !== "menstrual" && cur.status === "confirmed") {
    if (!kind.startsWith("sick")) {
      if (cur.notion_page_id) await getCalendarSink().cancel(cur.notion_page_id).catch(() => undefined);
      notion = await createNotionEvent(admin, targetId, user.email, kind, startOn, endOn, id);
    } else if (cur.notion_page_id) {
      const names = await admin.from("profiles").select("name").eq("id", targetId).maybeSingle();
      await getCalendarSink().update(cur.notion_page_id, { title: `${names.data?.name ?? ""} ${LEAVE_TYPE_LABEL[kind]}`, start: startOn, end: endOn, leaveType: kind }).catch(() => undefined);
    }
    await mailConfirmed(admin, targetId, id, kind, startOn, endOn, days, true, notion, warnNegative);
  }
  return NextResponse.json({ ok: true, id, days, startOn, endOn, warnNegative, notion, mail: leaveMailLive() ? "sent" : "off" });
}

export async function DELETE(request: NextRequest) {
  const gate = await requireLeaveUser(request);
  if ("error" in gate) return gate.error;
  const id = request.nextUrl.searchParams.get("id") ?? "";
  if (!/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({ error: "신청 번호 형식이 올바르지 않습니다." }, { status: 400 });
  const { admin, user } = gate;
  const today = kstToday();
  const ceo = await isLeaveCeo(admin, user);
  const { data: cur, error } = await admin.from("leave_requests").select("status, start_on, user_id, notion_page_id").eq("id", id).maybeSingle();
  if (error) return NextResponse.json({ error: "휴가를 확인하지 못했습니다." }, { status: 500 });
  if (!cur && ceo) return changeWeekend(admin, user.id, ceo, id, {}, true);
  if (!cur || !activeLeaveStatus(cur.status)) return NextResponse.json({ error: "취소할 휴가를 찾지 못했습니다." }, { status: 404 });
  if (!ceo && (cur.user_id !== user.id || cur.start_on < today)) return NextResponse.json({ error: "본인의 오늘 이후 휴가만 직접 취소할 수 있습니다." }, { status: 403 });
  if (cur.start_on < today) {
    const pending = await admin.from("leave_change_requests").select("id").eq("request_id", id).eq("status", "open").maybeSingle();
    if (pending.error && !changeRequestUnavailable(pending.error)) return NextResponse.json({ error: "수정 요청을 확인하지 못했습니다." }, { status: 500 });
    if (!pending.data) return NextResponse.json({ error: "지난 휴가는 승인함의 수정 요청을 통해 처리해 주세요." }, { status: 403 });
  }
  const cancelled = await admin.from("leave_requests").update({ status: "cancelled" }).eq("id", id)
    .eq("status", cur.status).eq("start_on", cur.start_on).select("id").maybeSingle();
  if (cancelled.error) return NextResponse.json({ error: "취소하지 못했습니다." }, { status: 500 });
  if (!cancelled.data) return NextResponse.json({ error: "휴가가 이미 변경되었습니다. 다시 불러와 주세요." }, { status: 409 });
  if (cur.start_on < `${today.slice(0, 4)}-01-01`) await recalcCarryAfter(admin, cur.user_id, cur.start_on, today);
  if (cur.notion_page_id) await getCalendarSink().cancel(cur.notion_page_id).catch(() => undefined);
  return NextResponse.json({ ok: true });
}
