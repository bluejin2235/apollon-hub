import { redirect } from "next/navigation";

export default function SickStatusPage() {
  redirect("/leave/annual/history?kind=sick");
}
