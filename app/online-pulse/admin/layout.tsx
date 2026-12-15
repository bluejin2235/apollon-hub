"use client";

import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { usePulse } from "@/lib/online-pulse/client";

export default function AdminLayout({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const { role, loading } = usePulse();
  if (loading) return <p role="status">불러오는 중</p>;
  if (pathname === "/online-pulse/admin/report") return children;
  return role === "admin" ? children : <p className="card">관리 화면은 관리자만 볼 수 있습니다.</p>;
}
