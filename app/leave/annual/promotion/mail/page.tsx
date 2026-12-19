"use client";

import { Suspense } from "react";
import { useSearchParams } from "next/navigation";
import { useAnnual } from "@/components/leave-annual/base";
import { PromotionMailView } from "@/components/leave-annual/promotion-views";

function Inner() {
  const { data } = useAnnual();
  const mode = useSearchParams().get("mode") === "jan" ? "jan" : "jul";
  if (!data) return null;
  return <PromotionMailView data={data} mode={mode} />;
}

/** 07 연차 촉진 메일 미리보기 (받은메일함 모양. 실제 메일은 연차대장 오픈 뒤 발송) */
export default function PromotionMailPage() {
  return (
    <Suspense fallback={null}>
      <Inner />
    </Suspense>
  );
}
