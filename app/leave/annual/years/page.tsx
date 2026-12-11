"use client";

import { useAnnual, useCrumb } from "@/components/leave-annual/base";
import { LegacyYearsView, useLegacyRecords } from "@/components/leave-annual/legacy-views";

function MyYears() {
  const { record } = useLegacyRecords();
  return <LegacyYearsView record={record} />;
}

export default function AnnualYearsPage() {
  const { data } = useAnnual();
  useCrumb("지난 연도");
  if (!data) return null;
  return <MyYears />;
}
