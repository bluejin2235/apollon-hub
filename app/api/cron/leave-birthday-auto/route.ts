import { NextRequest, NextResponse } from "next/server";
import { getServiceSupabase } from "@/lib/auth/get-api-user";
import { executeAutoBirthdays, previewAutoBirthdays } from "@/lib/leave/birthday-auto";
import { kstToday } from "@/lib/leave/ledger-db";

export const runtime = "nodejs";
export const maxDuration = 60;

export async function GET(request: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "예약 실행 권한이 없습니다." }, { status: 401 });
  }
  const admin = getServiceSupabase();
  if (!admin) return NextResponse.json({ error: "등록 서비스에 연결하지 못했습니다." }, { status: 500 });
  try {
    const asOf = kstToday();
    const { created, skipped, overlap, failed } = await executeAutoBirthdays(admin, await previewAutoBirthdays(admin, asOf), asOf);
    return NextResponse.json({ created, skipped, overlap, failed }, { status: failed ? 500 : 200 });
  } catch {
    return NextResponse.json({ error: "자동 등록 대상을 확인하지 못했습니다." }, { status: 500 });
  }
}
