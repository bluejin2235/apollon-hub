import type { SupabaseClient } from "@supabase/supabase-js";
import { leaveMailLive, sendLeaveConfirmedMail, sendOwnLeaveStatusMail } from "./mail";
import { getCalendarSink } from "./notion-sink";
import { kstToday, loadLedger, type AnnualRequestApproval } from "./ledger-db";
import { isHealthCheck, LEAVE_TYPE_LABEL, type LeaveType } from "./rules";

export async function createNotionEvent(admin: SupabaseClient, targetId: string, email: string | null | undefined, type: LeaveType, startOn: string, endOn: string, rowId: string): Promise<"created" | "skipped" | "failed"> {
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

/** 확정 또는 접수 내용을 본인에게 안내한다. */
export async function mailConfirmed(admin: SupabaseClient, targetId: string, id: string, type: LeaveType, startOn: string, endOn: string, days: number, edited: boolean, notion: "created" | "skipped" | "failed", minus = false, balance?: AnnualRequestApproval | null): Promise<boolean> {
  if (!leaveMailLive()) return false;
  try {
    // 건강검진 반차는 연차를 빼지 않으므로 잔여 안내 없이 확정만 알린다
    if (type === "congrats" || type === "sick_work" || type === "sick_other" || isHealthCheck(type)) {
      const subject = type === "sick_work" || type === "sick_other" ? "접수" : "확정";
      return await sendOwnLeaveStatusMail(admin, targetId, id, type, startOn, endOn, `${edited ? "수정" : "신청"} ${subject}`);
    }
    if (!(type === "annual" || type === "half_am" || type === "half_pm")) return false;
    const today = kstToday();
    const ledger = balance ? null : await loadLedger(admin, targetId, today).catch(() => null);
    const remainingAfter = ledger?.totalRemaining ?? 0;
    const balanceYear = today.slice(0, 4);
    const daysInBalanceYear = ledger && startOn.slice(0, 4) !== endOn.slice(0, 4)
      ? ledger.uses.filter((use) => use.id === `r:${id}` && use.date.startsWith(balanceYear)).reduce((sum, use) => sum + use.days, 0)
      : days;
    return await sendLeaveConfirmedMail(admin, targetId, { id, type, startOn, endOn, days, remainingAfter, daysInBalanceYear, edited, notion, approvedNegative: minus && !edited, balance, balanceYear });
  } catch {
    return false;
  }
}
