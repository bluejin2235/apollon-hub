"use client";

import { inputCls } from "@/components/settings-v2/ui";
import { jobTitleChoices } from "@/lib/org/job-titles";

/** 직책 고르기: (미정) · 대표 · 이사 · 팀장 · 매니져. 저장된 값이 목록 밖이면 그 값도 선택지로 보여 주고 데이터는 바꾸지 않는다. */
export function JobTitleSelect({ value, stored, onChange, disabled }: { value: string; stored: string | null | undefined; onChange: (next: string) => void; disabled?: boolean }) {
  const choices = jobTitleChoices(stored);
  const legacy = choices.find((choice) => choice.legacy);
  return (
    <>
      <select value={value} onChange={(event) => onChange(event.target.value)} disabled={disabled} className={inputCls} aria-label="직책">
        <option value="">(미정)</option>
        {choices.map((choice) => (
          <option key={choice.value} value={choice.value}>
            {choice.label}
          </option>
        ))}
      </select>
      {legacy ? (
        <p className="mt-1 text-xs text-slate-500">
          「{legacy.value}」은 목록에 없는 기존 값입니다. 고르지 않으면 그대로 저장되고, 4개 중 하나를 고르면 바뀝니다.
        </p>
      ) : null}
    </>
  );
}
