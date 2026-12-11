import type { PulseGate } from "./auth";
import { tableMissing } from "./store";

export async function projectAccess(gate: PulseGate, projectId?: string) {
  if (gate.role === "admin") return null;
  let query = gate.admin.from("online_pulse_assignments").select("project_id, role");
  query = query.eq("profile_id", gate.user.id);
  if (projectId) query = query.eq("project_id", projectId);
  const { data, error } = await query;
  if (tableMissing(error)) return null;
  if (error) throw new Error(error.message);
  return new Map(data.map((row) => [String(row.project_id), row.role === "editor" ? "editor" : "viewer"] as const));
}

export async function canEditProject(gate: PulseGate, projectId: string) {
  if (gate.role === "admin") return true;
  return (await projectAccess(gate, projectId))?.get(projectId) === "editor";
}
