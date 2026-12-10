"use client";

import type { ReactNode } from "react";
import { usePulse } from "@/lib/online-pulse/client";

export default function AdminLayout({ children }: { children: ReactNode }) {
  const { role, loading } = usePulse();
  if (loading) return <p role="status">불러오는 중</p>;
  return role === "admin" ? children : <p className="card">관리 화면은 관리자만 볼 수 있습니다.</p>;
}
