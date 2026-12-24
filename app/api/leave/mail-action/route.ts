import { getServiceSupabase } from "@/lib/auth/get-api-user";
import { checkLeaveAccess, isLeaveCeo } from "@/lib/leave/access";
import { approvalRecord, runClaimedAction, verifyAction } from "@/lib/leave/mail-action";
import { readChangeTarget, CHANGE_HALF_LABEL } from "@/lib/leave/change-request";
import { decideBirthday } from "@/lib/leave/decideBirthday";
import { decideNegative } from "@/lib/leave/decideNegative";
import { decideChange } from "@/lib/leave/decideChange";
import { decideWeekend } from "@/lib/leave/decideWeekend";
import { canReviewWeekend, loadWeekendApprovals } from "@/lib/leave/weekend-approver";
import { KIND_MAIL } from "@/lib/leave/mail";
import { escapeHtml } from "@/lib/mail/hub-email";

export const runtime = "nodejs";

function page(title: string, detail = "", token?: string, status = 200) {
  return new Response(`<!doctype html><html lang="ko"><meta charset="utf-8">
    <meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(title)}</title>
    <style>body{background:#f6f6fa;color:#242438;font:16px/1.7 sans-serif;padding:16px}
    main{max-width:460px;margin:12vh auto;background:white;border-radius:16px;border-top:5px solid #5942cb;padding:24px}
    h1{font-size:22px}p{white-space:pre-line;overflow-wrap:anywhere}button{width:100%;border:0;border-radius:9px;color:white;background:#5942cb;padding:15px;font:bold 16px sans-serif;cursor:pointer}</style>
    <main>아폴론 허브 / 연차대장<h1>${escapeHtml(title)}</h1><p>${escapeHtml(detail)}</p>
    ${token ? `<form method="post" action="/api/leave/mail-action"><input type="hidden" name="token" value="${escapeHtml(token)}"><button name="confirm" value="approve">승인합니다</button></form>` : ""}</main></html>`,
    { status, headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "private, no-store",
      "Referrer-Policy": "no-referrer", "X-Robots-Tag": "noindex, nofollow",
      "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'" } });
}

const denied = () => page("승인할 수 없습니다", "이미 처리되었거나 변경된 건입니다. 허브에서 확인해 주세요.", undefined, 409);

async function handle(token: string, submit: boolean) {
  try {
    const ticket = verifyAction(token);
    if (!ticket) return page("유효하지 않거나 만료된 링크입니다", "허브에서 확인해 주세요.", undefined, 400);
    const admin = getServiceSupabase();
    if (!admin) return denied();
    const { id, actor, kind, version } = ticket;
    const [used, record, account] = await Promise.all([
      admin.from("leave_mail_action_tokens").select("nonce").eq("nonce", ticket.nonce).maybeSingle(),
      approvalRecord(admin, kind, id), admin.auth.admin.getUserById(actor)
    ]);
    const user = account.data.user;
    if (used.error || used.data || !record || record.version !== version || !user || user.id !== actor || user.is_anonymous ||
        (user.banned_until && Date.parse(user.banned_until) > Date.now())) return denied();
    const weekend = kind === "pre" || kind === "first" || kind === "final";
    const gate = await checkLeaveAccess(admin, user, weekend ? "weekend-review" : "ceo", true);
    if ("error" in gate) return denied();
    const ceo = await isLeaveCeo(admin, user);
    const { row, original } = record;
    if (weekend) {
      const approval = (await loadWeekendApprovals(admin, [row], ceo ? actor : undefined)).get(id);
      if (!approval || approval.stage !== kind || !canReviewWeekend(approval, actor, ceo)) return denied();
    } else if (!ceo) return denied();
    const target = readChangeTarget(row);
    if (!submit) {
      const { data: owner } = await admin.from("profiles").select("name").eq("id", row.user_id).maybeSingle();
      const title = { negative: "마이너스 연차", change: "수정 요청", birthday: "생일 반차", pre: "휴일 근무 사전 신청", first: "휴일 근무 보고 1차", final: "휴일 근무 보고 최종" }[kind];
      const period = (a: string, b?: string | null) => b && a !== b ? a + " ~ " + b : a;
      const detail = [owner?.name, KIND_MAIL[original.leave_type], period(original.work_on ?? original.start_on, original.end_on),
        original.days != null ? original.days + "일" : original.project,
        kind === "change" ? target.requestKind === "cancel" ? "→ 기록 취소" : "→ " + period(target.newStartOn ?? "", target.newEndOn) + (target.newHalf ? " " + CHANGE_HALF_LABEL[target.newHalf] : "") : "",
        kind === "change" && Number(row.negative_consent_days) > 0 ? "추가 마이너스 연차 " + Number(row.negative_consent_days) + "일 · 직원 급여 공제 동의함 (승인하면 마이너스 확정)" : "",
        kind === "first" || kind === "final" ? "보고 시간 그대로 승인 · " + row.hours + "시간" : ""];
      return page(title + " 승인 확인", detail.filter(Boolean).join("\n"), token);
    }
    const result = await runClaimedAction(admin, ticket, () => kind === "change" ? decideChange(gate, { id, result: target.requestKind === "cancel" ? "cancelled" : "changed" }, version)
      : kind === "birthday" ? decideBirthday(gate, { id, action: "approve" }, version)
      : kind === "negative" ? decideNegative(gate, { id, action: "approve", startOn: row.start_on, endOn: row.end_on, days: Number(row.days) }, version)
      : decideWeekend(gate, id, { action: kind === "pre" ? "approve" : kind === "first" ? "approve_first_report" : "approve_report" }, version));
    if (!result) return denied();
    if (!result.approved) return page("승인할 수 없습니다", (result.error || "이미 처리된 건입니다.") + " 허브에서 확인해 주세요.", undefined, 409);
    return page("승인했습니다", "이 창을 닫으셔도 됩니다.");
  } catch {
    return page("처리 상태를 확인하지 못했습니다", "허브에서 확인해 주세요.", undefined, 503);
  }
}

export function GET(request: Request) {
  return handle(new URL(request.url).searchParams.get("token") ?? "", false);
}

export async function POST(request: Request) {
  const form = await request.formData().catch(() => null);
  if (form?.get("confirm") !== "approve") return denied();
  return handle(String(form.get("token") ?? ""), true);
}
