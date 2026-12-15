import { NextRequest, NextResponse } from "next/server";
import { requirePulseUser } from "@/lib/online-pulse/auth";
import { legacyCollection, loadOutbox, loadProjectDetails, loadProjectsFile, mergeCollection } from "@/lib/online-pulse/store";

import { collectionDataDay } from "@/lib/online-pulse/period";

export const runtime = "nodejs";

/** 관리 화면 데이터: 관리자만 (서버에서 검사) */
export async function GET(request: NextRequest) {
  const gate = await requirePulseUser(request, { adminOnly: true });
  if ("error" in gate) return gate.error;
  try {
    const list = await loadProjectsFile(gate.admin);

    const requestsQuery = gate.admin
      .from("online_pulse_requests")
      .select("id, kind, project_id, status, error, requested_by_name, requested_at, applied_at")
      .order("requested_at", { ascending: false })
      .limit(30);
    const [outbox, { data: reqs, error }, details] = await Promise.all([
      loadOutbox(gate.admin, list.source),
      requestsQuery,
      loadProjectDetails(gate.admin, list.data.projects, list.source)
    ]);
    const projects = list.data.projects.map((project) => {
      const snapshot = details.get(project.id);
      if (!snapshot) return project;
      const detail = mergeCollection(snapshot, project);
      const collection = legacyCollection(detail);
      const recentFailures = detail.recentFailures?.map((failure) => ({
        ...failure,
        dataDate: collectionDataDay(detail, failure.channel, failure.date ?? detail.lastFailedAt ?? "", failure.dataDate),
        inferred: failure.inferred || failure.dataDate === undefined
      }));
      return {
        ...project,
        collection: collection.map((state) => ({
          ...state,
          lastFailureDataDate: collectionDataDay(detail, state.channel, state.lastFailure ?? "", state.lastFailureDataDate),
          inferred: state.inferred || state.lastFailureDataDate === undefined
        })),
        recentFailures
      };
    });
    const requests = error ? [] : reqs ?? [];
    return NextResponse.json({
      source: list.source,
      uploadedAt: list.uploadedAt,
      generatedAt: list.data.generatedAt,
      projects,
      outbox: outbox.items,
      requestsUnavailable: Boolean(error),
      requests
    });
  } catch (err) {
    console.error("[online-pulse/admin]", err);
    return NextResponse.json({ error: "관리 자료를 불러오지 못했습니다." }, { status: 500 });
  }
}
