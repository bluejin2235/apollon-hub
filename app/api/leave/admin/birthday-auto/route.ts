import { createHash } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { requireLeaveCeo } from "@/lib/leave/access";
import { executeAutoBirthdays, previewAutoBirthdays } from "@/lib/leave/birthday-auto";
import { kstToday } from "@/lib/leave/ledger-db";

export const runtime = "nodejs";
export const maxDuration = 60;

export async function POST(request: NextRequest) {
  const gate = await requireLeaveCeo(request);
  if ("error" in gate) return gate.error;
  const body = await request.json().catch(() => null);
  if (body?.action !== "preview" && body?.action !== "execute") {
    return NextResponse.json({ error: "미리보기 또는 등록을 선택해 주세요." }, { status: 400 });
  }
  const asOf = kstToday();
  try {
    const plans = await previewAutoBirthdays(gate.admin, asOf);
    const token = createHash("sha256").update(JSON.stringify([gate.user.id, asOf, plans])).digest("hex");
    if (body.action === "execute") {
      if (body.token !== token || !plans.length) {
        return NextResponse.json({ error: "등록 대상이 바뀌었습니다. 미리보기를 다시 확인해 주세요." }, { status: 409 });
      }
      return NextResponse.json(await executeAutoBirthdays(gate.admin, plans, asOf));
    }
    const names = new Map<string, string>();
    for (let i = 0; i < plans.length; i += 100) {
      const { data, error } = await gate.admin.from("profiles").select("id, name").in("id", plans.slice(i, i + 100).map((plan) => plan.userId));
      if (error) throw error;
      for (const row of data) if (row.name) names.set(row.id, row.name);
    }
    const rows = plans.map(({ userId, startOn, eventOn }) => ({ userId, startOn, eventOn, name: names.get(userId) ?? "이름 미등록" }));
    return NextResponse.json({ count: rows.length, rows, token }, { headers: { "Cache-Control": "private, no-store" } });
  } catch {
    return NextResponse.json({ error: "생일 반차 자동 등록 대상을 확인하지 못했습니다." }, { status: 500 });
  }
}
