import { redirect } from "next/navigation";

export default function SickStatusPage() {
  redirect("/leave/annual?tab=sick");
}
