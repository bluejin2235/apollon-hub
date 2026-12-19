import { createHash, createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { readChangeTarget } from "./change-request";

export const NEGATIVE_TYPES = ["annual", "half_am", "half_pm", "sick_other"] as const;
export type MailKind = "negative" | "change" | "birthday" | "pre" | "first" | "final";
type Row = Record<string, unknown>;
type Action = { kind: MailKind; id: string; actor: string; version: string };
type Ticket = Action & { nonce: string; expires: number };
const table = "leave_mail_action_tokens";
const lifetime = 7 * 86400000;
const secret = () => process.env.LEAVE_MAIL_ACTION_SECRET?.trim();

function signature(payload: string, key: string) {
  return createHmac("sha256", key).update("leave:" + process.env.VERCEL_ENV + ":" + payload).digest("base64url");
}

export function signAction(action: Action, now = Date.now()) {
  const key = secret();
  if (!key) return null;
  const payload = Buffer.from(JSON.stringify({ ...action, nonce: randomUUID(), expires: now + lifetime })).toString("base64url");
  return payload + "." + signature(payload, key);
}

export function verifyAction(token: string, now = Date.now()): Ticket | null {
  const key = secret();
  if (!key || token.length > 1500 || !/^[\w-]+\.[\w-]{43}$/.test(token)) return null;
  const [payload, mac] = token.split(".");
  if (!timingSafeEqual(Buffer.from(signature(payload, key)), Buffer.from(mac))) return null;
  try {
    const ticket: Ticket = JSON.parse(Buffer.from(payload, "base64url").toString());
    return ticket.expires > now && ticket.expires <= now + lifetime ? ticket : null;
  } catch {
    return null;
  }
}

function fingerprint(...rows: Row[]) {
  return createHash("sha256").update(JSON.stringify(rows.map(row => Object.keys(row).sort().map(k => [k, row[k]])))).digest("hex");
}

export function matchesApproval(version: string | undefined, ...rows: Row[]) {
  return version === undefined || (rows.every(Boolean) && version === fingerprint(...rows));
}

export async function approvalRecord(admin: SupabaseClient, kind: MailKind, id: string) {
  const weekend = kind === "pre" || kind === "first" || kind === "final";
  const source = weekend ? "leave_weekend_work" : kind === "change" ? "leave_change_requests" : "leave_requests";
  const { data: row, error } = await admin.from(source).select("*").eq("id", id).maybeSingle();
  if (error || !row) return null;
  const status = kind === "change" ? "open" : kind === "first" || kind === "final" ? "reported" : "requested";
  if (row.status !== status) return null;
  if (kind === "birthday" && row.leave_type !== "birthday_half") return null;
  if (kind === "negative" && !NEGATIVE_TYPES.includes(row.leave_type)) return null;
  if (status === "reported" && (row.hours == null || (row.recognized_hours != null && Number(row.hours) !== Number(row.recognized_hours)))) return null;
  if (kind !== "change") return { row, original: row, version: fingerprint(row) };
  const target = readChangeTarget(row);
  if (!target.requestKind || (target.requestKind === "change" && !target.newStartOn)) return null;
  const { data: original } = await admin.from(row.weekend_id ? "leave_weekend_work" : "leave_requests")
    .select("*").eq("id", row.weekend_id ?? row.request_id).eq("user_id", row.user_id).maybeSingle();
  if (!original) return null;
  return { row, original, version: fingerprint(row, original) };
}

export async function approvalLink(admin: SupabaseClient, kind: MailKind, id: string, actor?: string, expected?: Row, original?: Row) {
  if (!secret() || !actor) return undefined;
  try {
    const { error } = await admin.from(table).select("nonce").limit(1);
    if (error) return undefined;
    const record = await approvalRecord(admin, kind, id);
    if (!record || (expected && Object.entries(expected).some(([key, value]) => record.row[key] !== value)) ||
        (original && fingerprint(original) !== fingerprint(record.original))) return undefined;
    const token = signAction({ kind, id, actor, version: record.version });
    return token ? "/api/leave/mail-action?token=" + token : undefined;
  } catch {
    return undefined;
  }
}

// 기본 키 충돌 시 동시에 들어온 두 번째 요청은 승인 함수에 도달하지 않는다.
export async function consumeAction(admin: SupabaseClient, ticket: Ticket) {
  if (ticket.expires <= Date.now()) return false;
  const { error } = await admin.from(table).insert({
    nonce: ticket.nonce, approver_id: ticket.actor, target_id: ticket.id, action_kind: ticket.kind
  });
  return !error;
}

/** 선점한 요청만 실패 시 기록을 지운다. 성공한 기록은 그대로 유지한다. */
export async function runClaimedAction(admin: SupabaseClient, ticket: Ticket, decide: () => Promise<Response>) {
  if (!await consumeAction(admin, ticket)) return null;
  let approved = false;
  try {
    const response = await decide();
    const result = await response.json();
    approved = response.ok && result.ok === true && !result.already;
    return { approved, error: result.error };
  } finally {
    if (!approved) {
      const { error } = await admin.from(table).delete().eq("nonce", ticket.nonce);
      if (error) throw new Error("승인 링크를 복구하지 못했습니다.");
    }
  }
}
