import { NextRequest, NextResponse } from "next/server";
import { requireLeaveCeo } from "@/lib/leave/access";
import { nameMap } from "@/lib/leave/names";

export const runtime = "nodejs";

/** 대표 승인함: 대표가 처리할 일을 한 번에 모은다 (생일 예외 · 병가 최종 · 휴일 근무 사전/보고 · 지난 휴가 수정 요청). */
export async function GET(request: NextRequest) {
  const gate = await requireLeaveCeo(request);
  if ("error" in gate) return gate.error;
  const a = gate.admin;
  const [bd, sick, wk, ch] = await Promise.all([
    a.from("leave_requests").select("id, user_id, start_on, end_on, days, reason, created_at").eq("leave_type", "birthday_half").eq("status", "requested").order("created_at"),
    a.from("leave_requests").select("id, user_id, leave_type, start_on, end_on, days, reason, cert_path, cert_uploaded_at").in("leave_type", ["sick_work", "sick_other"]).eq("status", "confirmed").is("sick_approved_at", null).order("start_on"),
    a.from("leave_weekend_work").select("id, user_id, work_on, reason, project, sv_id, status, hours, work_note, refresh_days, expires_on").in("status", ["requested", "reported"]).order("work_on"),
    a.from("leave_change_requests").select("id, request_id, user_id, reason, created_at").eq("status", "open").order("created_at")
  ]);
  const reqIds = (ch.data ?? []).map((c) => String(c.request_id));
  const orig = reqIds.length ? await a.from("leave_requests").select("id, leave_type, start_on, end_on, days").in("id", reqIds) : { data: [] as { id: string; leave_type: string; start_on: string; end_on: string; days: number }[] };
  const origMap = new Map((orig.data ?? []).map((o) => [String(o.id), o]));
  const uids = [...(bd.data ?? []), ...(sick.data ?? []), ...(wk.data ?? []), ...(ch.data ?? [])].map((r) => String(r.user_id));
  const names = await nameMap(a, uids);
  const staff = uids.length ? await a.from("leave_staff").select("user_id, dept, position").in("user_id", Array.from(new Set(uids))) : { data: [] as { user_id: string; dept: string | null; position: string | null }[] };
  const who = new Map((staff.data ?? []).map((s) => [String(s.user_id), [s.dept, s.position].filter(Boolean).join(" ")]));
  const person = (id: unknown) => ({ name: names.get(String(id)) ?? "", title: who.get(String(id)) ?? "" });
  return NextResponse.json({
    birthday: (bd.data ?? []).map((r) => ({ id: r.id, ...person(r.user_id), startOn: r.start_on, days: r.days, reason: r.reason ?? "" })),
    sick: (sick.data ?? []).map((r) => ({ id: r.id, ...person(r.user_id), leaveType: r.leave_type, startOn: r.start_on, endOn: r.end_on, days: r.days, reason: r.reason ?? "", hasCert: !!r.cert_path })),
    weekendRequest: (wk.data ?? []).filter((r) => r.status === "requested").map((r) => ({ id: r.id, ...person(r.user_id), workOn: r.work_on, project: r.project ?? "", reason: r.reason ?? "" })),
    weekendReport: (wk.data ?? []).filter((r) => r.status === "reported").map((r) => ({ id: r.id, ...person(r.user_id), workOn: r.work_on, project: r.project ?? "", hours: r.hours, note: r.work_note ?? "", refreshDays: r.refresh_days, expiresOn: r.expires_on })),
    changes: (ch.data ?? []).map((c) => {
      const o = origMap.get(String(c.request_id));
      return { id: c.id, requestId: c.request_id, ...person(c.user_id), reason: c.reason ?? "", requestedAt: c.created_at, leaveType: o?.leave_type ?? "annual", startOn: o?.start_on ?? "", endOn: o?.end_on ?? "", days: o?.days ?? 0 };
    })
  });
}
