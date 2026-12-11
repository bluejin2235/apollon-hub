"use client";

import { useState } from "react";
import { useAnnual, useCrumb } from "@/components/leave-annual/base";
import { LegacyYearsView, useLegacyRecords } from "@/components/leave-annual/legacy-views";

function EmployeeRecords() {
  const [userId, setUserId] = useState("");
  const { record, people } = useLegacyRecords(userId);

  return (
    <div className="lg-stack">
      {people && people.length > 0 && (
        <label className="lg-person">
          <strong>직원 선택</strong>
          <select className="field" value={userId || record?.person.userId || ""} onChange={(event) => setUserId(event.target.value)}>
            {people.map((person) => (
              <option key={person.userId} value={person.userId}>
                {[person.name || "이름 없음", person.dept, person.position].filter(Boolean).join(" · ")}
              </option>
            ))}
          </select>
        </label>
      )}
      <LegacyYearsView key={userId} record={record} />
    </div>
  );
}

export default function AnnualPeoplePage() {
  const { data } = useAnnual();
  useCrumb("직원별 기록");
  if (!data) return null;
  if (data.me.position !== "대표") return <p className="notice warn">대표만 볼 수 있습니다</p>;
  return <EmployeeRecords />;
}
