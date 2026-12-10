import type { SupabaseClient } from "@supabase/supabase-js";
import { Resend } from "resend";
import { buildHubEmailShell, EMAIL_HEADER_DIGEST, escapeHtml } from "@/lib/mail/hub-email";
import { LEAVE_DEFAULT_PREVIEW_EMAILS } from "./preview";

/**
 * 연차대장 메일. 연차대장이 오픈 전이라 환경 변수 LEAVE_MAIL_LIVE=1 로 켜기 전에는 보내지 않는다 (실수로 직원에게 나가는 것 방지).
 * 보내는 수단은 허브에 이미 쓰는 Resend (RESEND_API_KEY · RESEND_FROM_EMAIL).
 */
export const leaveMailLive = (): boolean => process.env.LEAVE_MAIL_LIVE === "1" && !!process.env.RESEND_API_KEY && !!process.env.RESEND_FROM_EMAIL;

export async function sendLeaveMail(to: string, subject: string, title: string, subtitle: string, bodyHtml: string, ctaPath: string, ctaLabel: string): Promise<boolean> {
  if (!leaveMailLive() || !to) return false;
  const base = (process.env.NEXT_PUBLIC_SITE_URL ?? "").replace(/\/$/, "");
  const html = buildHubEmailShell({ headerBg: EMAIL_HEADER_DIGEST, headerLabel: "연차대장", title, subtitle, bodyHtml, cta: { href: `${base}${ctaPath}`, label: ctaLabel } });
  const { error } = await new Resend(process.env.RESEND_API_KEY as string).emails.send({ from: process.env.RESEND_FROM_EMAIL as string, to, subject, html });
  return !error;
}

/** 본인이 병가 증명서를 올리면 대표에게 알린다. */
export async function notifyCeoCertUploaded(admin: SupabaseClient, ownerEmail: string, startOn: string, endOn: string): Promise<void> {
  if (!leaveMailLive()) return;
  const { data: ceo } = await admin.from("leave_staff").select("user_id").eq("position", "대표").limit(1).maybeSingle();
  let to = LEAVE_DEFAULT_PREVIEW_EMAILS[0] ?? "";
  if (ceo?.user_id) {
    const { data: p } = await admin.from("profiles").select("email").eq("id", ceo.user_id as string).maybeSingle();
    if (p?.email) to = String(p.email);
  }
  await sendLeaveMail(
    to,
    "[연차대장] 병가 증명서가 올라왔습니다",
    "병가 증명서가 올라왔습니다",
    `${escapeHtml(ownerEmail)} 님이 ${escapeHtml(startOn)}${endOn !== startOn ? ` ~ ${escapeHtml(endOn)}` : ""} 병가의 증명서를 올렸습니다`,
    `<p style="font-size:14px;line-height:1.7;color:#5A5353;margin:0;">증명서를 확인하고 대면 상담한 뒤 최종 승인해 주세요.</p>`,
    "/leave/admin",
    "병가 승인하러 가기"
  );
}
