export const PROJECT_TYPES = {
  B: "상용_B2B",
  D: "비상용_사업개발 및 제안",
  R: "비상용_R&D",
  M: "비상용_마케팅/홍보",
  E: "비상용_기타"
} as const;

export function projectLabel(project: { code: string; name: string }) {
  return `${project.code}_${project.name}`;
}

export function nextProjectCode(codes: string[], year: string, type: string) {
  const prefix = `A${year}${type}`;
  const last = codes.reduce((max, code) => (
    code.startsWith(prefix) && /^[0-9]{2}$/.test(code.slice(4))
      ? Math.max(max, Number(code.slice(4)))
      : max
  ), 0);
  return last < 99 ? `${prefix}${String(last + 1).padStart(2, "0")}` : null;
}
