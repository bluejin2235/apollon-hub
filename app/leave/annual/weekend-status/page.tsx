import { redirect } from "next/navigation";

export default function WeekendStatusPage() {
  redirect("/leave/annual/history?kind=weekend");
}
