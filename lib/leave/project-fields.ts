export type ProjectFields = {
  name: string;
  status: string;
  sv_user_id: string | null;
  cd_user_id: string | null;
  note: string | null;
};

export type ProjectSnapshot = ProjectFields & { code: string; type: string };

const labels = { name: "프로젝트명", status: "상태", sv_user_id: "SV", cd_user_id: "CD", note: "비고" };
type Key = keyof ProjectFields;

export function projectChanges(before: ProjectFields, after: ProjectFields, names: Map<string, string>) {
  return (Object.keys(labels) as Key[]).flatMap((key) => {
    const person = key === "sv_user_id" || key === "cd_user_id";
    const format = (value: string | null) => {
      if (person) return value ? names.get(value) || "이름 미등록" : "미정";
      return !value?.trim() || value.trim() === "-" ? "없음" : value.trim();
    };
    if ((before[key]?.trim() || "") === (after[key]?.trim() || "")) return [];
    return [{ key, label: labels[key], text: format(before[key]) + " → " + format(after[key]) }];
  });
}
