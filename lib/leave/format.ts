// 연차대장 일수 표시 — 모든 일수는 소수점 두 자리로 통일 (블루진 12-10)
export function fmtDays(n: number | string | null | undefined): string {
  const v = Number(n ?? 0);
  return (Number.isFinite(v) ? v : 0).toFixed(2);
}
