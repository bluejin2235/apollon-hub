import type { PulseGate } from "./auth";
import { tableMissing } from "./store";

export async function projectAccess(gate: PulseGate, projectId?: string) {
  if (gate.role === "admin") return null;
  let query = gate.admin.from("online_pulse_assignments").select("project_id, role");
  query = query.eq("profile_id", gate.user.id);
  if (projectId) query = query.eq("project_id", projectId);
  const { data, error } = await query;
  // 배정 표가 아직 없으면 일반 구성원에게는 아무 프로젝트도 열어 주지 않는다 (관리자만 봄)
  if (tableMissing(error)) return new Map<string, "editor" | "viewer">();
  if (error) throw new Error(error.message);
  return new Map(data.map((row) => [String(row.project_id), row.role === "editor" ? "editor" : "viewer"] as const));
}

export async function canEditProject(gate: PulseGate, projectId: string) {
  if (gate.role === "admin") return true;
  return (await projectAccess(gate, projectId))?.get(projectId) === "editor";
}
