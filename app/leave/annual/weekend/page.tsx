import { redirect } from "next/navigation";

export default async function WeekendReportPage({ searchParams }: { searchParams: Promise<{ id?: string }> }) {
  const { id } = await searchParams;
  const query = new URLSearchParams({ kind: "weekend" });
  if (typeof id === "string" && id) query.set("id", id);
  redirect("/leave/annual/history?" + query);
}
