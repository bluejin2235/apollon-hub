import { NextRequest, NextResponse } from "next/server";
import { requirePulseUser } from "@/lib/online-pulse/auth";
import { projectAccess } from "@/lib/online-pulse/access";
import { applyTagRequests, loadProjectDetail, loadProjectsFile, mergeCollection } from "@/lib/online-pulse/store";

import { decodePathSegment } from "@/lib/online-pulse/tags";

export const runtime = "nodejs";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(request: NextRequest, ctx: Ctx) {
  const gate = await requirePulseUser(request);
  if ("error" in gate) return gate.error;
  const id = decodePathSegment((await ctx.params).id);
  try {
    const access = await projectAccess(gate, id);
    const report = request.nextUrl.searchParams.has("report");
    if (gate.role !== "admin" && (access ? !access.has(id) : report)) return NextResponse.json({ error: "배정받은 프로젝트만 볼 수 있습니다." }, { status: 403 });
    const list = await loadProjectsFile(gate.admin);
    const { data, source, uploadedAt } = await loadProjectDetail(gate.admin, id, list.source);
    if (!data) return NextResponse.json({ error: "프로젝트를 찾을 수 없습니다." }, { status: 404 });
    const detail = mergeCollection(data, list.data.projects.find((item) => item.id === id));
    const project = source === "live" ? await applyTagRequests(gate.admin, detail) : detail;
    return NextResponse.json({ role: gate.role, source, uploadedAt, project, canEdit: gate.role === "admin" || access?.get(id) === "editor" });
  } catch (err) {
    console.error("[online-pulse/project]", err);
    return NextResponse.json({ error: "프로젝트를 불러오지 못했습니다." }, { status: 500 });
  }
}
