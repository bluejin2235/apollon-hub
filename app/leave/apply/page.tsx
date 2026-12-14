import { redirect } from "next/navigation";

// 옛 화면은 새 연차대장으로 바로 넘긴다.
export default function Page() {
  redirect("/leave/annual");
}
