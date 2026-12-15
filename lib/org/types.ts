/** 허브 조직도 · 프로필 카드에서 쓰는 자료 모양 */

export type OrgRole = "슈퍼관리자" | "중간관리자" | "멤버";
export type OrgStatus = "근무" | "휴직" | "퇴사";

export type OrgUnit = {
  id: string;
  parent_id: string | null;
  name: string;
  sort: number;
};

export type OrgMember = {
  id: string;
  name: string;
  email: string;
  /** 옛 「부서」 글자 칸. 조직도 표가 없을 때는 이것으로 팀을 묶는다. */
  department: string;
  role: OrgRole;
  status: OrgStatus;
  job_title: string | null;
  photo_url: string | null;
  org_unit_id: string | null;
  is_unit_leader: boolean;
  /** 연차대장 퇴사일(leave_staff.leave_date)이 지난 사람 — 조직도에서 뺀다 */
  departed?: boolean;
  /** 서버가 공개 여부를 따져 넣는다. 비공개이면 null. */
  phone: string | null;
  phone_public: boolean;
};

export type OrgDirectory = {
  units: OrgUnit[];
  members: OrgMember[];
  /** 새 칸·표가 DB에 있는지. false 이면 부서 글자로 임시 묶음. */
  orgReady: boolean;
  company: { name: string; logo_url: string | null };
};

export type OrgTeamNode = {
  id: string;
  name: string;
  members: OrgMember[];
};

export type OrgPartNode = {
  id: string;
  name: string;
  /** 파트 바로 밑에 붙은 사람(팀이 없는 경우) */
  members: OrgMember[];
  teams: OrgTeamNode[];
};

export function memberCountOfPart(part: OrgPartNode): number {
  return part.members.length + part.teams.reduce((sum, team) => sum + team.members.length, 0);
}
