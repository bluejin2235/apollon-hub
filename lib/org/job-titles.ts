/** 직책 고르기 목록 (2026-12-16 블루진: 대표 · 이사 · 팀장 · 매니져 — 표기 「매니져」 그대로) */
export const JOB_TITLES = ["대표", "이사", "팀장", "매니져"] as const;

/** 고르기에 보일 선택지. 저장된 값이 목록 밖이면 그 값을 맨 뒤에 하나 더 보여 준다 (데이터는 바꾸지 않음). */
export function jobTitleChoices(current: string | null | undefined): { value: string; label: string; legacy: boolean }[] {
  const base = JOB_TITLES.map((title) => ({ value: title as string, label: title as string, legacy: false }));
  const now = (current ?? "").trim();
  if (now && !(JOB_TITLES as readonly string[]).includes(now)) base.push({ value: now, label: now, legacy: true });
  return base;
}

/**
 * 서버 검사: 빈 값(미정) · 4개 중 하나 · 지금 저장된 값 그대로 — 이 셋만 받는다.
 * stored 는 DB 에 지금 들어 있는 값 (모르면 null).
 */
export function acceptableJobTitle(value: string | null, stored: string | null | undefined): boolean {
  if (value === null || value === "") return true;
  if ((JOB_TITLES as readonly string[]).includes(value)) return true;
  return typeof stored === "string" && stored.trim() === value;
}
