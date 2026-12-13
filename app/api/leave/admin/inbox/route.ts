import { NextRequest, NextResponse } from "next/server";
import { requireLeaveCeo } from "@/lib/leave/access";
import { isMissingLeaveColumn, loadLeaveProjectLabels } from "@/lib/leave/ledger-db";
import { changeRequestUnavailable } from "@/lib/leave/edit";
import { accumulatedSickDays, exceedsSickYearLimit, loadSickYear } from "@/lib/leave/sick-limit";
import { nameMap } from "@/lib/leave/names";
import { congratsReason } from "@/lib/leave/congrats";

export const runtime = "nodejs";

/** 대표 승인함: 대표가 처리할 일을 한 번에 모은다 (생일 예외 · 병가 최종 · 휴일 근무 사전/보고 · 지난 휴가 수정 요청). */
export async function GET(request: NextRequest) {
  const gate = await requireLeaveCeo(request);
  if ("error" in gate) return gate.error;
  const a = gate.admin;
  const id = request.nextUrl.searchParams.get("id");
  if (id) {
    if (!/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({ item: null });
    const tab = request.nextUrl.searchParams.get("tab");
    const headers = { "Cache-Control": "private, no-store" };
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
        status: row.result ?? row.status, reason: row.reason, note: row.result_note
      });
    }
    if (tab === "weekendRequest" || tab === "weekendReport") {
      const { data: row, error } = await a.from("leave_weekend_work")
        .select("*")
        .eq("id", id).maybeSingle();
      if (error) return failed();
      if (!row) return empty();
      const projectFor = await loadLeaveProjectLabels(a, [row]);
      const report = tab === "weekendReport";
      return detail(row.user_id, {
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
  if (request.nextUrl.searchParams.get("scope") === "count") {
    const counts = await Promise.all([
      a.from("leave_requests").select("id", { count: "exact", head: true }).eq("leave_type", "birthday_half").eq("status", "requested"),
      a.from("leave_requests").select("id", { count: "exact", head: true }).in("leave_type", ["sick_work", "sick_other"]).eq("status", "confirmed").is("sick_approved_at", null),
      a.from("leave_weekend_work").select("id", { count: "exact", head: true }).in("status", ["requested", "reported"]),
      a.from("leave_change_requests").select("id", { count: "exact", head: true }).eq("status", "open")
    ]);
    if (counts.some(({ error }, i) => error && (i !== 3 || !changeRequestUnavailable(error)))) {
      return NextResponse.json({ error: "승인함 건수를 불러오지 못했습니다." }, { status: 500 });
    }
    return NextResponse.json({ count: counts.reduce((total, row) => total + (row.count ?? 0), 0) }, {
      headers: { "Cache-Control": "private, no-store" }
    });
  }
  const [bd, sick, wk, ch, congrats] = await Promise.all([
    a.from("leave_requests").select("id, user_id, start_on, end_on, days, reason, created_at").eq("leave_type", "birthday_half").eq("status", "requested").order("created_at"),
    a.from("leave_requests").select("id, user_id, leave_type, start_on, end_on, days, reason, cert_path, cert_uploaded_at").in("leave_type", ["sick_work", "sick_other"]).eq("status", "confirmed").is("sick_approved_at", null).order("start_on"),
    a.from("leave_weekend_work").select("*").in("status", ["requested", "reported"]).order("work_on"),
    a.from("leave_change_requests").select("*").eq("status", "open").order("created_at"),
    a.from("leave_requests").select("id, user_id, start_on, end_on, days, reason, congrats_kind").eq("leave_type", "congrats").eq("status", "confirmed").order("start_on", { ascending: false })
  ]);
  if (congrats.error) {
    return NextResponse.json({ error: "경조 연차 내역을 불러오지 못했습니다." }, { status: 500 });
  }
  if (wk.error) return NextResponse.json({ error: "휴일근무 내역을 불러오지 못했습니다." }, { status: 500 });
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
  const projectFor = await loadLeaveProjectLabels(a, wk.data ?? []);
  const reqIds = (ch.data ?? []).flatMap((c) => c.request_id ? [String(c.request_id)] : []);
  const weekendIds = (ch.data ?? []).flatMap((c) => c.weekend_id ? [String(c.weekend_id)] : []);
  const orig = reqIds.length ? await a.from("leave_requests").select("id, leave_type, start_on, end_on, days").in("id", reqIds) : { data: [] as { id: string; leave_type: string; start_on: string; end_on: string; days: number }[] };
  const weekendOriginals = weekendIds.length ? await a.from("leave_weekend_work").select("id, work_on").in("id", weekendIds) : null;
  if (("error" in orig && orig.error) || weekendOriginals?.error) return NextResponse.json({ error: "수정 요청의 원본을 불러오지 못했습니다." }, { status: 500 });
  const weekendDates = new Map(weekendOriginals?.data?.map((row) => [row.id, row.work_on]));
  const origMap = new Map((orig.data ?? []).map((o) => [String(o.id), o]));
  const uids = [...(bd.data ?? []), ...(sick.data ?? []), ...(wk.data ?? []), ...(ch.data ?? []), ...(congrats.data ?? [])].map((r) => String(r.user_id));
  const names = await nameMap(a, uids);
  const staff = uids.length ? await a.from("leave_staff").select("user_id, dept, position").in("user_id", Array.from(new Set(uids))) : { data: [] as { user_id: string; dept: string | null; position: string | null }[] };
  const who = new Map((staff.data ?? []).map((s) => [String(s.user_id), [s.dept, s.position].filter(Boolean).join(" ")]));
  const person = (id: unknown) => ({ name: names.get(String(id)) ?? "", title: who.get(String(id)) ?? "" });
  return NextResponse.json({
    birthday: (bd.data ?? []).map((r) => ({ id: r.id, ...person(r.user_id), startOn: r.start_on, days: r.days, reason: r.reason ?? "" })),
    sick: (sick.data ?? []).map((r) => ({ id: r.id, ...person(r.user_id), leaveType: r.leave_type, startOn: r.start_on, endOn: r.end_on, days: r.days, reason: r.reason ?? "", hasCert: !!r.cert_path, overLimit: overLimit.has(r.id) })),
    congrats: (congrats.data ?? []).map((r) => ({ id: r.id, ...person(r.user_id), startOn: r.start_on, endOn: r.end_on, days: r.days, reason: congratsReason(r.congrats_kind, r.reason) })),
    weekendRequest: (wk.data ?? []).filter((r) => r.status === "requested").map((r) => ({ id: r.id, ...person(r.user_id), workOn: r.work_on, project: projectFor(r) ?? "", reason: r.reason ?? "" })),
    weekendReport: (wk.data ?? []).filter((r) => r.status === "reported").map((r) => ({ id: r.id, ...person(r.user_id), workOn: r.work_on, project: projectFor(r) ?? "", hours: r.hours, note: r.work_note ?? "", workPlace: r.work_place ?? null, refreshDays: r.refresh_days, expiresOn: r.expires_on })),
    changes: (ch.data ?? []).map((c) => {
      if (c.weekend_id) {
        const date = weekendDates.get(c.weekend_id) ?? "";
        return { id: c.id, requestId: c.weekend_id, ...person(c.user_id), reason: c.reason ?? "", requestedAt: c.created_at, leaveType: "weekend", startOn: date, endOn: date, days: 0 };
      }
      const o = origMap.get(String(c.request_id));
      return { id: c.id, requestId: c.request_id, ...person(c.user_id), reason: c.reason ?? "", requestedAt: c.created_at, leaveType: o?.leave_type ?? "annual", startOn: o?.start_on ?? "", endOn: o?.end_on ?? "", days: o?.days ?? 0 };
    })
  });
}
