import { NextRequest } from "next/server";
import { runLeaveMailCron, runPromotion } from "@/lib/leave/mail-cron";

export const runtime = "nodejs";
export const maxDuration = 60;

export function GET(request: NextRequest) {
  return runLeaveMailCron(request, (admin) => runPromotion(admin, request.nextUrl.searchParams.get("mode")));
}
