import { NextRequest, NextResponse } from "next/server";
import { requirePulseUser } from "@/lib/online-pulse/auth";
import { loadBaselineWords, loadProjectsFile } from "@/lib/online-pulse/store";

export const runtime = "nodejs";

/** 목록·홈·비교용. 열람자·관리자 모두 가능 (서버가 역할을 알려 줌) */
export async function GET(request: NextRequest) {
  const gate = await requirePulseUser(request);
  if ("error" in gate) return gate.error;
  try {
    const { data, source, uploadedAt } = await loadProjectsFile(gate.admin);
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
    return NextResponse.json({ error: "load failed" }, { status: 500 });
  }
}
