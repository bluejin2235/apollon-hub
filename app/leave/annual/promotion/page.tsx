"use client";

import { Suspense, useState } from "react";
import { useSearchParams } from "next/navigation";
import { useAnnual, useCrumb } from "@/components/leave-annual/base";
import { PromotionMailView, PromotionView, type PromoMode } from "@/components/leave-annual/promotion-views";

function Inner() {
  const { data } = useAnnual();
  const q = useSearchParams();
  const first: PromoMode = q.get("mode") === "jan" ? "jan" : "jul";
  const [mode, setMode] = useState<PromoMode>(first);
  const mail = q.get("view") === "mail";
  useCrumb(mail ? "연차 사용 촉진 메일" : "연차 사용 촉진");
  if (!data) return null;
  return mail ? <PromotionMailView data={data} mode={mode} /> : <PromotionView data={data} mode={mode} onMode={setMode} />;
}

/** 07 연차 사용 촉진 (취업규칙 48조 1항 ①): 메일의 「사용 시기 알리기」로 오는 화면 */
export default function PromotionPage() {
  return (
    <Suspense fallback={null}>
      <Inner />
    </Suspense>
  );
}
