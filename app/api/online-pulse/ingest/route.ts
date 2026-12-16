import { NextRequest, NextResponse } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { Resend } from "resend";
import { requireIngestToken } from "@/lib/online-pulse/auth";
import { cleanDetail, cleanProjectsFile, maskEmail, tableMissing } from "@/lib/online-pulse/store";
import { escapeHtml } from "@/lib/mail/hub-email";
import { isIsoDate } from "@/lib/online-pulse/validate";

export const runtime = "nodejs";

const MAX_BYTES = 6 * 1024 * 1024;
const MAX_ITEMS = 100;
const MAIL_DOMAIN = "@apollonworks.com";
const MAIL_ALLOW = (process.env.ONLINE_PULSE_MAIL_ALLOW ?? "tjlee@apollonworks.com").split(",").map((e) => e.trim().toLowerCase()).filter(Boolean);
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const KEY_RE = /^[\w가-힣:.\-]{1,160}$/;
const ID_RE = /^[A-Za-z0-9가-힣_-]{1,40}$/;
const KINDS = ["end-warn", "closed", "surge"];

type Item = { kind?: string; id?: string; name?: string; payload?: unknown };
type Res = { ok: boolean; error?: string; stale?: boolean; mail?: string };

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

/** 메일 제목·본문은 서버 양식으로만 만든다 (PC 가 보낸 글은 쓰지 않음) */
function daysUntilKst(collectEnd: string | null): number | null {
  const day = collectEnd?.slice(0, 10);
  if (!isIsoDate(day)) return null; // 2027-02-30 같은 없는 날짜는 거부
  const end = Date.parse(day + "T00:00:00Z");
  const today = Date.parse(new Date(Date.now() + 9 * 3600 * 1000).toISOString().slice(0, 10) + "T00:00:00Z");
  return Math.round((end - today) / 86400000);
}

function template(kind: string, name: string, collectEnd: string | null, daysLeft: number | null = null) {
  const end = collectEnd ?? "";
  if (kind === "end-warn") return { subject: `[${name}] 종료 14일 전 알림 — 온라인 반응 수집이 ${daysLeft ?? 14}일 뒤 종료됩니다`, body: `${name} 프로젝트의 수집이 ${end} 에 끝납니다. 연장이 필요하면 허브 > 온라인 반응 > 프로젝트 > 설정에서 끝 날짜를 바꾸세요.` };
  if (kind === "closed") return { subject: `[${name}] 온라인 반응 수집이 종료되었습니다`, body: `${name} 프로젝트의 수집이 종료되었습니다. 결과는 허브 > 온라인 반응에서 볼 수 있습니다.` };
  return { subject: `[${name}] 온라인 반응이 급상승했습니다`, body: `${name} 프로젝트의 온라인 반응이 전날보다 크게 올랐습니다. 허브 > 온라인 반응에서 확인하세요.` };
}

async function lookupProject(admin: SupabaseClient, projectId: string): Promise<{ name: string; collectEnd: string | null } | null> {
  const { data } = await admin.from("online_pulse_snapshots").select("payload").eq("id", "projects").maybeSingle();
  if (!data) return null;
  const p = cleanProjectsFile(data.payload).projects.find((x) => x.id === projectId);
  return p ? { name: p.name, collectEnd: p.collectEnd } : null;
}

async function sendOutbox(admin: SupabaseClient, raw: Record<string, unknown>): Promise<Res> {
  let key = String(raw.key ?? "");
  const projectId = String(raw.projectId ?? "");
  const kind = String(raw.kind ?? "");
  if (!KEY_RE.test(key) || !ID_RE.test(projectId) || !KINDS.includes(kind)) return { ok: false, error: "outbox 형식" };
  const to = (Array.isArray(raw.to) ? raw.to : [])
    .map((e) => String(e).trim().toLowerCase())
    .filter((e) => EMAIL_RE.test(e) && e.endsWith(MAIL_DOMAIN))
    // 승인 전까지는 허용 목록(기본: 블루진 본인)에만 보낸다. 전사 발송 금지. 승인되면 환경변수로 넓힌다.
    .filter((e) => MAIL_ALLOW.includes(e))
    .slice(0, 10);
  if (to.length === 0) return { ok: false, error: "받는 사람 없음(회사 메일 · 허용 목록만 가능)" };
  const proj = await lookupProject(admin, projectId);
  if (!proj) return { ok: false, error: "허브에 없는 프로젝트" };
  if (kind === "closed") return { ok: true, mail: "disabled" };
  // 종료 알림은 실제 종료일이 정확히 14일 뒤(한국 기준)일 때만 보낸다 (연장됐거나 지났거나 종료일 없으면 보내지 않음)
  let daysLeft: number | null = null;
  if (kind === "end-warn") {
    daysLeft = daysUntilKst(proj.collectEnd);
    // 남은 날이 14일 이하가 된 첫 수집 때 한 번만 보낸다 (수집이 하루 빠져도 놓치지 않음). 중복은 아래 보낸 기록으로 막는다.
    if (daysLeft === null || daysLeft < 0 || daysLeft > 14) return { ok: true, mail: "skipped-date" };
    key = `endwarn:${projectId}:${proj.collectEnd!.slice(0, 10)}`; // 프로젝트 + 종료일 당 한 번 (종료일이 연장되면 새로 알림)
  }
  const settings = await admin.from("online_pulse_alert_settings")
    .select("end_warning,surge").eq("project_id", projectId).maybeSingle();
  // 알림 설정 표가 아직 없으면 화면(「저장 준비 후 켜짐」)과 같이 보내지 않는다
  if (settings.error) return tableMissing(settings.error) ? { ok: true, mail: "disabled" } : { ok: false, error: "알림 설정 확인 실패" };
  if (settings.data && !(kind === "end-warn" ? settings.data.end_warning : settings.data.surge)) return { ok: true, mail: "disabled" };
  const { subject, body } = template(kind, proj.name, proj.collectEnd, daysLeft);

  // 먼저 자리를 잡는다(원자적). 이미 보냈거나 보내는 중이면 다시 보내지 않는다.
  const nowIso = new Date().toISOString();
  const ins = await admin.from("online_pulse_outbox_log").insert({ key, project_id: projectId, kind, to_masked: to.map(maskEmail).join(", "), subject, status: "pending", created_at: nowIso });
  if (ins.error) {
    if (ins.error.code !== "23505") return { ok: false, error: "기록 저장 실패" };
    const stale = new Date(Date.now() - 15 * 60 * 1000).toISOString();
    const a = await admin.from("online_pulse_outbox_log").update({ status: "pending", created_at: nowIso, error: null }).eq("key", key).eq("status", "failed").select("key");
    const b = a.data?.length ? a : await admin.from("online_pulse_outbox_log").update({ created_at: nowIso }).eq("key", key).eq("status", "pending").lt("created_at", stale).select("key");
    if (!b.data?.length) {
      const cur = await admin.from("online_pulse_outbox_log").select("status").eq("key", key).maybeSingle();
      return cur.data?.status === "sent" ? { ok: true, mail: "already-sent" } : { ok: false, error: "보내는 중" };
    }
  }

  const resendApiKey = process.env.RESEND_API_KEY;
  const fromEmail = process.env.RESEND_FROM_EMAIL;
  const fail = async (code: string): Promise<Res> => {
    await admin.from("online_pulse_outbox_log").update({ status: "failed", error: code }).eq("key", key);
    return { ok: false, error: code };
  };
  if (!resendApiKey || !fromEmail) return fail("mail_not_configured");
  const html = `<div style="font-family:sans-serif;font-size:14px;color:#333"><p style="font-size:12px;color:#889">온라인 반응(측2)</p><h2 style="margin:4px 0 12px">${escapeHtml(subject)}</h2><p>${escapeHtml(body)}</p></div>`;
  const resend = new Resend(resendApiKey);
  const { error } = await resend.emails.send({ from: fromEmail, to, subject, html }, { idempotencyKey: `op-${key}`.slice(0, 250) });
  if (error) return fail("send_failed");
  const up = await admin.from("online_pulse_outbox_log").update({ status: "sent", error: null, sent_at: new Date().toISOString() }).eq("key", key);
  if (up.error) return { ok: false, error: "보냄 기록 실패" };
  return { ok: true, mail: "sent" };
}

async function saveSnapshot(admin: SupabaseClient, id: string, kind: "projects" | "project", payload: unknown, generatedAt: string): Promise<Res> {
  const { data: cur, error: curError } = await admin.from("online_pulse_snapshots").select("generated_at").eq("id", id).maybeSingle();
  if (curError) return { ok: false, error: "기존 자료 확인 실패 (저장하지 않음)" }; // 조회 실패 시 덮어쓰지 않는다
  const newTime = generatedAt ? new Date(generatedAt).getTime() : NaN;
  const curTime = cur?.generated_at ? new Date(cur.generated_at as string).getTime() : NaN;
  // 이미 시각이 있는 최신 자료를 시각 없는(또는 틀린) 자료로 덮어쓰지 않는다
  if (!Number.isNaN(curTime) && Number.isNaN(newTime)) return { ok: false, error: "생성 시각(generatedAt)이 없거나 잘못되어 저장하지 않았습니다" };
  if (!Number.isNaN(curTime) && curTime > newTime) {
    return { ok: true, stale: true }; // 더 새 데이터가 이미 있음
  }
  const { error } = await admin.from("online_pulse_snapshots").upsert({
    id,
    kind,
    payload,
    generated_at: !Number.isNaN(newTime) ? generatedAt : null,
    uploaded_at: new Date().toISOString()
  });
  return error ? { ok: false, error: "저장 실패" } : { ok: true };
}

async function handleItem(admin: SupabaseClient, item: Item): Promise<Res> {
  const payload = item.payload;
  if (!isObj(payload)) return { ok: false, error: "payload 없음" };

  if (item.kind === "projects") {
    const raw = payload.projects;
    if (!Array.isArray(raw) || raw.some((p) => !isObj(p) || !ID_RE.test(String(p.id ?? "")))) return { ok: false, error: "projects 형식" };
    const clean = cleanProjectsFile(payload);
    const ids = new Set(clean.projects.map((p) => p.id.toLowerCase()));
    if (ids.size !== clean.projects.length) return { ok: false, error: "프로젝트 id 중복" };
    return saveSnapshot(admin, "projects", "projects", clean, clean.generatedAt);
  }
  if (item.kind === "project") {
    const pid = String(payload.id ?? "");
    if (!ID_RE.test(pid) || (item.id && item.id !== pid)) return { ok: false, error: "project id 형식·불일치" };
    const clean = cleanDetail(payload);
    if (!clean) return { ok: false, error: "project 형식" };
    return saveSnapshot(admin, `project:${pid}`, "project", clean, clean.generatedAt ?? "");
  }
  if (item.kind === "outbox") return sendOutbox(admin, payload);
  return { ok: false, error: "kind 는 projects | project | outbox" };
}

/**
 * 회사 PC 수집기가 올린다. Authorization: Bearer ONLINE_PULSE_INGEST_TOKEN
 * 본문: { kind, name, payload } 또는 { items: [...] } (최대 100). 하나라도 실패하면 422 (PC 가 성공으로 오해하지 않게).
 */
export async function POST(request: NextRequest) {
  const gate = requireIngestToken(request);
  if ("error" in gate) return gate.error;

  const text = await request.text();
  if (Buffer.byteLength(text) > MAX_BYTES) return NextResponse.json({ error: "too large" }, { status: 413 });
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }
  if (!isObj(body)) return NextResponse.json({ error: "본문은 객체여야 합니다" }, { status: 400 });
  const items: unknown[] = Array.isArray(body.items) ? body.items : [body];
  if (items.length === 0 || items.length > MAX_ITEMS || items.some((i) => !isObj(i))) {
    return NextResponse.json({ error: "items 형식 (1~100개, 객체)" }, { status: 400 });
  }
  // 같은 묶음에서는 자료(projects·project)를 먼저 저장하고 메일(outbox)은 마지막에 처리한다 (옛 종료일로 메일 오발송 방지)
  const ordered = (items as Item[]).map((it, index) => ({ it, index })).sort((a, b) => Number(a.it.kind === "outbox") - Number(b.it.kind === "outbox") || a.index - b.index);
  const results: Res[] = new Array(items.length);
  let dataFailed = false;
  for (const { it, index } of ordered) {
    // 같은 묶음에서 자료 저장이 실패했으면 옛 종료일로 메일이 나가지 않게 메일은 보내지 않는다
    results[index] = it.kind === "outbox" && dataFailed ? { ok: false, error: "같은 묶음의 자료 저장 실패로 메일을 보내지 않음" } : await handleItem(gate.admin, it);
    if (it.kind !== "outbox" && !results[index].ok) dataFailed = true;
  }
  const failed = results.filter((r) => !r.ok).length;
  return NextResponse.json({ ok: failed === 0, count: results.length, failed, results }, { status: failed ? 422 : 200 });
}
