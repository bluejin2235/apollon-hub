import { NextRequest, NextResponse } from "next/server";
import { requirePulseUser } from "@/lib/online-pulse/auth";
import { loadOutbox, loadProjectsFile } from "@/lib/online-pulse/store";

export const runtime = "nodejs";

/** 관리 화면 데이터: 관리자만 (서버에서 검사) */
export async function GET(request: NextRequest) {
  const gate = await requirePulseUser(request, { adminOnly: true });
  if ("error" in gate) return gate.error;
  try {
    const list = await loadProjectsFile(gate.admin);
    const outbox = await loadOutbox(gate.admin, list.source);
    const { data: reqs, error } = await gate.admin
      .from("online_pulse_requests")
      .select("id, kind, project_id, status, error, requested_by_name, requested_at, applied_at")
      .order("requested_at", { ascending: false })
      .limit(30);
    const requests = error ? [] : reqs ?? [];
    return NextResponse.json({
      source: list.source,
      uploadedAt: list.uploadedAt,
      generatedAt: list.data.generatedAt,
      projects: list.data.projects,
      outbox: outbox.items,
      requestsUnavailable: Boolean(error),
      requests
    });
  } catch (err) {
    console.error("[online-pulse/admin]", err);
    return NextResponse.json({ error: "load failed" }, { status: 500 });
  }
}
