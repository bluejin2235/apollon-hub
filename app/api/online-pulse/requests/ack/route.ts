import { NextRequest, NextResponse } from "next/server";
import { requireIngestToken } from "@/lib/online-pulse/auth";

export const runtime = "nodejs";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** 회사 PC 가 반영 결과를 알린다: { id, status: "ok" | "rejected", reason? } (Bearer 수집 토큰) */
export async function POST(request: NextRequest) {
  const gate = requireIngestToken(request);
  if ("error" in gate) return gate.error;
  const text = await request.text();
  if (text.length > 4000) return NextResponse.json({ error: "too large" }, { status: 413 });
  let body: { id?: unknown; status?: unknown; reason?: unknown };
  try {
    body = JSON.parse(text);
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }
  if (!body || typeof body !== "object") return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  const id = String(body.id ?? "");
  if (!UUID_RE.test(id)) return NextResponse.json({ error: "id 형식" }, { status: 400 });
  if (body.status !== "ok" && body.status !== "rejected") return NextResponse.json({ error: "status 는 ok | rejected" }, { status: 400 });
  const ok = body.status === "ok";
  const { data, error } = await gate.admin
    .from("online_pulse_requests")
    .update({
      status: ok ? "applied" : "failed",
      error: ok ? null : String(body.reason ?? "rejected").replace(/[^\p{L}\p{N} _.,:/()\-]/gu, "").slice(0, 200),
      applied_at: new Date().toISOString()
    })
    .eq("id", id)
    .eq("status", "pending")
    .select("id");
  if (error) return NextResponse.json({ error: "update failed" }, { status: 500 });
  if (!data || data.length === 0) {
    const cur = await gate.admin.from("online_pulse_requests").select("status").eq("id", id).maybeSingle();
    if (!cur.data) return NextResponse.json({ error: "없는 요청" }, { status: 404 });
    const same = (cur.data.status === "applied") === ok;
    return same ? NextResponse.json({ ok: true, already: true }) : NextResponse.json({ error: "이미 다른 결과로 처리됨" }, { status: 409 });
  }
  return NextResponse.json({ ok: true });
}
