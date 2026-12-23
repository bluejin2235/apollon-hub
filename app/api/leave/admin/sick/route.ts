import { readLeaveBody } from "@/lib/leave/json-body";
import { departedIds } from "@/lib/leave/staff-status";
import { isLeaveStaffId } from "@/lib/leave/rules";
import { NextRequest, NextResponse } from "next/server";
import { canReadSickLedger, requireLeaveCeo, requireLeaveUser } from "@/lib/leave/access";
import { getCalendarSink } from "@/lib/leave/notion-sink";
import { notifyAllStaff } from "@/lib/leave/all-mail";
import { nameMap } from "@/lib/leave/names";
import { certObjectExists } from "@/lib/leave/cert";
import { recalcCarryAfter } from "@/lib/leave/carry";
import { kstToday } from "@/lib/leave/ledger-db";
import { addedDebt, ledgerDebt, negativeCheckFailed, negativeConfirmResponse } from "@/lib/leave/negative-guard";
import { isLeaveMailPreview, sendLeaveRejectionMail, sendOwnLeaveStatusMail } from "@/lib/leave/mail";

export const runtime = "nodejs";
const SICK_YEAR_LIMIT = 60; // 비업무 병가 연 통합 60일 (31 인사팀 가정: 넘으면 경고만)
const COLS = "id, user_id, leave_type, start_on, end_on, days, annual_days, sick_days, sick_pay_ratio, reason, status, notion_page_id, registered_by, cert_path, cert_uploaded_at, sick_approved_at";

async function sumSickYear(admin: Parameters<typeof nameMap>[0], year: string, userId?: string) {
  const sum = new Map<string, number>();
  const pageSize = 200;
  for (let offset = 0; ; offset += pageSize) {
    const query = admin.from("leave_requests").select("user_id, sick_days")
      .eq("leave_type", "sick_other").eq("status", "confirmed")
      .gte("start_on", `${year}-01-01`).lte("start_on", `${year}-12-31`)
      .order("id").range(offset, offset + pageSize - 1);
    if (userId) query.eq("user_id", userId);
    const { data, error } = await query;
    if (error) throw error;
    for (const row of data) sum.set(row.user_id, (sum.get(row.user_id) ?? 0) + Number(row.sick_days ?? 0));
    if (data.length < pageSize) return sum;
  }
}

/** 병가 대장 조회 권한은 최종 승인 권한과 별개다. */
export async function GET(request: NextRequest) {
  const gate = await requireLeaveUser(request, "ledger");
  if ("error" in gate) return gate.error;
  if (!(await canReadSickLedger(gate.admin, gate.user))) {
    return NextResponse.json({ error: "병가 대장을 볼 수 있는 권한이 없습니다." }, { status: 403 });
  }
  const { data, error } = await gate.admin.from("leave_requests").select(COLS).in("leave_type", ["sick_work", "sick_other"]).eq("status", "confirmed").order("start_on", { ascending: false }).limit(200);
  if (error) return NextResponse.json({ error: "병가 기록을 불러오지 못했습니다." }, { status: 500 });
  const rows = (data ?? []).filter((row) => isLeaveStaffId(row.user_id));
  const [names, sum, departed] = await Promise.all([
    nameMap(gate.admin, rows.map((r) => String(r.user_id))),
    sumSickYear(gate.admin, kstToday().slice(0, 4)).catch(() => null),
    departedIds(gate.admin, rows.map((row) => String(row.user_id)))
  ]);
  if (!sum) return NextResponse.json({ error: "올해 병가 합계를 불러오지 못했습니다." }, { status: 500 });
  return NextResponse.json({
    limit: SICK_YEAR_LIMIT,
    sick: rows.map(({ cert_path, ...r }) => ({ ...r, departed: departed.has(String(r.user_id)), hasCert: !!cert_path, name: names.get(String(r.user_id)) ?? "", yearSickDays: sum.get(String(r.user_id)) ?? 0 }))
  }, { headers: { "Cache-Control": "private, no-store" } });
}

/**
 * 병가 최종 승인 (대표): 사후 진단서를 확인하고 면담한 뒤 연차 n일 + 병가 m일 = 신청 일수로 나눠 승인한다.
 * 사후 진단서가 올라오기 전에는 승인할 수 없다 (12-10 블루진). 승인하면 sick_approved_at 이 찍히고 노션 일정이 나눈 대로 바뀐다.
 */
export async function PATCH(request: NextRequest) {
  const gate = await requireLeaveCeo(request);
  if ("error" in gate) return gate.error;
  const body = await readLeaveBody(request);
  if (!body) return NextResponse.json({ error: "요청 본문은 객체여야 합니다." }, { status: 400 });
  const id = String(body.id ?? "");
  if (!/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({ error: "id 형식" }, { status: 400 });
  const { data: r } = await gate.admin.from("leave_requests").select(COLS).eq("id", id).eq("status", "confirmed").in("leave_type", ["sick_work", "sick_other"]).maybeSingle();
  if (!r) return NextResponse.json({ error: "병가 신청을 찾지 못했습니다." }, { status: 404 });
  const today = kstToday();
  const recalc = async () => {
    try {
      await recalcCarryAfter(gate.admin, r.user_id, r.start_on, today, true);
      return {};
    } catch (error) {
      console.error("병가 처리 후 연차 이월 재계산 실패", { id, error });
      return { warning: "병가 처리 결과는 저장했지만 연차 이월을 다시 계산하지 못했습니다." };
    }
  };

  if (body.action === "reject") {
    const note = typeof body.note === "string" ? body.note.trim().slice(0, 300) : "";
    if (!note) return NextResponse.json({ error: "반려 사유를 적어 주세요." }, { status: 400 });
    const { data, error } = await gate.admin.from("leave_requests").update({
      status: "rejected", decided_by: gate.user.id, decided_at: new Date().toISOString(), decision_note: note
    }).eq("id", id).eq("status", "confirmed").eq("start_on", r.start_on).eq("end_on", r.end_on)
      .is("sick_approved_at", null).select("id").maybeSingle();
    if (error) return NextResponse.json({ error: "반려 결과를 저장하지 못했습니다." }, { status: 500 });
    if (!data) return NextResponse.json({ error: "이미 처리된 신청입니다." }, { status: 409 });
    const carry = await recalc();
    const sink = getCalendarSink();
    if (sink.mode === "notion" && r.notion_page_id) await sink.cancel(String(r.notion_page_id)).catch(() => undefined);
    await notifyAllStaff(gate.admin, { source: "req", id, userId: String(r.user_id), type: String(r.leave_type), startOn: String(r.start_on), endOn: String(r.end_on), days: r.days, action: "취소" });
    const mailSent = await sendLeaveRejectionMail(gate.admin, r.user_id, id, r.leave_type, r.start_on, note).catch(() => false);
    return NextResponse.json({ ok: true, status: "rejected", mailPreview: isLeaveMailPreview(), mailSent, ...carry });
  }
  if (r.end_on >= today) return NextResponse.json({ error: "병가 종료일 다음 날부터 최종 승인할 수 있습니다." }, { status: 400 });
  if (!r.cert_path) return NextResponse.json({ error: "사후 진단서가 아직 올라오지 않았습니다. 병가가 끝난 뒤 본인이 사후 진단서를 올려야 승인할 수 있습니다.", code: "cert_required" }, { status: 400 });
  if (!(await certObjectExists(gate.admin, String(r.cert_path)))) return NextResponse.json({ error: "올라온 사후 진단서 파일을 열 수 없습니다. 본인이 다시 올려야 승인할 수 있습니다.", code: "cert_missing" }, { status: 400 });
  const total = Number(r.days);
  const annual = Number(body.annualDays);
  const sick = Number(body.sickDays);
  const q = (v: number) => Math.round(v * 4);
  if (![annual, sick].every((v) => Number.isFinite(v) && v >= 0 && Number.isInteger(v * 2))) return NextResponse.json({ error: "일수는 0.5일 단위로 적어 주세요." }, { status: 400 });
  if (q(annual) + q(sick) !== q(total)) return NextResponse.json({ error: `연차 + 병가 = ${total}일 이어야 합니다.` }, { status: 400 });
  const defaultRatio = r.leave_type === "sick_work" ? 0.7 : 0.5;
  const ratio = body.payRatio === undefined ? defaultRatio : Number(body.payRatio);
  if (!Number.isFinite(ratio) || ratio < 0 || ratio > 1) return NextResponse.json({ error: "급여 비율은 0~1" }, { status: 400 });

  // 연차로 나누는 일수가 마이너스를 만들면 대표가 「마이너스 승인」을 확인해야 저장된다 (빈틈 점검 12-23)
  const debtBefore = await ledgerDebt(gate.admin, String(r.user_id), today, String(r.end_on));
  const approval = gate.admin.from("leave_requests").update({ annual_days: annual, sick_days: sick, sick_pay_ratio: ratio, ...(r.sick_approved_at ? {} : { sick_approved_at: new Date().toISOString() }) })
    .eq("id", id).eq("status", "confirmed").eq("start_on", r.start_on).eq("end_on", r.end_on).eq("cert_path", r.cert_path);
  if (!r.sick_approved_at) approval.is("sick_approved_at", null);
  const { data: approved, error } = await approval.select("id").maybeSingle();
  if (error) return NextResponse.json({ error: "저장하지 못했습니다" }, { status: 500 });

  if (!approved) return NextResponse.json({ error: "이미 처리된 신청입니다." }, { status: 409 });
  const added = addedDebt(debtBefore, await ledgerDebt(gate.admin, String(r.user_id), today, String(r.end_on)));
  if (added === null || (added > 0 && body.confirmNegative !== true)) {
    await gate.admin.from("leave_requests").update({ annual_days: r.annual_days ?? null, sick_days: r.sick_days ?? null, sick_pay_ratio: r.sick_pay_ratio ?? null, sick_approved_at: r.sick_approved_at ?? null })
      .eq("id", id).eq("status", "confirmed").eq("annual_days", annual).eq("sick_days", sick);
    return added === null ? negativeCheckFailed() : negativeConfirmResponse(added);
  }
  const carry = await recalc();

  // 연 60일 한도 경고 (비업무 병가)
  let warnLimit = false;
  let yearSick = 0;
  if (r.leave_type === "sick_other") {
    const y = String(r.start_on).slice(0, 4);
    const { data: all } = await gate.admin.from("leave_requests").select("sick_days").eq("user_id", r.user_id).eq("leave_type", "sick_other").eq("status", "confirmed").gte("start_on", `${y}-01-01`).lte("start_on", `${y}-12-31`);
    yearSick = (all ?? []).reduce((a, x) => a + Number(x.sick_days ?? 0), 0);
    warnLimit = yearSick > SICK_YEAR_LIMIT;
  }

  // 전사 일정에는 나눈 대로 표시 (실패해도 나눔은 저장됨)
  let notion: "updated" | "skipped" | "failed" = "skipped";
  const sink = getCalendarSink();
  if (sink.mode === "notion" && r.notion_page_id && !String(r.notion_page_id).startsWith("fake-")) {
    try {
      const names = await nameMap(gate.admin, [String(r.user_id)]);
      const parts = [annual > 0 ? `연차 ${annual}일` : "", sick > 0 ? `병가 ${sick}일` : ""].filter(Boolean).join(" + ");
      await sink.update(String(r.notion_page_id), { title: `${names.get(String(r.user_id)) ?? ""} ${parts}`, start: String(r.start_on), end: String(r.end_on), leaveType: "annual" });
      notion = "updated";
    } catch {
      notion = "failed";
    }
  }
  const mailSent = !r.sick_approved_at && await sendOwnLeaveStatusMail(gate.admin, String(r.user_id), id, String(r.leave_type), String(r.start_on), String(r.end_on), "대표이사 최종 승인").catch(() => false);
  return NextResponse.json({ ok: true, annualDays: annual, sickDays: sick, payRatio: ratio, yearSickDays: yearSick, warnLimit, notion, mailPreview: isLeaveMailPreview(), mailSent, ...carry });
}
