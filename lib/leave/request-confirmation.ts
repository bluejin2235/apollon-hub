import type { SupabaseClient } from "@supabase/supabase-js";
import { leaveMailLive, sendLeaveConfirmedMail } from "./mail";
import { getCalendarSink } from "./notion-sink";
import { kstToday, loadLedger } from "./ledger-db";
import { LEAVE_TYPE_LABEL, type LeaveType } from "./rules";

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

/** 본인 확인 메일 (연차·반차만). 실패해도 신청은 그대로. */
export async function mailConfirmed(admin: SupabaseClient, targetId: string, id: string, type: LeaveType, startOn: string, endOn: string, days: number, edited: boolean, notion: "created" | "skipped" | "failed", minus = false): Promise<void> {
  if (!leaveMailLive()) return;
  if (!(type === "annual" || type === "half_am" || type === "half_pm")) return;
  try {
    const ledger = await loadLedger(admin, targetId, kstToday()).catch(() => null);
    const remainingAfter = ledger?.totalRemaining ?? 0;
    await sendLeaveConfirmedMail(admin, targetId, { id, type, startOn, endOn, days, remainingAfter, edited, notion, minusDays: minus && remainingAfter < 0 ? Math.round(-remainingAfter * 100) / 100 : 0 });
  } catch {
    /* 메일 실패는 신청을 막지 않는다 */
  }
}
