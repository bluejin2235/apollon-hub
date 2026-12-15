import test from "node:test";
import assert from "node:assert/strict";
import { buildOrgTree } from "../../lib/org/build-tree.ts";

const base = { email: "", department: "공간기획팀", role: "멤버", job_title: null, photo_url: null, org_unit_id: "t1", is_unit_leader: false, phone: null, phone_public: false };
const units = [{ id: "p1", parent_id: null, name: "공간 파트", sort: 1 }, { id: "t1", parent_id: "p1", name: "공간기획팀", sort: 2 }];
const names = (tree) => tree.flatMap((part) => part.teams.flatMap((team) => team.members.map((member) => member.name)));

test("퇴사 상태 · 퇴사일이 지난 사람은 조직도에서 빠지고 재직자는 남는다", () => {
  const members = [
    { ...base, id: "a", name: "재직", status: "근무" },
    { ...base, id: "b", name: "상태퇴사", status: "퇴사" },
    { ...base, id: "c", name: "퇴사일지남", status: "근무", departed: true },
    { ...base, id: "d", name: "휴직", status: "휴직" }
  ];
  assert.deepEqual(names(buildOrgTree({ units, members, orgReady: true })).sort(), ["재직", "휴직"].sort());
});
