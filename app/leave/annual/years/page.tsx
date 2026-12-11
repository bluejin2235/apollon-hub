"use client";

import { Title, useAnnual, useCrumb } from "@/components/leave-annual/base";
import { LegacyYearsView, useLegacyRecords } from "@/components/leave-annual/legacy-views";

function MyYears() {
  const { record } = useLegacyRecords();
  return <LegacyYearsView record={record} />;
}

export default function AnnualYearsPage() {
  const { data } = useAnnual();
  useCrumb("지난 연도");
  if (!data) return null;
  return <><Title h="지난 연도" p="엑셀과 플로우에서 옮겨 온 내 지난 연차 기록입니다." /><MyYears /></>;
}
