import { annualPhase, annualRecord } from "@/lib/leave/in-progress-edit";
import { isAnnualKind, kindForHalf, validAnnualChange } from "@/lib/leave/ongoing-change";
import { editLeave } from "@/lib/leave/request-edit";
import { readLeaveBody } from "@/lib/leave/json-body";
import { after, NextRequest, NextResponse } from "next/server";
import { requireLeaveUser } from "@/lib/leave/access";
import { isMissingLeaveColumn, kstToday } from "@/lib/leave/ledger-db";
import { notifyCeoChangeRequest } from "@/lib/leave/mail";
import { canRequestChange, changeRequestUnavailable } from "@/lib/leave/edit";
import { CHANGE_DATE_COLUMNS, changeHalfFor, changeReasonWithDates, validateChangeDates, type ChangeHalf } from "@/lib/leave/change-request";

export const runtime = "nodejs";

/**
 * 본인의 휴가·휴일 근무 수정 요청을 대표 메시지함에 접수한다.
 * 원본 하나에 열린 요청은 한 건만 둔다.
 */
export async function POST(request: NextRequest) {
  const gate = await requireLeaveUser(request);
  if ("error" in gate) return gate.error;
  const body = await readLeaveBody(request);
  if (!body) return NextResponse.json({ error: "요청 본문은 객체여야 합니다." }, { status: 400 });
  const id = String(body.id ?? "");
  if (!/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({ error: "id 형식" }, { status: 400 });

  const reason = typeof body.reason === "string" ? body.reason.trim().slice(0, 300) : "";
  const preview = body.preview === true;
  if (!preview && !reason) return NextResponse.json({ error: "수정 요청 사유를 적어 주세요." }, { status: 400 });
  const weekend = body.kind === "weekend";
  const target = weekend ? "weekend_id" : "request_id";
  const { data: cur, error: readError } = await gate.admin.from(weekend ? "leave_weekend_work" : "leave_requests")
    .select("*").eq("id", id).eq("user_id", gate.user.id).maybeSingle();
  if (readError) return NextResponse.json({ error: "원본 기록을 확인하지 못했습니다." }, { status: 500 });
  if (!cur || !canRequestChange(cur.status, weekend)) {
    return NextResponse.json({ error: "수정 요청할 기록을 찾지 못했습니다." }, { status: 404 });
  }
  const startOn = weekend ? cur.work_on : cur.start_on;
  const today = kstToday();
  const ongoing = !weekend && annualPhase(annualRecord(cur), today) === "ongoing";
  if (!ongoing && (weekend || cur.leave_type !== "birthday_half") && startOn >= today) return NextResponse.json({ error: "오늘 이후 기록은 내 연차에서 직접 고칠 수 있습니다." }, { status: 400 });

  const requestKind = body.requestKind;
  if (requestKind !== undefined && requestKind !== "change" && requestKind !== "cancel") {
    return NextResponse.json({ error: "변경 또는 취소를 선택해 주세요." }, { status: 400 });
  }
  const type = weekend ? "weekend" : String(cur.leave_type);
  const newStartOn = requestKind === "change" ? String(body.newStartOn ?? "") : null;
  const newEndOn = newStartOn ? String(body.newEndOn ?? newStartOn) : null;
  const newHalf = requestKind === "change" ? body.newHalf ?? changeHalfFor(type, cur.menstrual_portion) : null;
  let consentDays = 0;
  if (preview && !ongoing) return NextResponse.json({ error: "진행 중인 연차만 미리 볼 수 있습니다." }, { status: 400 });
  if (ongoing) {
    // 진행 중 연차: 취소 · 종류 바꾸기 · 날짜 · 기간 바꾸기(줄이기 포함)를 요청으로 받는다. 반영은 대표이사 승인 뒤 (12-24 시안)
    if (requestKind === "cancel" && preview) return NextResponse.json({ error: "취소 요청은 미리 볼 내용이 없습니다." }, { status: 400 });
    if (requestKind !== "change" && requestKind !== "cancel") return NextResponse.json({ error: "바꿀 내용을 먼저 고르세요" }, { status: 400 });
    if (!isAnnualKind(type) || (body.kind != null && body.kind !== type)) {
      return NextResponse.json({ error: "연차 · 반차만 이 화면에서 수정 요청할 수 있습니다." }, { status: 400 });
    }
    if (requestKind === "change") {
      if (!newStartOn || !newEndOn || !validAnnualChange(newStartOn, newEndOn, newHalf)) {
        return NextResponse.json({ error: "시작일과 끝나는 날을 확인해 주세요." }, { status: 400 });
      }
      const nextKind = kindForHalf(newHalf, type);
      if (nextKind === type && newStartOn === cur.start_on && newEndOn === cur.end_on) {
        return NextResponse.json({ error: "바꿀 내용을 먼저 고르세요" }, { status: 400 });
      }
      const checked = await editLeave(gate.admin, gate.user, false, id, { leaveType: nextKind, startOn: newStartOn, endOn: newEndOn }, { preview: true, unlocked: true });
      if (preview || !checked.ok) return checked;
      const { negativeDays } = await checked.json();
      if (negativeDays > 0) {
        if (body.negativeConsent !== true || body.expectedNegativeDays !== negativeDays) return NextResponse.json({
          code: "negative_consent_required", negativeDays, error: "급여 공제에 동의해 주세요"
        }, { status: 400 });
        consentDays = negativeDays;
      }
    }
  } else if (requestKind === "change" && (!newStartOn || !newEndOn || !validateChangeDates(type, newStartOn, newEndOn, newHalf, cur.start_on < cur.end_on))) {
    return NextResponse.json({ error: "바꿀 날짜와 사용 시간을 확인해 주세요." }, { status: 400 });
  }
  const base = { [target]: id, user_id: gate.user.id, reason, ...(consentDays ? { negative_consent_days: consentDays } : {}) };
  const insert = (row: Record<string, unknown>) => gate.admin.from("leave_change_requests").insert(row).select("id").single();
  let saved = await insert(requestKind ? { ...base, request_kind: requestKind, new_start_on: newStartOn, new_end_on: newEndOn, new_half: newHalf } : base);
  if (requestKind && isMissingLeaveColumn(saved.error, ...CHANGE_DATE_COLUMNS)) {
    saved = await insert({ ...base, reason: changeReasonWithDates(reason, { requestKind, newStartOn, newEndOn, newHalf: newHalf as ChangeHalf | null }) });
  }
  const { data: change, error } = saved;
  if (error?.code === "23505") return NextResponse.json({ ok: true, already: true });
  if (isMissingLeaveColumn(error, "negative_consent_days")) return NextResponse.json({ error: "공제 동의를 저장할 데이터베이스 변경이 아직 적용되지 않았습니다." }, { status: 409 });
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
