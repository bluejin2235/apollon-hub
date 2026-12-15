import { redirect } from "next/navigation";

export default function AdminPage() {
  redirect("/online-pulse/admin/status");
}
