import { NextRequest, NextResponse } from "next/server";
import { requireLeaveCeo } from "@/lib/leave/access";
import { collectLeaveMailTest, hasLeaveMailSender, isLeaveMailPreview } from "@/lib/leave/mail";
import { runPromotion, runRefreshExpiry, runSickCert, runWeekendReport } from "@/lib/leave/mail-cron";

export const runtime = "nodejs";
export const maxDuration = 60;

export async function POST(request: NextRequest) {
  if (!isLeaveMailPreview()) return new NextResponse(null, { status: 404 });
  const gate = await requireLeaveCeo(request);
  if ("error" in gate) return gate.error;

  const jobs = new Map<string, () => Promise<NextResponse>>([
    ["leave-refresh-expiry", () => runRefreshExpiry(gate.admin)],
    ["leave-sick-cert", () => runSickCert(gate.admin)],
    ["leave-weekend-report", () => runWeekendReport(gate.admin)],
    ["leave-promotion", () => runPromotion(gate.admin, null, true)]
  ]);
  const body = await request.json().catch(() => null);
  const job = body?.job;
  if (typeof job !== "string" || (job !== "all" && !jobs.has(job))) {
    return NextResponse.json({ error: "시험할 메일 종류를 선택해 주세요." }, { status: 400 });
  }
  if (!hasLeaveMailSender()) {
    return NextResponse.json({ error: "메일 발송 설정이 없습니다." }, { status: 503 });
  }

  const results = [];
  for (const [id, run] of jobs) {
    if (job !== "all" && job !== id) continue;
    let targets: number | undefined;
    let error: string | undefined;
    const deliveries = await collectLeaveMailTest(async () => {
      try {
        const response = await run();
        const data = await response.json();
        if (typeof data.targets === "number") targets = data.targets;
        if (!response.ok) error = data.error;
      } catch {
        error = "메일 시험 중 오류가 발생했습니다.";
      }
    });
    results.push({ job: id, targets, sent: deliveries.length, deliveries, error });
  }

  return NextResponse.json({ sent: results.reduce((sum, result) => sum + result.sent, 0), results }, {
    headers: { "Cache-Control": "private, no-store" }
  });
}
