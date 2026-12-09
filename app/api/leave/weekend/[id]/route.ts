import { NextRequest, NextResponse } from "next/server";
import { isLeaveCeo, requireLeaveUser } from "@/lib/leave/access";
import { getCalendarSink } from "@/lib/leave/notion-sink";
import { kstToday } from "@/lib/leave/ledger-db";
import { bothApproved, canApproveSeat, completeWeekend, type Seat } from "@/lib/leave/rules";

export const runtime = "nodejs";
type Ctx = { params: Promise<{ id: string }> };

/**
 * 주말근무 한 건 처리. body.action:
 *  approve_sv | approve_leader — SV·조직장(신청자가 그 자리 본인이면 대표) 승인. 둘 다 되면 approved.
 *  reject — 승인 권한자 중 하나가 거절 · cancel — 신청자 본인 취소(근무 전)
 *  complete — 신청자가 근무 뒤 시간·내용을 기록 (approved 일 때만) → 리프레시 지급 → 노션 일정
 */
export async function POST(request: NextRequest, ctx: Ctx) {
  const gate = await requireLeaveUser(request);
  if ("error" in gate) return gate.error;
  const { id } = await ctx.params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({ error: "id 형식" }, { status: 400 });
  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }
  const action = String(body.action ?? "");
  const admin = gate.admin;
  const { data: w } = await admin.from("leave_weekend_work").select("*").eq("id", id).maybeSingle();
  if (!w) return NextResponse.json({ error: "없는 신청" }, { status: 404 });
  const me = gate.user.id;
  const now = new Date().toISOString();

  if (action === "approve_sv" || action === "approve_leader" || action === "reject") {
    if (w.status !== "requested") return NextResponse.json({ error: "승인 대기 상태가 아닙니다" }, { status: 409 });
    const { data: staff } = await admin.from("leave_staff").select("leader_id").eq("user_id", w.user_id).maybeSingle();
    // SV 는 프로젝트마다 다르므로 신청 건에 신청자가 고른 사람, 조직장은 직원별 고정
    const line = { svId: (w.sv_id as string | null) ?? null, leaderId: (staff?.leader_id as string | null) ?? null };
    const ceo = await isLeaveCeo(gate.admin, gate.user);
    const ok = (s: Seat) => canApproveSeat(s, w.user_id as string, me, ceo, line);
    if (action === "reject") {
      if (!ok("sv") && !ok("leader")) return NextResponse.json({ error: "승인 권한이 없습니다" }, { status: 403 });
      await admin.from("leave_weekend_work").update({ status: "rejected" }).eq("id", id).eq("status", "requested");
      return NextResponse.json({ ok: true, status: "rejected" });
    }
    const seat: Seat = action === "approve_sv" ? "sv" : "leader";
    if (!ok(seat)) return NextResponse.json({ error: "이 자리를 승인할 권한이 없습니다" }, { status: 403 });
    const patch = seat === "sv" ? { sv_approved_by: me, sv_approved_at: now } : { leader_approved_by: me, leader_approved_at: now };
    const merged = {
      sv_approved_at: seat === "sv" ? now : (w.sv_approved_at as string | null),
      leader_approved_at: seat === "leader" ? now : (w.leader_approved_at as string | null)
    };
    const status = bothApproved(merged) ? "approved" : "requested";
    const { error } = await admin.from("leave_weekend_work").update({ ...patch, status }).eq("id", id).eq("status", "requested");
    if (error) return NextResponse.json({ error: "저장하지 못했습니다" }, { status: 500 });
    // 두 승인이 동시에 들어와 서로의 승인 시각을 못 본 경우를 바로잡는다: 다시 읽어 둘 다 찼으면 승인됨으로
    const { data: fresh } = await admin.from("leave_weekend_work").select("sv_approved_at, leader_approved_at, status").eq("id", id).maybeSingle();
    if (fresh && fresh.status === "requested" && bothApproved(fresh as { sv_approved_at: string | null; leader_approved_at: string | null })) {
      await admin.from("leave_weekend_work").update({ status: "approved" }).eq("id", id).eq("status", "requested");
      return NextResponse.json({ ok: true, status: "approved" });
    }
    return NextResponse.json({ ok: true, status });
  }

  if (w.user_id !== me) return NextResponse.json({ error: "본인 신청만 처리할 수 있습니다" }, { status: 403 });

  if (action === "cancel") {
    if (w.status !== "requested" && w.status !== "approved") return NextResponse.json({ error: "취소할 수 없는 상태" }, { status: 409 });
    await admin.from("leave_weekend_work").update({ status: "cancelled" }).eq("id", id).in("status", ["requested", "approved"]);
    return NextResponse.json({ ok: true, status: "cancelled" });
  }

  if (action === "complete") {
    if (w.status !== "approved") return NextResponse.json({ error: "SV·조직장 승인이 끝난 건만 기록할 수 있습니다" }, { status: 409 });
    if (String(w.work_on) > kstToday()) return NextResponse.json({ error: "근무일이 지난 뒤에 기록할 수 있습니다" }, { status: 409 });
    const hours = Number(body.hours);
    const note = String(body.note ?? "").trim().slice(0, 500);
    if (!note) return NextResponse.json({ error: "근무 내용을 적어 주세요" }, { status: 400 });
    const r = completeWeekend(String(w.work_on), hours);
    if (!r) return NextResponse.json({ error: "근무 시간이 올바르지 않습니다 (휴식 제외, 0~24)" }, { status: 400 });
    const { data: up, error } = await admin
      .from("leave_weekend_work")
      .update({ status: "done", hours, work_note: note, refresh_days: r.refreshDays, expires_on: r.expiresOn })
      .eq("id", id)
      .eq("status", "approved")
      .select("id");
    if (error || !up || up.length === 0) return NextResponse.json({ error: "저장하지 못했습니다" }, { status: 500 });
    let notion: "created" | "skipped" | "failed" = "skipped";
    if (r.refreshDays > 0) {
      try {
        const name = String(gate.user.user_metadata?.name ?? gate.user.email?.split("@")[0] ?? "");
        const page = await getCalendarSink().create({ title: `${name} 주말근무`, start: String(w.work_on), leaveType: "weekend_work" });
        await admin.from("leave_weekend_work").update({ notion_page_id: page.pageId }).eq("id", id);
        notion = "created";
      } catch {
        notion = "failed";
      }
    }
    return NextResponse.json({ ok: true, status: "done", refreshDays: r.refreshDays, expiresOn: r.expiresOn, notion });
  }
  return NextResponse.json({ error: "action 이 올바르지 않습니다" }, { status: 400 });
}
