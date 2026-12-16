import { NextRequest, NextResponse } from "next/server";
import { isActiveStaff, kstToday } from "@/lib/leave/staff-status";
import { cleanText, jsonError, logAdminChange, requireActor } from "@/lib/org/server";

export const dynamic = "force-dynamic";

/** 조직도 관리(슈퍼관리자): 파트 · 팀 추가 / 이름·순서 수정 / 삭제. 깊이는 파트 → 팀 2단계까지. */
export async function POST(request: NextRequest) {
  const auth = await requireActor(request, { superOnly: true });
  if (auth instanceof NextResponse) return auth;
  const { actor, svc } = auth;
  const body = (await request.json().catch(() => ({}))) as { name?: unknown; parent_id?: unknown };

  const name = cleanText(body.name, 40);
  if (!name || name === "invalid") return jsonError("이름을 1~40자로 입력해 주세요.", 400);
  const parentId = body.parent_id ? String(body.parent_id) : null;

  if (parentId) {
    const parent = await svc.from("org_units").select("id, parent_id").eq("id", parentId).maybeSingle();
    if (parent.error || !parent.data) return jsonError("위 단계를 찾을 수 없습니다.", 400);
    if (parent.data.parent_id) return jsonError("파트 → 팀 두 단계까지만 만들 수 있습니다.", 400);
  }

  const sibling = await svc.from("org_units").select("sort").order("sort", { ascending: false }).limit(1);
  if (sibling.error) return jsonError("조직도 표가 아직 준비되지 않았습니다.", 409);
  const sort = ((sibling.data?.[0]?.sort as number | undefined) ?? 0) + 1;

  const res = await svc.from("org_units").insert({ name, parent_id: parentId, sort }).select("id, parent_id, name, sort").single();
  if (res.error) return jsonError("추가에 실패했습니다.", 500);
  await logAdminChange(svc, actor, parentId ? "팀 추가" : "파트 추가", name);
  return NextResponse.json({ ok: true, unit: res.data });
}

export async function PATCH(request: NextRequest) {
  const auth = await requireActor(request, { superOnly: true });
  if (auth instanceof NextResponse) return auth;
  const { actor, svc } = auth;
  const body = (await request.json().catch(() => ({}))) as { id?: unknown; name?: unknown; sort?: unknown };
  const id = body.id ? String(body.id) : "";
  if (!id) return jsonError("대상이 없습니다.", 400);

  const update: Record<string, unknown> = {};
  if ("name" in body) {
    const name = cleanText(body.name, 40);
    if (!name || name === "invalid") return jsonError("이름을 1~40자로 입력해 주세요.", 400);
    update.name = name;
  }
  if ("sort" in body && Number.isFinite(Number(body.sort))) update.sort = Math.trunc(Number(body.sort));
  if (Object.keys(update).length === 0) return jsonError("바꿀 내용이 없습니다.", 400);

  const before = await svc.from("org_units").select("name").eq("id", id).maybeSingle();
  const res = await svc.from("org_units").update(update).eq("id", id);
  if (res.error) return jsonError("수정에 실패했습니다.", 500);

  // 팀 이름을 바꾸면 그 팀 사람들의 옛 「부서」 글자도 같이 맞춘다.
  if (typeof update.name === "string") {
    await svc.from("profiles").update({ department: update.name }).eq("org_unit_id", id);
  }
  await logAdminChange(svc, actor, "조직도 수정", String(before.data?.name ?? id), update);
  return NextResponse.json({ ok: true });
}

export async function DELETE(request: NextRequest) {
  const auth = await requireActor(request, { superOnly: true });
  if (auth instanceof NextResponse) return auth;
  const { actor, svc } = auth;
  const body = (await request.json().catch(() => ({}))) as { id?: unknown };
  const id = body.id ? String(body.id) : "";
  if (!id) return jsonError("대상이 없습니다.", 400);

  const children = await svc.from("org_units").select("id", { count: "exact", head: true }).eq("parent_id", id);
  if (children.count) return jsonError("아래 팀이 있는 파트는 지울 수 없습니다. 팀을 먼저 지우거나 옮겨 주세요.", 400);
  const people = await svc.from("profiles").select("id").eq("org_unit_id", id).neq("status", "퇴사");
  const peopleIds = (people.data ?? []).map((row) => String(row.id));
  const gone = new Set<string>();
  if (peopleIds.length) {
    const staff = await svc.from("leave_staff").select("user_id, leave_date").in("user_id", peopleIds);
    for (const row of staff.data ?? []) {
      if (!isActiveStaff({ leave_date: row.leave_date as string | null }, kstToday())) gone.add(String(row.user_id));
    }
  }
  if (peopleIds.some((personId) => !gone.has(personId))) return jsonError("구성원이 있는 곳은 지울 수 없습니다. 구성원을 먼저 다른 팀으로 옮겨 주세요.", 400);

  const before = await svc.from("org_units").select("name").eq("id", id).maybeSingle();
  const res = await svc.from("org_units").delete().eq("id", id);
  if (res.error) return jsonError("삭제에 실패했습니다.", 500);
  await logAdminChange(svc, actor, "조직도 삭제", String(before.data?.name ?? id));
  return NextResponse.json({ ok: true });
}
