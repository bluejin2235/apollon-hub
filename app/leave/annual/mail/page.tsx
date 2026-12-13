"use client";

import { Suspense } from "react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import { useAnnual } from "@/components/leave-annual/base";
import { MailView } from "@/components/leave-annual/views";

function Inner() {
  const { data } = useAnnual();
  const params = useSearchParams();
  const id = params.get("id");
  const notion = params.get("notion");
  if (!data) return null;
  const leave = data.mine.find((m) => m.id === id);
  if (!leave) {
    return (
      <p className="card" style={{ margin: 40 }}>
        메일로 보여 줄 연차를 찾지 못했습니다. <Link className="text-link" href="/leave/annual/history">내 내역 보기</Link>
      </p>
    );
  }
  return <MailView name={data.me.name} leave={leave} remaining={data.balance.remaining} notion={notion === "created" || notion === "skipped" || notion === "failed" ? notion : undefined} />;
}

/** 08 본인 확인 메일 (받은메일함 모양 미리보기. 실제 메일은 연차대장 오픈 뒤 발송) */
export default function AnnualMailPage() {
  return (
    <Suspense fallback={null}>
      <Inner />
    </Suspense>
  );
}
