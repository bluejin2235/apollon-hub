import { leaderLabel } from "./leader";
import type { OrgDirectory, OrgMember, OrgPartNode, OrgTeamNode, OrgUnit } from "@/lib/org/types";

const UNASSIGNED_PART_ID = "__unassigned__";

function sortMembers(list: OrgMember[], units: OrgUnit[] = []): OrgMember[] {
  return [...list].sort((a, b) => {
    // 리더는 직책이 곧 리더(lib/org/leader.ts): 저장된 체크 값이 아니라 직책·소속으로 계산한다.
    const aLeader = leaderLabel(a, units) !== null;
    const bLeader = leaderLabel(b, units) !== null;
    if (aLeader !== bLeader) return aLeader ? -1 : 1;
    return a.name.localeCompare(b.name, "ko");
  });
}

/**
 * 파트 → 팀 → 사람 나무를 만든다.
 * - 조직도 표(org_units)가 있으면 그 나무를 그대로.
 * - 없으면(DB 준비 전) 옛 「부서」 글자로 팀을 만들고 파트 하나(「전체」)에 모은다.
 * - 퇴사자는 뺀다.
 */
export function buildOrgTree(directory: Pick<OrgDirectory, "units" | "members" | "orgReady">): OrgPartNode[] {
  const active = directory.members.filter((member) => member.status !== "퇴사" && !member.departed);

  if (!directory.orgReady || directory.units.length === 0) {
    const byDepartment = new Map<string, OrgMember[]>();
    for (const member of active) {
      const key = member.department.trim() || "소속 없음";
      byDepartment.set(key, [...(byDepartment.get(key) ?? []), member]);
    }
    const teams: OrgTeamNode[] = [...byDepartment.entries()]
      .sort((a, b) => a[0].localeCompare(b[0], "ko"))
      .map(([name, members]) => ({ id: `dept:${name}`, name, members: sortMembers(members) }));
    return [{ id: UNASSIGNED_PART_ID, name: "아폴론이머시브웍스", members: [], teams }];
  }

  const parts = directory.units
    .filter((unit) => unit.parent_id === null)
    .sort((a, b) => a.sort - b.sort || a.name.localeCompare(b.name, "ko"));
  const unitById = new Map(directory.units.map((unit) => [unit.id, unit]));

  const nodes: OrgPartNode[] = parts.map((part) => {
    const teams = directory.units
      .filter((unit) => unit.parent_id === part.id)
      .sort((a, b) => a.sort - b.sort || a.name.localeCompare(b.name, "ko"))
      .map<OrgTeamNode>((team) => ({
        id: team.id,
        name: team.name,
        members: sortMembers(active.filter((member) => member.org_unit_id === team.id), directory.units)
      }));
    return {
      id: part.id,
      name: part.name,
      members: sortMembers(active.filter((member) => member.org_unit_id === part.id), directory.units),
      teams
    };
  });

  const placed = new Set(
    nodes.flatMap((part) => [...part.members, ...part.teams.flatMap((team) => team.members)]).map((m) => m.id)
  );
  const orphans = active.filter(
    (member) => !placed.has(member.id) && !(member.org_unit_id && unitById.has(member.org_unit_id))
  );
  if (orphans.length > 0) {
    nodes.push({ id: UNASSIGNED_PART_ID, name: "소속 미지정", members: sortMembers(orphans), teams: [] });
  }
  return nodes;
}

/** 이름 · 소속 · 직책 · 전화번호(공개된 것만) 검색 */
export function memberMatches(member: OrgMember, keyword: string, unitPath: string): boolean {
  const q = keyword.trim().toLowerCase();
  if (!q) return true;
  const digits = q.replace(/\D/g, "");
  return (
    member.name.toLowerCase().includes(q) ||
    (member.job_title ?? "").toLowerCase().includes(q) ||
    unitPath.toLowerCase().includes(q) ||
    member.department.toLowerCase().includes(q) ||
    (digits.length >= 3 && Boolean(member.phone) && (member.phone ?? "").replace(/\D/g, "").includes(digits))
  );
}
