import { NextRequest, NextResponse } from "next/server";
import { canReviewWeekend, loadWeekendApprovals } from "@/lib/leave/weekend-approver";
import { isLeaveCeo, requireLeaveCeo, requireLeaveUser } from "@/lib/leave/access";
import { isMissingLeaveColumn, kstToday, loadLeaveProjectLabels, loadLedger } from "@/lib/leave/ledger-db";
import { changeRequestUnavailable } from "@/lib/leave/edit";
import { accumulatedSickDays, exceedsSickYearLimit, loadSickYear } from "@/lib/leave/sick-limit";
import { nameMap } from "@/lib/leave/names";
import { congratsReason } from "@/lib/leave/congrats";

import { createNotionEvent, mailConfirmed } from "@/lib/leave/request-confirmation";
import { isLeaveMailPreview, sendLeaveRejectionMail } from "@/lib/leave/mail";
import { findLeaveOverlap } from "@/lib/leave/request-overlap";
import { recalcCarryAfter } from "@/lib/leave/carry";

import { readChangeTarget } from "@/lib/leave/change-request";

const NEGATIVE_TYPES = ["annual", "half_am", "half_pm", "sick_other"] as const;

export const runtime = "nodejs";

/** 대표 메시지함: 대표가 처리할 일을 한 번에 모은다 (생일 예외 · 병가 최종 · 휴일 근무 사전/보고 · 지난 휴가 수정 요청). */
export async function GET(request: NextRequest) {
  const { searchParams } = request.nextUrl;
  const id = searchParams.get("id");
  const tab = searchParams.get("tab");
  const countOnly = searchParams.get("scope") === "count";
  const forbidden = () => NextResponse.json({ error: "이 항목을 볼 권한이 없습니다." }, { status: 403 });
  const headers = { "Cache-Control": "private, no-store" };
  const gate = await requireLeaveUser(request, "weekend-review");
  if ("error" in gate) {
    if (gate.error.status !== 403 || searchParams.has("id") || searchParams.has("tab")) return gate.error;
    const staff = await requireLeaveUser(request, "projects");
    if ("error" in staff) return staff.error;
    return NextResponse.json(countOnly ? { count: 0 } : {
      weekendOnly: true, weekendRequest: [], weekendReport: []
    }, { headers });
  }
  const a = gate.admin;
  const ceo = await isLeaveCeo(a, gate.user);
  const weekendTab = tab === "weekendRequest" || tab === "weekendReport";
  if (!ceo && (id || tab) && !weekendTab) return forbidden();
  if (id) {
    if (!/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({ item: null });
    const failed = () => NextResponse.json({ error: "항목을 불러오지 못했습니다." }, { headers, status: 500 });
    const empty = () => NextResponse.json({ item: null }, { headers });
    const detail = async (userId: string, item: Record<string, unknown>) => {
      const names = await nameMap(a, [userId]);
      return NextResponse.json({ item: { name: names.get(userId) ?? "", ...item } }, { headers });
    };
    if (tab === "changes") {
      const changes = () => a.from("leave_change_requests").select("*");
      let change = await changes().eq("id", id).maybeSingle();
      // 이전 메일은 원본 휴가 번호로 연결했다.
      if (!change.error && !change.data) change = await changes().eq("request_id", id)
        .order("created_at", { ascending: false }).order("id").limit(1).maybeSingle();
      if (!change.error && !change.data) {
        const weekend = await changes().eq("weekend_id", id).order("created_at", { ascending: false }).order("id").limit(1).maybeSingle();
        if (!isMissingLeaveColumn(weekend.error, "weekend_id")) change = weekend;
      }
      if (change.error) return failed();
      if (!change.data) return empty();
      const row = change.data;
      const original = row.weekend_id
        ? await a.from("leave_weekend_work").select("*").eq("id", row.weekend_id).maybeSingle()
        : await a.from("leave_requests").select("*").eq("id", row.request_id).maybeSingle();
      if (original.error) return failed();
      return detail(row.user_id, {
        startOn: original.data?.work_on ?? original.data?.start_on, endOn: original.data?.work_on ?? original.data?.end_on, days: original.data?.days,
        status: row.result ?? row.status, reason: readChangeTarget(row).reason, note: row.result_note
      });
    }
    if (weekendTab) {
      const { data: row, error } = await a.from("leave_weekend_work")
        .select("*")
        .eq("id", id).maybeSingle();
      if (error) return failed();
      if (!row) return ceo ? empty() : forbidden();
      const approval = (await loadWeekendApprovals(a, [row], ceo ? gate.user.id : undefined)).get(String(row.id))!;
      const report = tab === "weekendReport";
      if (!ceo && (!canReviewWeekend(approval, gate.user.id, false) || (report ? approval.stage !== "first" : approval.stage !== "pre"))) return forbidden();
      const projectFor = await loadLeaveProjectLabels(a, [row]);
      return detail(row.user_id, {
        stageLabel: approval.stageLabel, approverName: approval.stageLabel ? approval.approverName : null,
        startOn: row.work_on, endOn: row.work_on, project: projectFor(row), reason: row.reason,
        status: report ? row.status === "approved" ? "report_rejected" : row.status
          : row.leader_approved_at || ["reported", "done"].includes(row.status) ? "approved" : row.status,
        note: report ? row.status === "approved" ? row.report_reject_note : null : row.reject_note,
        previousReportRejectNote: report && row.status !== "approved" ? row.report_reject_note : null,
        workNote: report ? row.work_note : null, workPlace: report ? row.work_place ?? null : null, hours: report ? row.hours : null,
        recognizedHours: report && row.status === "done" ? row.recognized_hours ?? row.hours : null,
        days: report ? row.refresh_days : null, expiresOn: report ? row.expires_on : null
      });
    }
    const query = a.from("leave_requests")
      .select("user_id, start_on, end_on, status, leave_type, days, reason, congrats_kind, decision_note, sick_approved_at, annual_days, sick_days").eq("id", id);
    if (tab === "negative") query.in("leave_type", NEGATIVE_TYPES);
    if (tab === "birthday") query.eq("leave_type", "birthday_half");
    if (tab === "sick") query.in("leave_type", ["sick_work", "sick_other"]);
    if (tab === "congrats") query.eq("leave_type", "congrats");
    const { data: row, error } = await query.maybeSingle();
    if (error) return failed();
    if (!row) return empty();
    return detail(row.user_id, {
      startOn: row.start_on, endOn: row.end_on, days: row.days,
      status: tab === "sick" && row.status === "confirmed" && row.sick_approved_at ? "sick_approved" : row.status,
      reason: row.leave_type === "congrats" ? congratsReason(row.congrats_kind, row.reason) : row.reason,
      note: row.decision_note, annualDays: tab === "sick" ? row.annual_days : null, sickDays: tab === "sick" ? row.sick_days : null
    });
  }
  const pending = [];
  for (let offset = 0; ; offset += 500) {
    const { data, error } = await a.from("leave_weekend_work").select("*")
      .in("status", ["requested", "reported"]).order("work_on").order("id").range(offset, offset + 499);
    if (error) return NextResponse.json({ error: "휴일 근무 내역을 불러오지 못했습니다." }, { status: 500 });
    pending.push(...data);
    if (data.length < 500) break;
  }
  const approvals = await loadWeekendApprovals(a, pending, ceo ? gate.user.id : undefined);
  const weekend = pending.filter((row) => canReviewWeekend(approvals.get(String(row.id))!, gate.user.id, ceo));
  if (countOnly) {
    if (!ceo) return NextResponse.json({ count: weekend.length }, { headers });
    const counts = await Promise.all([
      a.from("leave_requests").select("id", { count: "exact", head: true }).eq("leave_type", "birthday_half").eq("status", "requested"),
      a.from("leave_requests").select("id", { count: "exact", head: true }).in("leave_type", ["sick_work", "sick_other"]).eq("status", "confirmed").is("sick_approved_at", null),
      a.from("leave_change_requests").select("id", { count: "exact", head: true }).eq("status", "open"),
      a.from("leave_requests").select("id", { count: "exact", head: true }).in("leave_type", NEGATIVE_TYPES).eq("status", "requested")
    ]);
    if (counts.some(({ error }, i) => error && (i !== 2 || !changeRequestUnavailable(error)))) {
      return NextResponse.json({ error: "메시지함 건수를 불러오지 못했습니다." }, { status: 500 });
    }
    return NextResponse.json({ count: counts.reduce((total, row) => total + (row.count ?? 0), weekend.length) }, {
      headers: { "Cache-Control": "private, no-store" }
    });
  }
  const projectFor = await loadLeaveProjectLabels(a, weekend);
  const weekendItems = (person: (id: unknown) => { name: string; title: string }) => {
    const items = weekend.map((row) => {
      const { stage, stageLabel, approverName, combinedReview } = approvals.get(String(row.id))!;
      return {
        id: row.id, ...person(row.user_id), workOn: row.work_on, project: projectFor(row) ?? "",
        stage, stageLabel, approverName, combinedReview, reason: row.reason ?? "", hours: row.hours,
        note: row.work_note ?? "", workPlace: row.work_place ?? null, refreshDays: row.refresh_days, expiresOn: row.expires_on
      };
    });
    return {
      weekendRequest: items.filter((item) => item.stage === "pre"),
      weekendReport: items.filter((item) => item.stage !== "pre")
    };
  };
  if (!ceo) {
    const names = await nameMap(a, weekend.map((row) => String(row.user_id)));
    return NextResponse.json({
      weekendOnly: true, ...weekendItems((id) => ({ name: names.get(String(id)) ?? "", title: "" }))
    }, { headers });
  }
  const [bd, sick, ch, congrats, negative] = await Promise.all([
    a.from("leave_requests").select("id, user_id, start_on, end_on, days, reason, created_at").eq("leave_type", "birthday_half").eq("status", "requested").order("created_at"),
    a.from("leave_requests").select("id, user_id, leave_type, start_on, end_on, days, reason, cert_path, cert_uploaded_at").in("leave_type", ["sick_work", "sick_other"]).eq("status", "confirmed").is("sick_approved_at", null).order("start_on"),
    a.from("leave_change_requests").select("*").eq("status", "open").order("created_at"),
    a.from("leave_requests").select("id, user_id, start_on, end_on, days, reason, congrats_kind").eq("leave_type", "congrats").eq("status", "confirmed").order("start_on", { ascending: false }),
    a.from("leave_requests").select("id, user_id, leave_type, start_on, end_on, days").in("leave_type", NEGATIVE_TYPES).eq("status", "requested").order("created_at")
  ]);
  if (negative.error) return NextResponse.json({ error: "마이너스 연차 신청을 불러오지 못했습니다." }, { status: 500 });
  if (congrats.error) {
    return NextResponse.json({ error: "경조 휴가 내역을 불러오지 못했습니다." }, { status: 500 });
  }
  if (ch.error && !changeRequestUnavailable(ch.error)) return NextResponse.json({ error: "수정 요청을 불러오지 못했습니다." }, { status: 500 });
  if (sick.error) return NextResponse.json({ error: "병가 신청을 불러오지 못했습니다." }, { status: 500 });
  const sickYears = new Map<string, Promise<Map<string, number>>>();
  let overLimit: Set<string>;
  try {
    const flags = await Promise.all((sick.data ?? []).filter((row) => row.leave_type === "sick_other").map(async (row) => {
      const year = String(row.start_on).slice(0, 4);
      const key = `${row.user_id}:${year}`;
      let rows = sickYears.get(key);
      if (!rows) {
        rows = loadSickYear(a, row.user_id, year);
        sickYears.set(key, rows);
      }
      return exceedsSickYearLimit(row.leave_type, accumulatedSickDays(await rows, row.id), Number(row.days)) ? [row.id] : [];
    }));
    overLimit = new Set(flags.flat());
  } catch {
    return NextResponse.json({ error: "병가 누적 일수를 확인하지 못했습니다." }, { status: 500 });
  }
  const today = kstToday();
  const negativeItems = await Promise.all((negative.data ?? []).map(async (row) => {
    const balance = await approvalBalance(a, row, today);
    return { ...row, balance };
  }));
  const reqIds = (ch.data ?? []).flatMap((c) => c.request_id ? [String(c.request_id)] : []);
  const weekendIds = (ch.data ?? []).flatMap((c) => c.weekend_id ? [String(c.weekend_id)] : []);
  const orig = reqIds.length ? await a.from("leave_requests").select("*").in("id", reqIds) : { data: [] as { id: string; status: string; leave_type: string; start_on: string; end_on: string; days: number }[] };
  const weekendOriginals = weekendIds.length ? await a.from("leave_weekend_work").select("id, work_on, status").in("id", weekendIds) : null;
  if (("error" in orig && orig.error) || weekendOriginals?.error) return NextResponse.json({ error: "수정 요청의 원본을 불러오지 못했습니다." }, { status: 500 });
  const weekendMap = new Map(weekendOriginals?.data?.map((row) => [row.id, row]));
  const origMap = new Map((orig.data ?? []).map((o) => [String(o.id), o]));
  const uids = [...(negative.data ?? []), ...(bd.data ?? []), ...(sick.data ?? []), ...weekend, ...(ch.data ?? []), ...(congrats.data ?? [])].map((r) => String(r.user_id));
  const names = await nameMap(a, uids);
  const staff = uids.length ? await a.from("leave_staff").select("user_id, dept, position").in("user_id", Array.from(new Set(uids))) : { data: [] as { user_id: string; dept: string | null; position: string | null }[] };
  const who = new Map((staff.data ?? []).map((s) => [String(s.user_id), [s.dept, s.position].filter(Boolean).join(" ")]));
  const person = (id: unknown) => ({ name: names.get(String(id)) ?? "", title: who.get(String(id)) ?? "" });
  return NextResponse.json({
    negative: negativeItems.map((r) => ({ id: r.id, ...person(r.user_id), startOn: r.start_on, endOn: r.end_on, leaveType: r.leave_type, days: r.days, balance: r.balance, reason: "급여 공제 동의" })),
    birthday: (bd.data ?? []).map((r) => ({ id: r.id, ...person(r.user_id), startOn: r.start_on, days: r.days, reason: r.reason ?? "" })),
    sick: (sick.data ?? []).map((r) => ({ id: r.id, ...person(r.user_id), leaveType: r.leave_type, startOn: r.start_on, endOn: r.end_on, days: r.days, reason: r.reason ?? "", hasCert: !!r.cert_path, overLimit: overLimit.has(r.id) })),
    congrats: (congrats.data ?? []).map((r) => ({ id: r.id, ...person(r.user_id), startOn: r.start_on, endOn: r.end_on, days: r.days, reason: congratsReason(r.congrats_kind, r.reason) })),
    ...weekendItems(person),
    changes: (ch.data ?? []).map((c) => {
      if (c.weekend_id) {
        const work = weekendMap.get(c.weekend_id);
        const date = work?.work_on ?? "";
        return { id: c.id, requestId: c.weekend_id, ...person(c.user_id), ...readChangeTarget(c), requestedAt: c.created_at, leaveType: "weekend", originalStatus: work?.status ?? "", startOn: date, endOn: date, days: 0 };
      }
      const o = origMap.get(String(c.request_id));
      return { id: c.id, requestId: c.request_id, ...person(c.user_id), ...readChangeTarget(c), requestedAt: c.created_at, leaveType: o?.leave_type ?? "annual", originalStatus: o?.status ?? "", startOn: o?.start_on ?? "", endOn: o?.end_on ?? "", days: o?.days ?? 0, portion: o?.menstrual_portion ?? (Number(o?.days) === 1 ? "full" : "am") };
    })
  }, { headers });
}

async function approvalBalance(
  admin: Parameters<typeof loadLedger>[0],
  row: { user_id: string; leave_type: string; start_on: string; end_on: string; days: number },
  today: string
) {
  const ledger = await loadLedger(admin, row.user_id, today, {
    approval: { date: row.start_on, endOn: row.end_on, days: Number(row.days), singleUse: row.leave_type === "sick_other" }
  }).catch(() => null);
  return ledger?.approval ?? null;
}

/** 마이너스 신청은 대표가 승인한 뒤에만 잔여와 일정에 반영한다. */
export async function POST(request: NextRequest) {
  const gate = await requireLeaveCeo(request);
  if ("error" in gate) return gate.error;
  const body = await request.json().catch(() => null);
  const id = String(body?.id ?? "");
  const approve = body?.action === "approve";
  const note = typeof body?.note === "string" ? body.note.trim().slice(0, 300) : "";
  if (!/^[0-9a-f-]{36}$/i.test(id) || (!approve && body?.action !== "reject")) {
    return NextResponse.json({ error: "요청이 올바르지 않습니다." }, { status: 400 });
  }
  if (!approve && !note) return NextResponse.json({ error: "반려 사유를 적어 주세요." }, { status: 400 });

  const { admin } = gate;
  const { data: row, error: readError } = await admin.from("leave_requests").select("user_id, leave_type, start_on, end_on, days, negative_consent_at")
    .eq("id", id).in("leave_type", NEGATIVE_TYPES).eq("status", "requested").maybeSingle();
  if (readError) return NextResponse.json({ error: "신청을 확인하지 못했습니다." }, { status: 500 });
  if (!row) return NextResponse.json({ error: "처리할 승인 요청이 없습니다." }, { status: 404 });
  const changedRequest = () => NextResponse.json({ error: "신청 내용이 바뀌었습니다. 다시 확인하세요" }, { status: 409 });
  if (approve) {
    if (body.startOn !== row.start_on || body.endOn !== row.end_on || body.days !== Number(row.days)) return changedRequest();
    if (row.leave_type === "sick_other" && !row.negative_consent_at) {
      return NextResponse.json({ error: "신청할 때 입력한 본인의 급여 공제 동의가 필요합니다." }, { status: 400 });
    }
    const overlap = await findLeaveOverlap(admin, row.user_id, row.start_on, row.end_on, id);
    if (overlap.error) return NextResponse.json({ error: "겹치는 신청을 확인하지 못했습니다." }, { status: 500 });
    if (overlap.data?.length) return NextResponse.json({ error: "날짜가 겹치는 신청이 있습니다." }, { status: 409 });
  }
  const balance = approve ? await approvalBalance(admin, row, kstToday()) : null;
  const status = approve ? "confirmed" : "rejected";
  const { data: changed, error } = await admin.from("leave_requests").update({
    status, decided_by: gate.user.id, decided_at: new Date().toISOString(), decision_note: approve ? null : note
  }).eq("id", id).eq("status", "requested").eq("leave_type", row.leave_type)
    .eq("start_on", row.start_on).eq("end_on", row.end_on).eq("days", row.days).select("id").maybeSingle();
  if (error?.code === "23505") return NextResponse.json({ error: "날짜가 겹치는 신청이 있습니다." }, { status: 409 });
  if (error) return NextResponse.json({ error: "처리 결과를 저장하지 못했습니다." }, { status: 500 });
  if (!changed) return changedRequest();
  if (!approve) {
    const mailSent = await sendLeaveRejectionMail(admin, row.user_id, id, row.leave_type, row.start_on, note).catch(() => false);
    return NextResponse.json({ ok: true, status, mailPreview: isLeaveMailPreview(), mailSent });
  }
  const today = kstToday();
  if (row.start_on < today.slice(0, 4) + "-01-01") await recalcCarryAfter(admin, row.user_id, row.start_on, today);
  const notion = await createNotionEvent(admin, row.user_id, null, row.leave_type, row.start_on, row.end_on, id);
  const mailSent = await mailConfirmed(admin, row.user_id, id, row.leave_type, row.start_on, row.end_on, Number(row.days), false, notion, true, balance);
  return NextResponse.json({ ok: true, status, notion, mailPreview: isLeaveMailPreview(), mailSent });
}
