import type { OrgMember, OrgUnit } from "@/lib/org/types";

/**
 * 직책이 곧 리더 (31팀 결정 2026-12-16, 체크 칸 없음).
 * - 팀 소속 + 직책 「팀장」 → 「팀 리더」
 * - 파트 소속 + 직책 「대표」 · 「이사」 · 「팀장」 → 「파트 리더」 (대표 추가: 31팀 결정 12-16)
 * - 그 밖에는 리더 아님(null)
 */
export type LeaderLabel = "팀 리더" | "파트 리더";

export function leaderLabel(
  member: Pick<OrgMember, "job_title" | "org_unit_id">,
  units: Pick<OrgUnit, "id" | "parent_id">[]
): LeaderLabel | null {
  const unit = units.find((candidate) => candidate.id === member.org_unit_id);
  if (!unit) return null;
  const title = (member.job_title ?? "").trim();
  if (unit.parent_id === null) return title === "대표" || title === "이사" || title === "팀장" ? "파트 리더" : null;
  return title === "팀장" ? "팀 리더" : null;
}
