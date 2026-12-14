import { after, NextRequest, NextResponse } from "next/server";
import { requireLeaveUser } from "@/lib/leave/access";
import { isMissingLeaveColumn, kstToday } from "@/lib/leave/ledger-db";
import { notifyCeoChangeRequest } from "@/lib/leave/mail";
import { activeLeaveStatus, activeWeekendStatus, changeRequestUnavailable } from "@/lib/leave/edit";
import { CHANGE_DATE_COLUMNS, changeHalfFor, changeReasonWithDates, validateChangeDates, type ChangeHalf } from "@/lib/leave/change-request";

export const runtime = "nodejs";

/**
 * 본인의 휴가·휴일 근무 수정 요청을 대표 메시지함에 접수한다.
 * 원본 하나에 열린 요청은 한 건만 둔다.
 */
export async function POST(request: NextRequest) {
  const gate = await requireLeaveUser(request);
  if ("error" in gate) return gate.error;
  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "요청 본문이 올바르지 않습니다." }, { status: 400 });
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
  if ((weekend || cur.leave_type !== "birthday_half") && startOn >= kstToday()) return NextResponse.json({ error: "오늘 이후 기록은 내 연차에서 직접 고칠 수 있습니다." }, { status: 400 });

  const requestKind = body.requestKind;
  if (requestKind !== undefined && requestKind !== "change" && requestKind !== "cancel") {
    return NextResponse.json({ error: "변경 또는 취소를 선택해 주세요." }, { status: 400 });
  }
  const type = weekend ? "weekend" : String(cur.leave_type);
  const newStartOn = requestKind === "change" ? String(body.newStartOn ?? "") : null;
  const newEndOn = newStartOn ? String(body.newEndOn ?? newStartOn) : null;
  const newHalf = requestKind === "change" ? body.newHalf ?? changeHalfFor(type, cur.menstrual_portion) : null;
  if (requestKind === "change" && (!newStartOn || !newEndOn || !validateChangeDates(type, newStartOn, newEndOn, newHalf))) {
    return NextResponse.json({ error: "바꿀 날짜와 사용 시간을 확인해 주세요." }, { status: 400 });
  }
  const base = { [target]: id, user_id: gate.user.id, reason };
  const insert = (row: Record<string, unknown>) => gate.admin.from("leave_change_requests").insert(row).select("id").single();
  let saved = await insert(requestKind ? { ...base, request_kind: requestKind, new_start_on: newStartOn, new_end_on: newEndOn, new_half: newHalf } : base);
  if (requestKind && isMissingLeaveColumn(saved.error, ...CHANGE_DATE_COLUMNS)) {
    saved = await insert({ ...base, reason: changeReasonWithDates(reason, { requestKind, newStartOn, newEndOn, newHalf: newHalf as ChangeHalf | null }) });
  }
  const { data: change, error } = saved;
  if (error?.code === "23505") return NextResponse.json({ ok: true, already: true });
  if (changeRequestUnavailable(error) || isMissingLeaveColumn(error, target) || isMissingLeaveColumn(error, "reason")) {
    return NextResponse.json({ error: "수정 요청에 필요한 데이터베이스 변경이 아직 적용되지 않았습니다." }, { status: 409 });
  }
  if (error || !change) return NextResponse.json({ error: "요청을 저장하지 못했습니다." }, { status: 500 });

  after(async () => {
    const { data: prof } = await gate.admin.from("profiles").select("name").eq("id", gate.user.id).maybeSingle();
    await notifyCeoChangeRequest(gate.admin, String(prof?.name ?? gate.user.email ?? ""), String(change.id),
      weekend ? "weekend" : String(cur.leave_type), startOn, weekend ? startOn : cur.end_on);
  });
  return NextResponse.json({ ok: true });
}
