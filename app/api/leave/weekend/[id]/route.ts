import { readLeaveBody } from "@/lib/leave/json-body";
import { decideWeekend, weekendActions } from "@/lib/leave/decideWeekend";
import { NextRequest, NextResponse } from "next/server";
import { requireLeaveUser } from "@/lib/leave/access";
export const runtime = "nodejs";
type Ctx = { params: Promise<{ id: string }> };

export async function POST(request: NextRequest, ctx: Ctx) {
  const { id } = await ctx.params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({ error: "id 형식" }, { status: 400 });
  const body = await readLeaveBody(request);
  if (!body) return NextResponse.json({ error: "요청 본문은 객체여야 합니다." }, { status: 400 });
  const { review } = weekendActions(body);
  const gate = await requireLeaveUser(request, review ? "weekend-review" : undefined);
  if ("error" in gate) return gate.error;
  return decideWeekend(gate, id, body);
}
