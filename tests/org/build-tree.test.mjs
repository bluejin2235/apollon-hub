import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";

// build-tree.ts 가 ./leader 를 확장자 없이 불러오므로 .ts 를 붙여 준다(다른 테스트와 같은 방식).
const hooks = registerHooks({
  resolve(specifier, context, next) {
    if (context.parentURL?.endsWith(".ts") && specifier.startsWith(".")) return next(specifier + ".ts", context);
    return next(specifier, context);
  }
});
const { buildOrgTree } = await import("../../lib/org/build-tree.ts");
const { memberCountOfPart } = await import("../../lib/org/types.ts");
hooks.deregister();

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

test("리더 정렬은 저장된 체크 값이 아니라 직책(팀장·파트의 이사)으로 계산한다", () => {
  const members = [
    { ...base, id: "a", name: "가나다", status: "근무", job_title: "사원", is_unit_leader: true },
    { ...base, id: "b", name: "하하하", status: "근무", job_title: "팀장", is_unit_leader: false },
    { ...base, id: "c", name: "이사님", status: "근무", job_title: "이사", org_unit_id: "p1" },
    { ...base, id: "d", name: "팀 이사", status: "근무", job_title: "이사" }
  ];
  const [part] = buildOrgTree({ units, members, orgReady: true });
  assert.deepEqual(part.teams[0].members.map((member) => member.name), ["하하하", "가나다", "팀 이사"]);
  assert.deepEqual(part.members.map((member) => member.name), ["이사님"]);
});

test("파트에 바로 속한 사람은 팀이 있는 파트에서도 파트 사람 목록과 파트 숫자에 잡힌다", () => {
  const members = [
    { ...base, id: "a", name: "파트소속", status: "근무", org_unit_id: "p1", is_unit_leader: true },
    { ...base, id: "b", name: "팀소속", status: "근무" },
    { ...base, id: "c", name: "퇴사", status: "퇴사", org_unit_id: "p1" }
  ];
  const [part] = buildOrgTree({ units, members, orgReady: true });
  assert.deepEqual(part.members.map((member) => member.name), ["파트소속"]);
  assert.deepEqual(part.teams[0].members.map((member) => member.name), ["팀소속"]);
  assert.equal(memberCountOfPart(part), 2);
});
