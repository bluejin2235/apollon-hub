import { NextRequest, NextResponse } from "next/server";
import { requirePulseUser } from "@/lib/online-pulse/auth";
import { loadProjectDetail, loadProjectsFile } from "@/lib/online-pulse/store";

export const runtime = "nodejs";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(request: NextRequest, ctx: Ctx) {
  const gate = await requirePulseUser(request);
  if ("error" in gate) return gate.error;
  const { id } = await ctx.params;
  try {
    const list = await loadProjectsFile(gate.admin);
    const { data, source, uploadedAt } = await loadProjectDetail(gate.admin, id, list.source);
    if (!data) return NextResponse.json({ error: "not found" }, { status: 404 });
    return NextResponse.json({ role: gate.role, source, uploadedAt, project: data });
  } catch (err) {
    console.error("[online-pulse/project]", err);
    return NextResponse.json({ error: "load failed" }, { status: 500 });
  }
}
