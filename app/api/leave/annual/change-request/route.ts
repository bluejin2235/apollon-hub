import { NextRequest, NextResponse } from "next/server";
import { requireLeaveUser } from "@/lib/leave/access";
import { isMissingLeaveColumn, kstToday } from "@/lib/leave/ledger-db";
import { notifyCeoChangeRequest } from "@/lib/leave/mail";
import { activeLeaveStatus, activeWeekendStatus, changeRequestUnavailable } from "@/lib/leave/edit";

export const runtime = "nodejs";

/**
 * 지난 휴가 「대표에게 요청」 (시안 11→12). 지난 날짜는 본인이 못 고치므로 대표에게 수정 요청을 남기고 메일로 알린다.
 * 본인의 지난(시작일이 오늘 전) 확정 휴가만 되고, 처리 전 요청은 한 건에 하나만 둔다.
 */
export async function POST(request: NextRequest) {
  const gate = await requireLeaveUser(request);
  if ("error" in gate) return gate.error;
  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }
  const id = String(body.id ?? "");
  if (!/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({ error: "id 형식" }, { status: 400 });

  const reason = typeof body.reason === "string" ? body.reason.trim().slice(0, 300) : "";
  if (!reason) return NextResponse.json({ error: "수정 요청 사유를 적어 주세요." }, { status: 400 });
  const weekend = body.kind === "weekend";
  const target = weekend ? "weekend_id" : "request_id";
  const { data: cur, error: readError } = await gate.admin.from(weekend ? "leave_weekend_work" : "leave_requests")
    .select("*").eq("id", id).eq("user_id", gate.user.id).maybeSingle();
  if (readError) return NextResponse.json({ error: "원본 기록을 확인하지 못했습니다." }, { status: 500 });
  if (!cur || !(weekend ? activeWeekendStatus(cur.status) : activeLeaveStatus(cur.status))) {
    return NextResponse.json({ error: "수정 요청할 기록을 찾지 못했습니다." }, { status: 404 });
  }
  const startOn = weekend ? cur.work_on : cur.start_on;
  if (startOn >= kstToday()) return NextResponse.json({ error: "오늘 이후 기록은 내 연차에서 직접 고칠 수 있습니다." }, { status: 400 });

  const { data: change, error } = await gate.admin.from("leave_change_requests")
    .insert({ [target]: id, user_id: gate.user.id, reason }).select("id").single();
  if (error?.code === "23505") return NextResponse.json({ ok: true, already: true });
  if (changeRequestUnavailable(error) || isMissingLeaveColumn(error, target) || isMissingLeaveColumn(error, "reason")) {
    return NextResponse.json({ error: "수정 요청에 필요한 데이터베이스 변경이 아직 적용되지 않았습니다." }, { status: 409 });
  }
  if (error || !change) return NextResponse.json({ error: "요청을 저장하지 못했습니다." }, { status: 500 });

  const { data: prof } = await gate.admin.from("profiles").select("name").eq("id", gate.user.id).maybeSingle();
  await notifyCeoChangeRequest(gate.admin, String(prof?.name ?? gate.user.email ?? ""), String(change.id),
    weekend ? "weekend" : String(cur.leave_type), startOn, weekend ? startOn : cur.end_on).catch(() => undefined);
  return NextResponse.json({ ok: true });
}
