"use client";

import { useRouter } from "next/navigation";

/** 휴대폰 관리 세부 메뉴: 링크 3열 대신 고르기 한 개 (시안 DS8) */
export function AdminMobileSelect({ items, current, label }: { items: [string, string][]; current: string; label?: string }) {
  const router = useRouter();
  return (
    <select
      className="field pulse-mobile-admin-select"
      aria-label={label ?? "관리 메뉴"}
      value={current}
      onChange={(event) => router.push(event.target.value)}
    >
      {items.map(([href, text]) => <option key={href} value={href}>{text}</option>)}
    </select>
  );
}
