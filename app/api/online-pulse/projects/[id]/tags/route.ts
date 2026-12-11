import { randomUUID } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { isIngestToken, requireIngestToken, requirePulseUser } from "@/lib/online-pulse/auth";
import { canEditProject } from "@/lib/online-pulse/access";
import { loadProjectDetail, loadProjectsFile, tagRequestPrefix } from "@/lib/online-pulse/store";
import { decodePathSegment, projectTags, tagName, TRIAL_CHANNELS, type TagRequest, type TrialCounts } from "@/lib/online-pulse/tags";

export const runtime = "nodejs";

type Context = { params: Promise<{ id: string }> };
const key = (id: string, tag: string) => tagRequestPrefix(id) + tag;
const error = (message: string, status: number) => NextResponse.json({ error: message }, { status });
const unavailable = () => error("태그 요청 저장소에 연결하지 못했습니다.", 503);

async function tagGate(request: NextRequest, collector: boolean) {
  if (collector) {
    const gate = requireIngestToken(request);
    return "error" in gate ? gate : { admin: gate.admin, actor: null };
  }
  const gate = await requirePulseUser(request);
  return "error" in gate ? gate : { admin: gate.admin, actor: gate };
}

export async function GET(request: NextRequest, { params }: Context) {
  const collector = isIngestToken(request);
  const gate = await tagGate(request, collector);
  if ("error" in gate) return gate.error;
  const id = decodePathSegment((await params).id);
  if (gate.actor) {
    const allowed = await canEditProject(gate.actor, id).catch(() => null);
    if (allowed === null) return unavailable();
    if (!allowed) return error("태그를 관리할 권한이 없습니다.", 403);
  }
  const table = () => gate.admin.from("online_pulse_snapshots");
  const pattern = tagRequestPrefix(id) + "%";
  const requests = () => table().select("payload").like("id", pattern);
  const query = collector ? requests().in("payload->>phase", ["pending", "enabling", "deleting"]) : requests();
  const { data, error: failure } = await query.order("uploaded_at").limit(1000);
  if (failure) return unavailable();
  const tags = data.map(({ payload }) => payload);
  if (!collector) return NextResponse.json({ tags });

  const { data: completed, error: completedError } = await table().select("payload, uploaded_at").like("id", pattern)
    .in("payload->>phase", ["enabled", "deleted"])
    .order("uploaded_at", { ascending: false }).order("id").limit(1000);
  if (completedError) return unavailable();
  const completedTags = completed.map(({ payload, uploaded_at }) => {
    const { tag, phase, revision } = payload as TagRequest;
    return { tag, phase, revision, completedAt: new Date(uploaded_at).toISOString() };
  });
  return NextResponse.json({ tags, completedTags });
}

export async function POST(request: NextRequest, { params }: Context) {
  const collector = isIngestToken(request);
  const gate = await tagGate(request, collector);
  if ("error" in gate) return gate.error;
  const id = decodePathSegment((await params).id);
  if (gate.actor) {
    const allowed = await canEditProject(gate.actor, id).catch(() => null);
    if (allowed === null) return unavailable();
    if (!allowed) return error("태그를 관리할 권한이 없습니다.", 403);
  }
  const body = await request.json().catch(() => null);
  const tag = typeof body?.tag === "string" ? tagName(body.tag) : "";
  if (!tag || tag.length > 40 || (body.action === "request" && /[\p{C}\s#\/\\]/u.test(tag))) {
    return error("태그 이름을 확인해 주세요. 공백 없이 40자까지 입력할 수 있습니다.", 400);
  }

  const table = () => gate.admin.from("online_pulse_snapshots");
  const rowId = key(id, tag);
  const { data, error: readError } = await table().select("payload").eq("id", rowId).maybeSingle();
  if (readError) return unavailable();
  const current = data?.payload as TagRequest | undefined;
  const now = new Date().toISOString();
  let next: Omit<TagRequest, "revision">;

  if (collector) {
    if (!current || current.revision !== body.revision) return error("이미 처리했거나 바뀐 요청입니다.", 409);
    if (current.phase === "pending" && body.action === "result") {
      const counts: TrialCounts = {};
      for (const channel of TRIAL_CHANNELS) {
        const count: unknown = body.counts?.[channel];
        if (typeof count === "number" && Number.isSafeInteger(count) && count >= 0) counts[channel] = count;
      }
      next = { ...current, phase: Object.keys(counts).length ? "checked" : "failed", counts, checkedAt: now };
    } else if (current.phase === "enabling" && body.action === "applied") {
      next = { ...current, phase: "enabled" };
    } else if (current.phase === "deleting" && body.action === "applied") {
      next = { ...current, phase: "deleted" };
    } else {
      return error("요청 상태를 확인해 주세요.", 409);
    }
  } else {
    try {
      const list = await loadProjectsFile(gate.admin);
      const { data: project, source } = await loadProjectDetail(gate.admin, id, list.source);
      if (!project) return error("프로젝트를 찾을 수 없습니다.", 404);
      if (source === "sample" || project.readOnly || project.status === "참고") return error("읽기 전용 프로젝트입니다.", 403);
      const exists = projectTags(project).includes(tag);
      if (body.action !== "request" && body.revision !== current?.revision) return error("요청 상태가 바뀌었습니다.", 409);
      if (body.action === "request" && (!current || current.phase === "deleted" || current.phase === "failed") && !exists) {
        next = { tag, phase: "pending", requestedAt: now };
      } else if (body.action === "enable" && current?.phase === "checked") {
        next = { ...current, phase: "enabling" };
      } else if (body.action === "delete" && (current?.phase === "enabled" || current?.phase === "enabling" || (!current && exists))) {
        next = { tag, phase: "deleting", requestedAt: now };
      } else {
        return error("이미 등록된 태그이거나 요청 상태가 바뀌었습니다.", 409);
      }
    } catch {
      return unavailable();
    }
  }

  const payload: TagRequest = { ...next, revision: randomUUID() };
  const result = current
    ? await table().update({ payload, uploaded_at: now }).eq("id", rowId).eq("payload->>revision", current.revision).select("id").maybeSingle()
    : await table().insert({ id: rowId, kind: "project", payload }).select("id").single();
  if (result.error?.code === "23505" || (!result.error && !result.data)) return error("요청 상태가 바뀌었습니다.", 409);
  if (result.error) return unavailable();
  return NextResponse.json({ tag: payload });
}
