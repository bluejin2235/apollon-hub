import { NextRequest, NextResponse } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { requirePulseUser } from "@/lib/online-pulse/auth";
import { loadProjectsFile, tableMissing } from "@/lib/online-pulse/store";

export const runtime = "nodejs";
const unavailable = () => NextResponse.json({ ready: false, reason: "설정을 저장할 표가 아직 준비되지 않았습니다." });
const failure = () => NextResponse.json({ error: "관리 설정을 처리하지 못했습니다." }, { status: 500 });
const invalid = (error: string) => NextResponse.json({ error }, { status: 400 });
const roles = ["중간관리자", "멤버"];
const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;

async function readInviteStatuses(admin: SupabaseClient) {
  const statuses = new Map<string, "before" | "after">();
  const perPage = 200;
  for (let page = 1; ; page += 1) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage });
    if (error) return null;
    for (const user of data.users) {
      if (user.app_metadata.hub_invited === true) {
        statuses.set(user.id, user.last_sign_in_at ? "after" : "before");
      }
    }
    if (data.users.length < perPage || (data.total > 0 && page * perPage >= data.total)) break;
  }
  return statuses;
}

export async function GET(request: NextRequest) {
  const gate = await requirePulseUser(request, { adminOnly: true });
  if ("error" in gate) return gate.error;
  try {
    const includeInvites = request.nextUrl.searchParams.has("invites");
    const [list, people, alerts, assignments, inviteStatuses] = await Promise.all([
      loadProjectsFile(gate.admin),
      gate.admin.from("profiles").select("id,name,department,role").in("role", [...roles, "슈퍼관리자"]).order("name").order("id"),
      gate.admin.from("online_pulse_alert_settings").select("project_id,end_warning,surge"),
      gate.admin.from("online_pulse_assignments").select("project_id,profile_id,role"),
      includeInvites ? readInviteStatuses(gate.admin).catch(() => null) : undefined,
    ]);
    if (people.error || [alerts.error, assignments.error].some((error) => error && !tableMissing(error))) return failure();
    const projects = list.source === "live" ? list.data.projects.map(({ id, name }) => ({ id, name })) : [];
    const profiles = people.data ?? [];
    return NextResponse.json({
      projects,
      admins: profiles.filter(({ role }) => role === "슈퍼관리자").map(({ name }) => name),
      people: profiles.filter(({ role }) => roles.includes(role)).map(({ id, name, department }) => ({ id, name, department })),
      invitedPeople: includeInvites ? profiles.flatMap(({ id, name }) => {
        const status = inviteStatuses?.get(id);
        return status ? [{ id, name, status }] : [];
      }) : undefined,
      inviteStatusesUnavailable: inviteStatuses === null,
      alerts: alerts.data,
      assignments: assignments.data
    });
  } catch {
    return failure();
  }
}

export async function POST(request: NextRequest) {
  const gate = await requirePulseUser(request, { adminOnly: true });
  if ("error" in gate) return gate.error;
  const body = await request.json().catch(() => null);
  if (typeof body?.projectId !== "string") return invalid("프로젝트를 골라 주세요.");
  const projectId: string = body.projectId;
  try {
    const list = await loadProjectsFile(gate.admin);
    if (list.source !== "live" || !list.data.projects.some(({ id }) => id === projectId)) return invalid("프로젝트를 찾을 수 없습니다.");
    if (body.action === "alerts") {
      if (typeof body.endWarning !== "boolean" || typeof body.surge !== "boolean") return invalid("알림 설정을 확인해 주세요.");
      const { error } = await gate.admin.from("online_pulse_alert_settings")
        .upsert({ project_id: projectId, end_warning: body.endWarning, surge: body.surge });
      return tableMissing(error) ? unavailable() : error ? failure() : NextResponse.json({ ready: true });
    }
    const profileId: unknown = body.profileId;
    if (typeof profileId !== "string" || !uuid.test(profileId)) return invalid("사람을 골라 주세요.");
    const person = await gate.admin.from("profiles").select("id").eq("id", profileId).in("role", roles).maybeSingle();
    if (person.error) return failure();
    if (!person.data) return invalid("배정할 수 있는 허브 구성원이 아닙니다.");
    const assignments = () => gate.admin.from("online_pulse_assignments");
    const row = { project_id: projectId, profile_id: profileId };
    if (body.action === "assign" && typeof body.assigned === "boolean") {
      const { error } = body.assigned
        ? await assignments().upsert(row, { onConflict: "profile_id,project_id", ignoreDuplicates: true })
        : await assignments().delete().match(row);
      return tableMissing(error) ? unavailable() : error ? failure() : NextResponse.json({ ready: true });
    }
    if (body.action === "role" && (body.role === "viewer" || body.role === "editor")) {
      const { data, error } = await assignments().update({ role: body.role }).match(row).select("profile_id").maybeSingle();
      if (tableMissing(error)) return unavailable();
      if (error) return failure();
      if (!data) return invalid("먼저 구성원을 프로젝트에 배정해 주세요.");
      return NextResponse.json({ ready: true });
    }
    return invalid("요청 종류를 확인해 주세요.");
  } catch {
    return failure();
  }
}
