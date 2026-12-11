export type PulseSettings = {
  projects: { id: string; name: string }[];
  admins: string[];
  people: { id: string; name: string; department: string }[];
  alerts: { project_id: string; end_warning: boolean; surge: boolean }[] | null;
  assignments: { project_id: string; profile_id: string; role: "editor" | "viewer" }[] | null;
};
