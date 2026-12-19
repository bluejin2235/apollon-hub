import assert from "node:assert/strict";
import { test } from "node:test";
import { registerHooks } from "node:module";
import * as crypto from "node:crypto";
import * as asyncHooks from "node:async_hooks";
import { fakeDb, loadTs } from "../luna/helpers.cjs";

const hooks = registerHooks({
  resolve(specifier, context, next) {
    if (specifier.startsWith("@/")) return next("../../" + specifier.slice(2) + ".ts", context);
    if (context.parentURL?.endsWith(".ts") && specifier.startsWith(".")) return next(specifier + ".ts", context);
    return next(specifier, context);
  }
});
const status = await import("../../lib/leave/staff-status.ts");
const rules = await import("../../lib/leave/rules.ts");
const weekend = await import("../../lib/leave/weekend-approver.ts");
const overview = await import("../../lib/leave/overview.ts");
const ledger = await import("../../lib/leave/ledger-db.ts");
const birthdays = await import("../../lib/leave/birthday-auto.ts");
hooks.deregister();

const today = "2026-12-15";
const former = "10000000-0000-4000-8000-000000000000";
const current = "20000000-0000-4000-8000-000000000000";
const [tester] = rules.LEAVE_TEST_USER_IDS;
const employee = (user_id, leave_date) => ({ user_id, hire_date: "2024-05-01", leave_date, birthday_month: 12, birthday_day: 18 });
const tables = {
  leave_staff: [employee(former, "2025-01-01"), employee(current, null), employee(tester, "2025-01-01")],
  profiles: [{ id: former, name: "가상퇴직", email: "old@example.invalid" }, { id: current, name: "가상재직", email: "new@example.invalid" }],
  hub_projects: [
    { id: "가", sv_user_id: former, cd_user_id: current },
    { id: "나", sv_user_id: current, cd_user_id: former },
    { id: "다", sv_user_id: current, cd_user_id: null }
  ],
  leave_legacy_usage: [2023, 2024, 2025].map((year) => ({ user_id: former, year, monthly: [1] }))
};
const admin = fakeDb(tables);
const from = admin.from;
admin.from = (table) => {
  const q = from(table);
  for (const op of ["lt", "lte"]) q[op] = (key, value) => q.in(key, (tables[table] ?? []).map((r) => r[key]).filter((x) => op === "lt" ? x < value : x <= value));
  return q;
};
const gate = async () => ({ admin, user: { id: "본인" } });
const mocks = {
  "next/server": { NextResponse: { json: Response.json } },
  "@/lib/leave/access": { requireLeaveUser: gate, requireLeaveCeo: gate, isLeaveSuperAdmin: () => false, canManageLeaveProjects: () => true, isLeaveCeo: () => true },
  "@/lib/leave/ledger-db": ledger, "@/lib/leave/rules": rules,
  "@/lib/leave/weekend-approver": weekend, "@/lib/leave/mail": {}
};

test("퇴사한 해만 달력에 남기고 다음 해 1월의 앞달 칸에서도 숨긴다", async () => {
  const record = { id: "가상연차", user_id: former, start_on: "2025-12-31", end_on: "2025-12-31", status: "confirmed", leave_type: "annual", days: 1 };
  const db = fakeDb({ ...tables, leave_staff: [employee(former, "2025-12-31")], leave_requests: [record] });
  const from = db.from;
  db.from = table => {
    const q = from(table);
    q.lte = () => q;
    return q;
  };
  assert.equal((await overview.buildCalendarMonth(db, "2025-11-30", "2026-01-03")).length, 1);
  assert.deepEqual(await overview.buildCalendarMonth(db, "2025-12-28", "2026-01-31"), []);
});

test("퇴사일 전날·당일·다음 날과 연도 경계", () => {
  assert.deepEqual(["2026-12-14", today, "2026-12-16", null].map((date) => status.isActiveStaff(employee(current, date), today)), [false, true, true, true]);
  assert.equal(status.activeStaffFilter(today), "leave_date.is.null,leave_date.gte.2026-12-15");
  assert.deepEqual([2023, 2024, 2025, 2026].map((year) => status.employedInYear(tables.leave_staff[0], year)), [false, true, true, false]);
});

test("재직자만 새로 선택하고 과거 현황에는 재직했던 해를 남긴다", async () => {
  const route = loadTs("app/api/leave/staff/route.ts", mocks);
  assert.deepEqual((await (await route.GET({})).json()).staff.map((s) => s.id), [current]);
  const team = await overview.buildAnnualTeam(admin, today, false);
  assert.deepEqual(team.everyone.map((s) => s.userId), [current]);
  assert.deepEqual(team.formerStaff.map((s) => s.userId), [former]);
  assert.deepEqual(team.records[former].years.map((s) => s.year), [2024, 2025]);
  assert.deepEqual(team.birthdays.map((s) => s.userId), [current]);
});

test("퇴사한 담당자의 이름과 재지정 표시를 보존하고 새 담당자에게 보고를 넘긴다", async () => {
  const route = loadTs("app/api/leave/projects/route.ts", mocks);
  const { projects } = await (await route.GET({ nextUrl: new URL("https://example.invalid/?manage=1") })).json();
  assert.equal(projects[0].sv_name, "가상퇴직");
  assert.equal(projects[1].cd_name, "가상퇴직");
  assert.deepEqual(projects.map((p) => p.sv_departed || p.cd_departed), [true, true, false]);
  assert.deepEqual(projects.map((p) => p.weekend_approver_name), ["대표이사", "대표이사", "가상재직"]);
  const rows = projects.map((p) => ({ id: p.id, project_id: p.id, status: "requested" }));
  rows.push({ id: "보고", project_id: "다", status: "reported", leader_approved_by: former, report_first_approved_at: null });
  const result = await weekend.loadWeekendApprovals(admin, rows);
  assert.deepEqual([...result.values()].map((a) => a.approverId), [null, null, current, current]);
});

test("퇴사한 직원의 접근 및 대리 신청을 거부한다", async () => {
  const access = loadTs("lib/leave/access.ts", {
    "next/server": mocks["next/server"], "./preview": { canAccessLeave: () => true, canOpenLeave: () => true, LEAVE_DEFAULT_PREVIEW_EMAILS: [] },
    "@/lib/auth/get-api-user": { getApiUser: async () => ({ id: former }), getServiceSupabase: () => admin },
    "@/lib/auth/website-tester": {}, "./ledger-db": ledger, "./staff-status": status, "./rules": rules, "./weekend-approver": weekend
  });
  assert.equal((await access.requireLeaveUser({})).error.status, 403);
  const db = fakeDb({ leave_staff: tables.leave_staff, profiles: [current, tester].map(id => ({ id, status: "퇴사" })) });
  assert.equal((await access.checkLeaveAccess(db, { id: current }, undefined, true)).error.status, 403);
  assert.equal((await access.checkLeaveAccess(db, { id: tester }, undefined, true)).error.status, 403);
  // 직원 표나 프로필 행이 없는 계정은 재직이 아니다 · 익명 로그인은 어느 문에서도 401
  const empty = fakeDb({ leave_staff: [], profiles: [] });
  assert.equal((await access.checkLeaveAccess(empty, { id: "없는계정" }, undefined, true)).error.status, 403);
  const anon = loadTs("lib/leave/access.ts", {
    "next/server": mocks["next/server"], "./preview": { canAccessLeave: () => true, canOpenLeave: () => true, LEAVE_DEFAULT_PREVIEW_EMAILS: [] },
    "@/lib/auth/get-api-user": { getApiUser: async () => ({ id: current, is_anonymous: true }), getServiceSupabase: () => admin },
    "@/lib/auth/website-tester": {}, "./ledger-db": ledger, "./staff-status": status, "./rules": rules, "./weekend-approver": weekend
  });
  for (const scope of [undefined, "ledger", "weekend-ledger", "ceo", "projects", "weekend-review"]) assert.equal((await anon.requireLeaveUser({}, scope)).error.status, 401);
  assert.ok((await status.departedIds(db, [current])).has(current));
  const directory = loadTs("app/api/leave/staff/route.ts", {
    ...mocks, "@/lib/leave/access": { requireLeaveUser: async () => ({ admin: db }) }
  });
  assert.deepEqual((await (await directory.GET({})).json()).staff, []);
  const deps = Object.fromEntries(["request-confirmation", "request-overlap", "calc", "carry", "birthday", "menstrual", "annual", "edit", "cert", "congrats", "request-edit"].map((key) => ["@/lib/leave/" + key, {}]));
  const route = loadTs("app/api/leave/requests/route.ts", { ...mocks, ...deps });
  assert.equal((await route.POST({ json: async () => ({ leaveType: "annual", forUserId: former }) })).status, 400);
});

test("퇴사일의 실제 날짜와 입사일 이후 여부를 확인한다", async () => {
  const route = loadTs("app/api/leave/admin/staff/route.ts", mocks);
  for (const leaveDate of ["2026-02-30", "2026-1-2", "2024-05-01", "2023-05-01", 1]) {
    assert.equal((await route.PATCH({ json: async () => ({ userId: current, leaveDate }) })).status, 400);
  }
});

test("퇴사자 메일 주소는 비우고 생일 자동 등록 대상에서도 뺀다", async (t) => {
  const previous = process.env.VERCEL_ENV;
  process.env.VERCEL_ENV = "preview";
  t.after(() => {
    if (previous === undefined) delete process.env.VERCEL_ENV;
    else process.env.VERCEL_ENV = previous;
  });
  const mail = loadTs("lib/leave/mail.ts", {
    "./rules": rules, "./change-request": {}, "./weekend-approver": weekend, "./names": {}, "./ledger-db": ledger,
    "./staff-status": status, "node:crypto": crypto, "node:async_hooks": asyncHooks, resend: {},
    "@/lib/mail/hub-email": { escapeHtml: String }
  });
  const recipient = async (user_id) => (await mail.weekendReportRequestMail(admin, { user_id, work_on: today }))[0].email;
  assert.equal(await recipient(former), "");
  assert.equal(await recipient(current), "new@example.invalid");
  const db = fakeDb({ leave_staff: tables.leave_staff, profiles: [{ ...tables.profiles[1], status: "퇴사" }] });
  assert.equal((await mail.weekendReportRequestMail(db, { user_id: current, work_on: today }))[0].email, "");
  assert.equal(birthdays.autoBirthdayAllowed(tester), true);
  assert.deepEqual(await birthdays.ensureAutoBirthday(admin, tester, today), []);
});

test("대표가 퇴사일만 저장하고 지우면 기존 직원과 연결은 유지된다", async () => {
  const writes = [];
  const db = fakeDb(tables);
  const read = db.from;
  db.from = (table) => {
    const query = read(table);
    query.update = (patch) => {
      writes.push({ table, patch });
      return query;
    };
    return query;
  };
  const route = loadTs("app/api/leave/admin/staff/route.ts", {
    ...mocks, "@/lib/leave/access": { requireLeaveCeo: async () => ({ admin: db }) }
  });
  const result = await (await route.GET({})).json();
  assert.equal(result.staff.length, 2);
  assert.equal(result.staff.find((s) => s.id === former).active, false);
  for (const leaveDate of ["2025-01-01", null]) {
    const response = await route.PATCH({ json: async () => ({ userId: former, leaveDate }) });
    assert.equal(response.status, 200);
    assert.equal((await response.json()).active, leaveDate === null);
  }
  assert.deepEqual(writes.map(({ table, patch }) => [table, Object.keys(patch).sort(), patch.leave_date]), [
    ["leave_staff", ["leave_date", "updated_at"], "2025-01-01"],
    ["leave_staff", ["leave_date", "updated_at"], null]
  ]);
});

test("퇴사자와 공통 계정은 프로젝트에 새로 지정할 수 없다", async () => {
  const route = loadTs("app/api/leave/projects/route.ts", mocks);
  for (const id of [former, tester]) {
    for (const key of ["svUserId", "cdUserId"]) {
      const response = await route.PATCH({ json: async () => ({ id: current, updated_at: null, [key]: id }) });
      assert.equal(response.status, 400);
    }
  }
});


test("퇴사일 없는 퇴사자는 재직 목록과 연차 부여·이월 재계산에서 제외하고 날짜 삭제를 거절한다", async () => {
  const db = fakeDb({ leave_staff: [employee(current, null)], profiles: [{ id: current, status: "퇴사" }] });
  const from = db.from;
  db.from = table => {
    const query = from(table);
    query.lt = query.lte = () => query;
    return query;
  };
  const deps = { ...mocks, "@/lib/leave/access": { requireLeaveCeo: async () => ({ admin: db }) },
    "@/lib/leave/calc": {}, "@/lib/leave/carry": {} };
  const staff = loadTs("app/api/leave/admin/staff/route.ts", deps);
  const grants = loadTs("app/api/leave/admin/grants/route.ts", deps);
  const request = extra => ({ json: async () => ({ userId: current, year: 2026, days: 10, ...extra }) });
  assert.equal((await (await staff.GET({})).json()).staff[0].active, false);
  assert.equal((await staff.PATCH(request({ leaveDate: null }))).status, 400);
  assert.deepEqual((await (await grants.POST(request({ dryRun: true }))).json()).plan, []);
  assert.equal((await (await grants.POST(request({ recalc: true }))).json()).changed, 0);
  assert.equal((await grants.PUT(request())).status, 400);
  assert.deepEqual((await overview.buildAnnualTeam(db, today, false)).everyone, []);
});

test("퇴사일을 직접 입력해야 하고 프로필과 퇴사일은 한 번에 저장한다", async () => {
  for (const [date, expected] of [[undefined, 400], [" ", 400], ["2026-02-30", 400], ["2024-05-01", 400], [today, 200], ["2026-12-01", 409]]) {
    const db = fakeDb({ leave_staff: [employee(current, "2026-11-01")] });
    const writes = [];
    db.rpc = async (name, args) => {
      assert.equal(name, "leave_member_departure_apply");
      writes.push(args);
      return date === today ? { data: true } : { error: { code: "23514" } };
    };
    const route = loadTs("app/api/admin/members/[id]/route.ts", {
      "next/server": { NextResponse: Response },
      "@/lib/leave/staff-status": status,
      "@/lib/org/server": { requireActor: async () => ({ actor: { id: former }, svc: db }),
        STATUS_VALUES: ["퇴사"], logAdminChange: async () => {}, jsonError: (error, status) => Response.json({ error }, { status }) }
    });
    const response = await route.PATCH({ json: async () => ({ status: "퇴사", leave_date: date }) }, { params: { id: current } });
    assert.equal(response.status, expected);
    if (!date?.trim()) assert.equal((await response.json()).error, "퇴사 처리에는 퇴사일이 필요합니다");
    assert.deepEqual(writes, expected === 400 ? [] : [{ p_id: current, p_leave_date: date, p_profile: { status: "퇴사" } }]);
  }
});

test("관리자 메시지함에서 퇴사일 없는 퇴사자도 표시한다", async () => {
  const db = fakeDb({ leave_staff: [employee(current, null)], profiles: [{ id: current, status: "퇴사" }],
    leave_requests: [{ id: "신청", user_id: current, leave_type: "birthday_half", status: "requested", start_on: today }] });
  const route = loadTs("app/api/leave/admin/inbox/route.ts", {
    ...mocks, "@/lib/leave/access": { requireLeaveUser: async () => ({ admin: db, user: { id: former } }), isLeaveCeo: () => true },
    "@/lib/leave/mail-action": { NEGATIVE_TYPES: ["annual"] }, "@/lib/leave/decideNegative": {},
    "@/lib/leave/change-request": {}, "@/lib/leave/congrats": {}, "@/lib/leave/sick-limit": {}
  });
  const response = await route.GET({ nextUrl: new URL("https://example.invalid/") });
  assert.equal((await response.json()).birthday[0].departed, true);
});
