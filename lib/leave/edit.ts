export const activeLeaveStatus = (status: string) => status === "confirmed" || status === "requested";
export const activeWeekendStatus = (status: string) => ["requested", "approved", "reported", "done"].includes(status);

export function validLeaveDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith("0000-")) return false;
  const date = new Date(value + "T00:00:00Z");
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export function changeRequestUnavailable(error: { code?: string } | null | undefined) {
  return error?.code === "42P01" || error?.code === "PGRST205";
}
