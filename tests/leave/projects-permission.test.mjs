import assert from "node:assert/strict";
import { test } from "node:test";
import * as crypto from "node:crypto";
import * as asyncHooks from "node:async_hooks";
import { fakeDb, loadTs } from "../luna/helpers.cjs";
import { projectChanges } from "../../lib/leave/project-fields.ts";
import * as status from "../../lib/leave/staff-status.ts";
import * as preview from "../../lib/leave/preview.ts";

const id = "10000000-0000-4000-8000-000000000001";
const people = ["이택진", "양진영", "가상직원"].map((name, i) => ({
  name, role: i === 2 ? "슈퍼관리자" : "직원", id: "20000000-0000-4000-8000-00000000000" + i, email: i ? i + "@example.invalid" : preview.LEAVE_DEFAULT_PREVIEW_EMAILS[0]
}));
const [ceo, director, staff] = people;
const project = { id, updated_at: null, code: "A26B01", name: "전시", type: "상용_B2B", status: "종료", sv_user_id: null, cd_user_id: director.id, note: null };
const tables = {
  profiles: people, hub_projects: [project],
  leave_staff: people.map((p, i) => ({ user_id: p.id, hire_date: "2020-06-11", leave_date: null,
    position: ["대표", "이사", "직원"][i], dept: i === 2 ? "기획" : "임원" }))
};
const rules = { isLeaveStaffId: () => true, SICK_LEDGER_READER: { name: "양진영", dept: "임원", position: "이사", hireDate: "2020-06-11" } };
const server = { NextResponse: { json: Response.json }, after: () => {} };
const access = loadTs("lib/leave/access.ts", {
  "next/server": server, "./preview": preview, "./staff-status": status, "./rules": rules,
  "@/lib/auth/get-api-user": {}, "@/lib/auth/website-tester": {}, "./ledger-db": status, "./weekend-approver": {}
});
function api(user, admin = fakeDb(tables)) {
  return loadTs("app/api/leave/projects/route.ts", {
    "next/server": server, "@/lib/leave/access": { ...access, requireLeaveUser: async () => ({ user, admin }) },
    "@/lib/leave/rules": rules, "@/lib/leave/weekend-approver": { weekendApproval: () => ({}), weekendProjectSv: () => null },
    "@/lib/leave/ledger-db": {}, "@/lib/leave/mail": {}
  });
}
const request = (body) => ({ json: async () => body, nextUrl: { searchParams: new URLSearchParams({ id, manage: "1" }) } });

test("대표와 지정 담당자는 등록·수정하고 슈퍼관리자만 삭제한다", async () => {
  for (const user of people) {
    const admin = fakeDb(tables);
    admin.rpc = async (name, args) => {
      if (name === "delete_leave_project") return { error: { code: "23503" } };
      assert.equal(args.p_prefix, "A26B");
      assert.equal(args.p_sv, null);
      assert.equal(args.p_cd, director.id);
      return { data: project.code };
    };
    const route = api(user, admin);
    const view = await (await route.GET(request())).json();
    assert.equal(view.projects.length, 1);
    assert.equal(view.canManage, user !== staff);
    assert.equal(view.canDelete, user === staff);
    assert.equal(view.staff.length, user === staff ? 0 : 3);
    const create = request({ name: "전시", year: "2026", typeCode: "B", status: "진행중", cdUserId: director.id });
    assert.equal((await route.POST(create)).status, user === staff ? 403 : 201);
    if (user === staff) assert.equal((await route.PATCH(request({ id, updated_at: null, status: "진행중" }))).status, 403);
    assert.equal((await route.PATCH(request({ id, updated_at: null, code: "A26B02" }))).status, user === staff ? 403 : 400);
    assert.equal((await route.DELETE(request())).status, user === staff ? 409 : 403);
  }
});

test("미리보기 메일이 없는 슈퍼관리자도 휴일근무 대장에 접근한다", async () => {
  const admin = fakeDb(tables);
  assert.equal((await access.checkLeaveAccess(admin, staff, "weekend-ledger", false)).user.id, staff.id);
  assert.equal((await access.checkLeaveAccess(admin, staff, "ledger", false)).error.status, 403);
  assert.equal(await access.isLeaveSuperAdmin(admin, { ...staff, is_anonymous: true }), false);
});

test("변경한 칸만 저장하며 기존 담당자와 코드를 보존한다", async () => {
  const admin = fakeDb(tables);
  const from = admin.from;
  let written;
  admin.from = (table) => {
    const query = from(table);
    query.update = (patch) => { written = patch; return query; };
    return query;
  };
  const route = api(director, admin);
  assert.equal((await route.PATCH(request({ id, updated_at: null, status: "종료" }))).status, 400);
  assert.equal(written, undefined);
  assert.equal((await route.PATCH(request({ id, updated_at: null, status: "진행중" }))).status, 200);
  assert.deepEqual(Object.keys(written).sort(), ["status", "updated_at"]);
  assert.deepEqual(projectChanges(project, { ...project, note: "" }, new Map()), []);
  const changes = projectChanges(project, { ...project, status: "진행중", cd_user_id: null }, new Map([[director.id, director.name]]));
  assert.deepEqual(changes.map((item) => item.text), ["종료 → 진행중", "양진영 → 미정"]);
});

test("실서버는 개인별 공지, 미리보기는 대표 주소로만 모은다", async (t) => {
  const env = { VERCEL_ENV: "production", LEAVE_MAIL_LIVE: "1", RESEND_API_KEY: "가상", RESEND_FROM_EMAIL: "sender@example.invalid" };
  const original = { ...process.env };
  t.after(() => {
    for (const k of Object.keys(env)) {
      if (original[k] === undefined) delete process.env[k];
      else process.env[k] = original[k];
    }
  });
  Object.assign(process.env, env);
  const sent = [];
  class Resend {
    emails = { send: async (message) => { sent.push(message); return {}; } };
  }
  const mail = loadTs("lib/leave/mail.ts", {
    "./staff-status": status, "./rules": rules, "./ledger-db": status, "./change-request": {}, "./weekend-approver": {},
    "./names": loadTs("lib/leave/names.ts"), "node:async_hooks": asyncHooks, "node:crypto": crypto,
    resend: { Resend }, "@/lib/luna-admin/schedule": { HUB_PUBLIC_ORIGIN: "https://example.invalid" }
  });
  const admin = fakeDb(tables);
  const from = admin.from;
  admin.from = (table) => {
    const q = from(table);
    q.lte = () => q;
    q.or = (filter) => { assert.equal(filter, status.activeStaffFilter()); return q; };
    return q;
  };
  const edited = { ...project, name: "전시 <개정>", status: "진행중", cd_user_id: ceo.id };
  await mail.sendProjectMail(admin, ceo.id, { ...project, note: "-" });
  await mail.sendProjectMail(admin, director.id, edited, project, Date.parse("2026-12-15T01:15:00Z"));
  assert.equal(sent.length, 6);
  for (const item of sent) {
    assert.doesNotMatch(item.html + item.text + item.subject, /퇴사|시험|원래 받을 사람|>\s*-\s*<|비고/);
    assert.match(item.html, /아폴론 허브.*프로젝트 관리/);
    assert.match(item.html, /아폴론이머시브웍스 · 프로젝트 관리/);
    assert.equal(item.cc ?? item.bcc, undefined);
  }
  assert.deepEqual(sent.map((item) => item.to), [...people, ...people].map((p) => p.email));
  assert.match(sent[0].html, /미정/);
  assert.match(sent[3].html, /10:15.*수정 양진영/);
  assert.match(sent[3].html, /전시 → 전시 &lt;개정&gt;/);
  assert.equal(sent[3].html.match(/프로젝트명/g).length, 1);
  assert.match(sent[3].html, /종료 → 진행중/);
  assert.match(sent[3].html, /양진영 → 이택진/);
  assert.doesNotMatch(sent[3].html, />유형<|>SV</);
  process.env.VERCEL_ENV = "preview";
  await mail.sendProjectMail(admin, director.id, edited, project);
  assert.equal(sent.length, 7);
  assert.equal(sent[6].to, ceo.email);
  assert.match(sent[6].subject, /^\[시험\]/);
  assert.match(sent[6].html, /원래 받을 사람/);
});

test("편집 시작 이후와 저장 직전의 변경을 모두 거부한다", async () => {
  const target = { ...project, updated_at: "2026-01-01T00:00:00Z" };
  const db = fakeDb({ ...tables, hub_projects: [target] });
  const route = api(director, db);
  const view = await (await route.GET(request())).json();
  const updated_at = view.projects[0].updated_at;
  assert.ok(db.calls.some(call => call.table === "hub_projects" && call.columns.includes("updated_at")));
  const save = version => route.PATCH(request({ id, updated_at: version, name: "새 이름" }));
  assert.equal((await save(undefined)).status, 400);
  target.updated_at = "2026-01-02T00:00:00Z";
  const conflict = await save(updated_at);
  assert.equal(conflict.status, 409);
  assert.equal((await conflict.json()).error, "다른 사람이 먼저 수정했습니다. 새로고침 후 다시 하세요");
  const from = db.from;
  db.from = table => {
    const query = from(table);
    query.update = () => {
      target.updated_at = "2026-01-03T00:00:00Z";
      return query;
    };
    return query;
  };
  assert.equal((await save(target.updated_at)).status, 409);
});

test("프로젝트 등록과 수정은 객체 본문만 받는다", async () => {
  const route = api(director);
  for (const value of [null, [], "문자", 1, false]) {
    assert.equal((await route.POST(request(value))).status, 400);
    assert.equal((await route.PATCH(request(value))).status, 400);
  }
});
