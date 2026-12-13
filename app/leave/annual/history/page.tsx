"use client";

import { Suspense } from "react";
import { useSearchParams } from "next/navigation";
import { useAnnual, useCrumb } from "@/components/leave-annual/base";
import { MyLeaveView } from "@/components/leave-annual/my-leave";

function History() {
  const { data, reload } = useAnnual();
  const query = useSearchParams();
  const kind = query.get("kind") ?? "";
  const item = query.get("id") ?? "";
  useCrumb("내 휴가");
  return data ? <MyLeaveView key={kind + item} data={data} reload={reload} initialKind={kind} initialItem={item} /> : null;
}

export default function AnnualHistoryPage() {
  return <Suspense fallback={null}><History /></Suspense>;
}
