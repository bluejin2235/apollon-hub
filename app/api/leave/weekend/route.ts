import { NextRequest, NextResponse } from "next/server";
import { isLeaveCeo, requireLeaveUser } from "@/lib/leave/access";
import { SV_POSITIONS, isWeekend } from "@/lib/leave/rules";
import { notifyWeekendRequest } from "@/lib/leave/mail";
import { kstToday } from "@/lib/leave/ledger-db";

export const runtime = "nodejs";
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const COLS = "id, user_id, work_on, reason, project, sv_id, status, sv_approved_at, leader_approved_at, hours, work_note, refresh_days, expires_on, created_at";

/** 내 주말근무 + (대표라면) 승인 대기 전체 */
export async function GET(request: NextRequest) {
  const gate = await requireLeaveUser(request);
  if ("error" in gate) return gate.error;
  const cand = await gate.admin.from("leave_staff").select("user_id, position, dept").in("position", SV_POSITIONS);
  const ids = (cand.data ?? []).map((c) => c.user_id as string);
  const names = ids.length ? await gate.admin.from("profiles").select("id, name").in("id", ids) : { data: [] as { id: string; name: string }[] };
  const nameOf = new Map((names.data ?? []).map((p) => [p.id, p.name]));
  const svCandidates = (cand.data ?? []).map((c) => ({ id: c.user_id as string, name: nameOf.get(c.user_id as string) ?? "", position: c.position as string }));
  const mine = await gate.admin.from("leave_weekend_work").select(COLS).eq("user_id", gate.user.id).order("work_on", { ascending: false }).limit(100);
  const forApproval = (await isLeaveCeo(gate.admin, gate.user))
    ? await gate.admin.from("leave_weekend_work").select(COLS).in("status", ["requested", "reported"]).neq("user_id", gate.user.id).order("work_on").limit(100)
    : { data: [] as unknown[] };
  return NextResponse.json({ mine: mine.data ?? [], forApproval: forApproval.data ?? [], svCandidates });
}

/** 휴일 근무 신청: 토·일·법정 공휴일·대체공휴일·전사연휴만. 대표 승인 뒤 근무하고 보고한다. */
export async function POST(request: NextRequest) {
  const gate = await requireLeaveUser(request);
  if ("error" in gate) return gate.error;
  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }
  const workOn = String(body.workOn ?? "");
  const reason = String(body.reason ?? "").trim().slice(0, 300);
  if (!DATE_RE.test(workOn)) return NextResponse.json({ error: "날짜 형식" }, { status: 400 });
  const { data: hol } = await gate.admin.from("leave_holidays").select("holiday_on").eq("holiday_on", workOn).maybeSingle();
  if (!isWeekend(workOn) && !hol) return NextResponse.json({ error: "토·일, 법정 공휴일·대체공휴일, 전사연휴(휴일 표에 등록된 날)에만 신청할 수 있습니다 (취업규칙 43조)." }, { status: 400 });
  if (!reason) return NextResponse.json({ error: "근무 사유를 적어 주세요." }, { status: 400 });
  const project = String(body.project ?? "").trim().slice(0, 80);
  const ceo = await isLeaveCeo(gate.admin, gate.user);
  if (workOn < kstToday() && !ceo) return NextResponse.json({ error: "지난 날짜는 신청할 수 없습니다. 대표에게 요청해 주세요." }, { status: 400 });
  // 대표 본인의 주말근무는 승인 없이 기록만 한다 (인사팀 기본값). 그 밖에는 프로젝트와 SV(대표·이사·팀장)를 고른다.
  let svId: string | null = null;
  if (!ceo) {
    if (!project) return NextResponse.json({ error: "프로젝트를 적어 주세요." }, { status: 400 });
    const chosen = String(body.svId ?? "");
    if (chosen && chosen !== gate.user.id) {
      const { data: c } = await gate.admin.from("leave_staff").select("position").eq("user_id", chosen).maybeSingle();
      if (!c || !SV_POSITIONS.includes(String(c.position))) return NextResponse.json({ error: "SV 는 대표·이사·팀장 중에서 골라 주세요." }, { status: 400 });
      svId = chosen;
    } else if (!chosen) {
      return NextResponse.json({ error: "SV 를 골라 주세요." }, { status: 400 });
    } // 본인이 SV 후보인 경우(본인 선택)는 비워 두면 대표가 대신 승인
  }
  const { data: dup } = await gate.admin
    .from("leave_weekend_work")
    .select("id")
    .eq("user_id", gate.user.id)
    .eq("work_on", workOn)
    .in("status", ["requested", "approved", "reported", "done"])
    .limit(1);
  if (dup && dup.length > 0) return NextResponse.json({ error: "같은 날 이미 신청했습니다." }, { status: 409 });
  const { data, error } = await gate.admin
    .from("leave_weekend_work")
    .insert({
      user_id: gate.user.id,
      work_on: workOn,
      reason,
      project: project || null,
      sv_id: svId,
      ...(ceo ? { status: "approved", sv_approved_at: new Date().toISOString(), leader_approved_at: new Date().toISOString() } : {})
    })
    .select("id")
    .single();
  if (error?.code === "23505") return NextResponse.json({ error: "같은 날 이미 신청했습니다." }, { status: 409 });
  if (error || !data) return NextResponse.json({ error: "저장하지 못했습니다" }, { status: 500 });
  if (!ceo) await notifyWeekendRequest(gate.admin, { id: String(data.id), user_id: gate.user.id, work_on: workOn, project: project || null, sv_id: svId }, reason).catch(() => undefined);
  return NextResponse.json({ ok: true, id: data.id });
}
