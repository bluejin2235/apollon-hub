import { departedIds } from "./staff-status";
import type { SupabaseClient } from "@supabase/supabase-js";
import { nameMap } from "./names";

type WeekendRecord = Record<string, unknown>;
type Project = { id: string; code: string; name: string; sv_user_id?: string | null; cd_user_id?: string | null };

export function weekendProjectSv(project: Project | undefined, departed: ReadonlySet<string>): string | null {
  if (!project?.sv_user_id || departed.has(project.sv_user_id) || (project.cd_user_id && departed.has(project.cd_user_id))) return null;
  return project.sv_user_id;
}

export function weekendApproval(row: WeekendRecord, projectSvId: string | null, names: ReadonlyMap<string, string>, preApprovedByCeo = false) {
  const preApprover = projectSvId !== row.user_id ? projectSvId : null;
  const hasFirstReview = Object.hasOwn(row, "report_first_approved_at");
  // 사전 승인 기록은 보존하고 보고 권한은 현재 프로젝트 담당자로 계산한다.
  const firstApprover = preApprovedByCeo ? null : preApprover;
  const combinedReview = row.status === "reported" && !firstApprover && !row.report_first_approved_at;
  const stage = row.status === "requested" ? "pre" : row.status === "reported"
    ? hasFirstReview && firstApprover && !row.report_first_approved_at ? "first" : "final"
    : null;
  const approverId = stage === "pre" ? preApprover : stage === "first" ? firstApprover : null;
  const approverName = approverId ? names.get(approverId) || "프로젝트 SV" : "대표이사";
  const stageLabel = stage === "pre" ? "사전 승인 대기" : stage === "first" ? "1차 승인 대기" : combinedReview ? "1차·최종 한 번에" : stage === "final" ? "최종 승인 대기" : null;
  const firstApprovalMissing = stage === "final" && !hasFirstReview && !!firstApprover;
  return { stage, stageLabel, approverId, approverName, projectSvId, hasFirstReview, firstApprovalMissing, combinedReview };
}

export function canReviewWeekend(approval: ReturnType<typeof weekendApproval>, userId: string, ceo: boolean) {
  return !!approval.stage && (ceo || (approval.approverId === userId && approval.projectSvId === userId));
}

export async function loadWeekendApprovals(admin: SupabaseClient, rows: WeekendRecord[], verifiedCeoId?: string) {
  const ids = [...new Set(rows.flatMap((row) => typeof row.project_id === "string" ? [row.project_id] : []))];
  const labels = [...new Set(rows.flatMap((row) => !row.project_id && typeof row.project === "string" ? [row.project] : []))];
  const keys = labels.map((label) => /^A\d{2}[BDRME]?\d{0,2}(?=_)/.exec(label)?.[0]);
  const codes = [...new Set(keys.filter((code): code is string => !!code))];
  const load = async (column: string, values: string[]) => {
    if (!values.length) return [];
    const { data, error } = await admin.from("hub_projects").select("*").in(column, values);
    if (error) throw new Error("프로젝트 승인자를 확인하지 못했습니다.");
    return data as Project[];
  };
  const [linked, coded, named] = await Promise.all([load("id", ids), load("code", codes), load("name", labels.filter((_, i) => !keys[i]))]);
  const byId = new Map(linked.map((project) => [project.id, project]));
  const projects = rows.map((row) => {
    if (typeof row.project_id === "string") return byId.get(row.project_id);
    const matches = [...coded, ...named].filter((project) => `${project.code}_${project.name}` === row.project || project.name === row.project);
    return matches.length === 1 ? matches[0] : undefined;
  });
  const assigned = projects.flatMap((p) => [p?.sv_user_id, p?.cd_user_id]).filter((id): id is string => !!id);
  const approvers = rows.flatMap((row) => typeof row.leader_approved_by === "string" ? [row.leader_approved_by] : []);
  const [staff, departed] = await Promise.all([
    approvers.length ? admin.from("leave_staff").select("user_id, position").in("user_id", [...new Set(approvers)]) : null,
    departedIds(admin, assigned)
  ]);
  if (staff?.error) throw new Error("사전 승인자를 확인하지 못했습니다.");
  const projectSvIds = projects.map((project) => weekendProjectSv(project, departed));
  const ceoIds = new Set(staff?.data?.filter((row) => row.position === "대표").map((row) => String(row.user_id)));
  if (verifiedCeoId) ceoIds.add(verifiedCeoId);
  const names = await nameMap(admin, [...projectSvIds.filter((id): id is string => !!id), ...approvers]);
  return new Map(rows.map((row, i) => [
    String(row.id), {
      ...weekendApproval(row, projectSvIds[i], names, ceoIds.has(String(row.leader_approved_by))),
      projectCdId: projects[i]?.cd_user_id ?? null
    }
  ]));
}

export async function isWeekendProjectSv(admin: SupabaseClient, userId: string): Promise<boolean> {
  const { data, error } = await admin.from("hub_projects").select("id").eq("sv_user_id", userId).limit(1);
  return !error && !!data?.length;
}
