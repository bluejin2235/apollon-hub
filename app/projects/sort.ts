export const columns = [
  ["code", "코드"], ["name", "프로젝트명"], ["type", "유형"], ["status", "상태"],
  ["sv_name", "SV"], ["cd_name", "CD"], ["note", "비고"]
] as const;

type Column = typeof columns[number][0];
export type ProjectSort = { key: Column; direction: "ascending" | "descending" } | null;

export function nextSort(current: ProjectSort, key: Column): ProjectSort {
  if (current?.key !== key) return { key, direction: "ascending" };
  return current.direction === "ascending" ? { key, direction: "descending" } : null;
}

function sortValue(value: string | null) {
  const text = value?.trim() ?? "";
  return text === "선택" || text === "-" ? "" : text;
}

export function sortProjects<T extends Record<Column, string | null>>(rows: T[], sort: ProjectSort) {
  if (!sort) return rows;
  const { key, direction } = sort;
  return [...rows].sort((a, b) => {
    const left = sortValue(a[key]);
    const right = sortValue(b[key]);
    if (!left || !right) return Number(!left) - Number(!right);
    return left.localeCompare(right, "ko", { numeric: true }) * (direction === "ascending" ? 1 : -1);
  });
}
