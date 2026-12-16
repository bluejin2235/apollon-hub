import { NextRequest, NextResponse } from "next/server";
import { requirePulseUser } from "@/lib/online-pulse/auth";
import { projectAccess } from "@/lib/online-pulse/access";
import { legacyCollection, loadProjectDetails, loadProjectsFile } from "@/lib/online-pulse/store";

import { addDays, baselineWeek, collectionDataDay, tagInterest, todayInSeoul, weekEnding } from "@/lib/online-pulse/period";

export const runtime = "nodejs";

/** 목록·홈·비교용. 열람자·관리자 모두 가능 (서버가 역할을 알려 줌) */
export async function GET(request: NextRequest) {
  const gate = await requirePulseUser(request);
  if ("error" in gate) return gate.error;
  try {
    const list = await loadProjectsFile(gate.admin);
    const { source, uploadedAt } = list;
    const data = { ...list.data };
    const access = await projectAccess(gate);
    if (access) {
      data.projects = data.projects.filter(({ id }) => access.has(id));
      data.baselineWords = undefined;
      const active = data.projects.filter(({ status }) => status === "수집 중" || status === "곧 종료");
      const ratios = active.flatMap(({ ratioToBaseline }) => ratioToBaseline.value === null ? [] : [ratioToBaseline.value]);
      data.card = { runningProjects: active.length, endingSoon: active.filter(({ status }) => status === "곧 종료").length, topRatio: ratios.length ? Math.max(...ratios) : null };
    }
    if (request.nextUrl.searchParams.has("baselineWords")) {
      const details = await loadProjectDetails(gate.admin, data.projects, source).catch((error: unknown) => {
        console.error("[online-pulse/project-cards]", error);
        return undefined;
      });
      const ordered = data.projects.flatMap(({ id }) => details?.get(id) ?? []);
      const words = [...new Set([...(data.baselineWords ?? []), ...ordered.flatMap((detail) => {
        const word = detail?.monthlyReport?.baselineWord?.trim();
        return word ? [word] : [];
      })])];
      const dates = weekEnding(addDays(todayInSeoul(), -1));
      data.baselineWords = words;
      data.baselineCards = Object.fromEntries(words.map((word) => {
        for (const detail of ordered) {
          const week = baselineWeek(detail, word);
          if (week.value !== undefined) return [word, { projectId: detail.id, ...week }];
        }
        return [word, { dates }];
      }));
      data.projects = data.projects.map((project) => {
        const detail = details?.get(project.id);
        const collection = project.collection?.length ? project.collection : detail ? legacyCollection(detail) : [];
        return {
          ...project,
          collection: collection.map((state) => ({
            ...state,
            lastFailureDataDate: collectionDataDay(detail ?? project, state.channel, state.lastFailure ?? "", state.lastFailureDataDate)
          })),
          interestCalculation: detail ? tagInterest(detail, "") : undefined
        };
      });
    } else {
      data.baselineWords = undefined;
    }
    const canExtend = ({ readOnly, status }: { readOnly?: boolean; status: string }) => source === "live" && !readOnly && status !== "참고";
    const editableProjectIds = gate.role === "admin"
      ? data.projects.filter(canExtend).map(({ id }) => id)
      : [...(access?.entries() ?? [])].filter(([, role]) => role === "editor").map(([id]) => id)
        .filter((id) => data.projects.some((project) => project.id === id && canExtend(project)));
    return NextResponse.json({ ...data, editableProjectIds, reportAccessReady: gate.role === "admin" || access !== null, role: gate.role, source, uploadedAt });
  } catch (err) {
    console.error("[online-pulse/projects]", err);
    return NextResponse.json({ error: "프로젝트를 불러오지 못했습니다." }, { status: 500 });
  }
}
