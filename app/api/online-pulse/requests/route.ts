import { NextRequest, NextResponse } from "next/server";
import { isIngestToken, requireIngestToken, requirePulseUser } from "@/lib/online-pulse/auth";
import { canEditProject } from "@/lib/online-pulse/access";
import { loadProjectsFile } from "@/lib/online-pulse/store";
import { isIsoDate, parseCreateProject } from "@/lib/online-pulse/validate";

export const runtime = "nodejs";

/**
 * 프로젝트 만들기 · 종료일 바꾸기 요청 저장 — 관리자만 (서버 검사).
 * 허브는 요청 행만 저장하고, 회사 PC 수집기가 가져가 반영한 뒤 「반영 완료」로 바꾼다.
 */
export async function POST(request: NextRequest) {
  const gate = await requirePulseUser(request);
  if ("error" in gate) return gate.error;

  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "요청 형식을 확인해 주세요." }, { status: 400 });
  }

  const projectId = typeof body?.projectId === "string" ? body.projectId.trim() : "";
  if (gate.role !== "admin") {
    const allowed = body?.kind === "change_end" && await canEditProject(gate, projectId).catch(() => false);
    if (!allowed) return NextResponse.json({ error: "프로젝트를 변경할 권한이 없습니다." }, { status: 403 });
  }
  if (!body || typeof body !== "object") return NextResponse.json({ error: "요청 형식을 확인해 주세요." }, { status: 400 });

  const list = await loadProjectsFile(gate.admin);
  const taken = new Set(list.data.projects.map((p) => p.id));

  if (body.kind === "create_project") {
    if (list.source !== "live") return NextResponse.json({ error: "예시(견본) 데이터에서는 요청을 저장하지 않습니다." }, { status: 409 });
    const parsed = parseCreateProject(
      (body.project ?? {}) as Record<string, unknown>,
      gate.user.email ?? null,
      taken
    );
    if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });
    // 이미 대기 중인 같은 id 요청 방지
    const { data: dup } = await gate.admin
      .from("online_pulse_requests")
      .select("id")
      .eq("project_id", parsed.value.id)
      .eq("status", "pending")
      .limit(1);
    if (dup && dup.length > 0) {
      return NextResponse.json({ error: "같은 프로젝트의 요청이 이미 반영 대기 중입니다." }, { status: 409 });
    }
    const { data, error } = await gate.admin
      .from("online_pulse_requests")
      .insert({
        kind: "create_project",
        project_id: parsed.value.id,
        payload: parsed.value,
        requested_by: gate.user.id,
        requested_by_name: gate.displayName
      })
      .select("id, status")
      .single();
    if (error?.code === "23505") return NextResponse.json({ error: "같은 프로젝트의 요청이 이미 반영 대기 중입니다." }, { status: 409 });
    if (error) {
      console.error("[online-pulse/requests] insert", error);
      return NextResponse.json({ error: "요청을 저장하지 못했습니다 (표가 아직 없을 수 있습니다)." }, { status: 503 });
    }
    return NextResponse.json({ ok: true, request: data });
  }

  if (body.kind === "change_end") {
    if (list.source !== "live") return NextResponse.json({ error: "예시(견본) 데이터에서는 요청을 저장하지 않습니다." }, { status: 409 });
    const project = list.data.projects.find((p) => p.id === projectId);
    if (!project) return NextResponse.json({ error: "없는 프로젝트입니다." }, { status: 404 });
    if (project.readOnly || project.status === "참고") {
      return NextResponse.json({ error: "참고(읽기 전용) 프로젝트는 바꿀 수 없습니다." }, { status: 403 });
    }
    const collectEnd = body.collectEnd;
    if (!isIsoDate(collectEnd)) return NextResponse.json({ error: "끝 날짜 형식이 맞지 않습니다." }, { status: 400 });
    if (project.collectStart && collectEnd <= project.collectStart) {
      return NextResponse.json({ error: "수집 끝은 수집 시작보다 뒤여야 합니다." }, { status: 400 });
    }
    // 연장: 기존 종료일(없으면 오늘)보다 뒤인 날짜만. 지난 날짜로는 바꿀 수 없다.
    const todayKst = new Date(Date.now() + 9 * 3600 * 1000).toISOString().slice(0, 10);
    if (collectEnd <= todayKst || (project.collectEnd && collectEnd <= project.collectEnd.slice(0, 10))) {
      return NextResponse.json({ error: "끝 날짜는 지금 종료일과 오늘보다 뒤여야 합니다." }, { status: 400 });
    }
    // 아직 반영 전인 같은 프로젝트의 종료일 요청이 있으면 새로 받지 않는다 (순서가 꼬여 종료일이 줄어드는 것 방지)
    const pend = await gate.admin.from("online_pulse_requests").select("id").eq("project_id", projectId).eq("kind", "change_end").eq("status", "pending").limit(1);
    if (pend.data && pend.data.length > 0) return NextResponse.json({ error: "이미 반영 대기 중인 종료일 변경 요청이 있습니다. 반영된 뒤에 다시 요청해 주세요." }, { status: 409 });
    const { data, error } = await gate.admin
      .from("online_pulse_requests")
      .insert({
        kind: "change_end",
        project_id: projectId,
        payload: { collectEnd },
        requested_by: gate.user.id,
        requested_by_name: gate.displayName
      })
      .select("id, status")
      .single();
    if (error) {
      console.error("[online-pulse/requests] insert", error);
      return NextResponse.json({ error: "요청을 저장하지 못했습니다." }, { status: 503 });
    }
    return NextResponse.json({ ok: true, request: data });
  }

  return NextResponse.json({ error: "요청 종류를 확인해 주세요." }, { status: 400 });
}

/** 한 프로젝트의 요청 상태 (반영 대기 → 완료/실패 표시용) — 관리자만 */
export async function GET(request: NextRequest) {
  // 회사 PC 수집기: Bearer 수집 토큰 → 반영 대기 요청을 가져간다 (허브→PC 연결 없음)
  if (isIngestToken(request)) {
    const ing = requireIngestToken(request);
    if ("error" in ing) return ing.error;
    const { data, error } = await ing.admin
      .from("online_pulse_requests")
      .select("id, kind, project_id, payload, requested_at")
      .eq("status", "pending")
      .order("requested_at", { ascending: true })
      .limit(50);
    if (error) return NextResponse.json({ error: "load failed" }, { status: 500 });
    const requests = (data ?? []).map((r) =>
      r.kind === "create_project"
        ? { id: r.id, type: "create", project: r.payload }
        : { id: r.id, type: "update_end", projectId: r.project_id, collectEnd: (r.payload as { collectEnd?: string })?.collectEnd }
    );
    return NextResponse.json({ requests });
  }
  const gate = await requirePulseUser(request, { adminOnly: true });
  if ("error" in gate) return gate.error;
  const projectId = request.nextUrl.searchParams.get("projectId");
  let q = gate.admin
    .from("online_pulse_requests")
    .select("id, kind, project_id, status, error, requested_at, applied_at, payload")
    .order("requested_at", { ascending: false })
    .limit(20);
  if (projectId) q = q.eq("project_id", projectId);
  const { data, error } = await q;
  if (error) return NextResponse.json({ requests: [] });
  return NextResponse.json({ requests: data ?? [] });
}
