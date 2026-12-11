import { NextRequest, NextResponse } from "next/server";
import { requirePulseUser } from "@/lib/online-pulse/auth";
import { projectAccess } from "@/lib/online-pulse/access";
import { loadBaselineWords, loadProjectsFile } from "@/lib/online-pulse/store";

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
    const baselineWords = request.nextUrl.searchParams.has("baselineWords")
      ? await loadBaselineWords(gate.admin, data.projects, source).catch((error: unknown) => {
          console.error("[online-pulse/baseline-words]", error);
          return undefined;
        })
      : undefined;
    const words = request.nextUrl.searchParams.has("baselineWords")
      ? [...new Set([...(data.baselineWords ?? []), ...(baselineWords ?? [])])]
      : undefined;
    return NextResponse.json({ ...data, baselineWords: words, role: gate.role, source, uploadedAt });
  } catch (err) {
    console.error("[online-pulse/projects]", err);
    return NextResponse.json({ error: "프로젝트를 불러오지 못했습니다." }, { status: 500 });
  }
}
