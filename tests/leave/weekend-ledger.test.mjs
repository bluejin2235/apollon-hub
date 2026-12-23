import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as crypto from "node:crypto";
import { test } from "node:test";
import { registerHooks } from "node:module";
import { fakeDb, loadTs } from "../luna/helpers.cjs";

const hooks = registerHooks({
  resolve(specifier, context, next) {
    if (specifier.startsWith("@/")) return next("../../" + specifier.slice(2) + ".ts", context);
    if (context.parentURL?.endsWith(".ts") && specifier.startsWith(".")) return next(specifier + ".ts", context);
    return next(specifier, context);
  }
});
const edit = await import("../../lib/leave/weekend-ledger.ts");
const rules = await import("../../lib/leave/rules.ts");
const ledger = await import("../../lib/leave/ledger-db.ts");
const calc = await import("../../lib/leave/calc.ts");
const annual = await import("../../lib/leave/annual.ts");
const legacy = await import("../../lib/leave/legacy.ts");
const carry = await import("../../lib/leave/carry.ts");
const staff = await import("../../lib/leave/staff-status.ts");
const changeRules = await import("../../lib/leave/edit.ts");
const projects = await import("../../lib/leave/project-fields.ts");
hooks.deregister();

const id = "10000000-0000-4000-8000-000000000001";
const projectId = "20000000-0000-4000-8000-000000000002";
const original = {
  id, user_id: "직원", status: "done", project_id: null, project: null, work_on: "2026-10-05",
  hours: 8, recognized_hours: 8, refresh_days: 1.5, work_place: null, work_note: "이전",
  expires_on: "2027-01-05", updated_at: "2026-10-06T00:00:00Z"
};
const values = edit.weekendValues(original, false);

test("휴일근무의 실제 날짜, 사용 순서, 숫자 범위와 직원 잠금을 검사한다", () => {
  assert.equal(edit.validateWeekend(values, false), "");
  for (const change of [{ date: "2026-02-29" }, { starts: "2027-01-06" }, { ends: null },
    { recognized: -1 }, { recognized: 24.01 }, { reported: "8" }, { reported: 1.123 },
    { refresh: 0.1 }, { refresh: -1 }, { user_id: "다른 직원" }, { projectId: "가짜" }]) {
    assert.ok(edit.validateWeekend({ ...values, ...change }, false));
  }
  assert.ok(edit.validateWeekend(values, true));
});

test("수정한 칸만 세고 12시간 이상 2.25일과 수동 리프레시 차이를 알린다", () => {
  const after = { ...values, projectId, place: "현장", note: "설치" };
  assert.deepEqual(edit.weekendChanges(values, after).map(c => c.key), ["projectId", "place", "note"]);
  assert.equal(edit.weekendChanges(values, values).length, 0);
  assert.equal(edit.calculatedRefresh({ ...values, recognized: 13.5 }), 2.25);
  assert.equal(edit.calculatedRefresh({ ...values, recognized: 12, date: "2026-10-05" }), 2.25);
  assert.equal(calc.refreshExpiresOn("2026-10-05"), "2027-01-06");
  assert.equal(edit.calculatedRefresh({ ...values, recognized: 12, date: "2026-10-20" }), 2.25);
  assert.equal(edit.refreshWarning(values, { ...values, recognized: 4, refresh: 0.75 }), "");
  assert.match(edit.refreshWarning(values, { ...values, recognized: 4 }), /0.75.*1.50/);
});

function setup(actor, logMissing = false, options = {}) {
  const row = { ...original };
  const tables = {
    leave_holidays: options.holidays ?? [], leave_weekend_work: [row], hub_projects: [{ id: projectId, code: "A26B01", name: "전시" }],
    profiles: [{ id: "직원", name: "가상" }, { id: actor, role: ["일반", "대표직책"].includes(actor) ? "직원" : "슈퍼관리자" }], leave_staff: [{ user_id: actor, position: actor === "대표직책" ? "대표" : "직원" }]
  };
  const admin = fakeDb(tables, logMissing ? { leave_weekend_edit_log: { code: "42P01" } } : options.errors ?? {});
  admin.rpc = async (name, args) => {
    assert.equal(name, "leave_weekend_edit_apply");
    const { p_expected, p_patch, p_actor, p_changes } = args;
    options.beforeUpdate?.(row);
    if (Object.entries(p_expected).some(([key, value]) => row[key] !== value)) return { data: false };
    const error = options.rpcError ?? options.errors?.leave_weekend_edit_log ?? (logMissing && { code: "42P01" });
    if (error) return { error };
    admin.calls.push({ table: "leave_weekend_edit_log", mutation: { actor_id: p_actor, changes: p_changes } });
    Object.assign(row, p_patch);
    return { data: true };
  };
  const from = admin.from;
  admin.from = table => {
    const q = from(table);
    q.or = () => q;
    q.lte = (key, value) => q.in(key, (tables[table] ?? []).map(r => r[key]).filter(v => v <= value));
    q.update = patch => {
      const then = q.then.bind(q);
      q.then = (resolve, reject) => {
        options.beforeUpdate?.(row);
        return then(result => {
          if (result.data) Object.assign(row, patch);
          resolve(result);
        }, reject);
      };
      return q;
    };
    return q;
  };
  const user = { id: actor, email: "대표@example.invalid" };
  const server = { NextResponse: { json: Response.json } };
  const access = loadTs("lib/leave/access.ts", {
    "next/server": server, "./staff-status": {}, "./rules": rules, "./ledger-db": {}, "./weekend-approver": {},
    "./preview": { canAccessLeave: () => true, LEAVE_DEFAULT_PREVIEW_EMAILS: [user.email] },
    "@/lib/auth/get-api-user": {}, "@/lib/auth/website-tester": {}
  });
  const gate = async () => ({ admin, user });
  const route = loadTs("app/api/leave/weekend/ledger/route.ts", {
    "next/server": server, "node:crypto": crypto,
    "@/lib/leave/access": { requireLeaveUser: gate, isLeaveSuperAdmin: access.isLeaveSuperAdmin },
    "@/lib/leave/ledger-db": ledger, "@/lib/leave/rules": rules, "@/lib/leave/annual": annual,
    "@/lib/leave/calc": calc, "@/lib/leave/legacy": legacy, "@/lib/leave/weekend-ledger": edit,
    "@/lib/leave/staff-status": { ...staff, kstToday: () => options.today ?? "2026-12-15" },
    "@/lib/leave/carry": carry
  });
  const get = async () => (await route.GET({ nextUrl: new URL("https://example.invalid/?year=2026") })).json();
  const save = (version, change, confirmed = false) => route.PATCH({ json: async () => ({ id, version, values: { ...values, ...change }, confirmed }) });
  return { admin, get, save, row };
}

test("일반 직원과 공통 계정은 수정 단추 권한도 저장 권한도 없다", async () => {
  for (const actor of ["일반", "대표직책", ...rules.LEAVE_TEST_USER_IDS]) {
    const { get, save } = setup(actor);
    assert.equal((await get()).canEdit, false);
    assert.equal((await save("", {})).status, 403);
  }
});

test("슈퍼관리자가 확인한 수동 일수만 저장하고 이전 값, 수정자 및 충돌을 확인한다", async () => {
  const { get, save, row, admin } = setup("관리자");
  const data = await get();
  assert.equal(data.canEdit, true);
  const version = data.rows[0].version;
  const change = { recognized: 4, refresh: 1, projectId };
  assert.equal((await save(version, change)).status, 400);
  assert.equal((await save(version, change, true)).status, 200);
  assert.equal(row.project, "A26B01_전시");
  assert.equal(row.refresh_days, 1);
  assert.equal((await save(version, change, true)).status, 409);
  const log = admin.calls.find(c => c.table === "leave_weekend_edit_log").mutation;
  assert.equal(log.actor_id, "관리자");
  assert.deepEqual(log.changes.find(c => c.key === "refresh"), { key: "refresh", label: "리프레시 (일)", before: 1.5, after: 1 });
  const balance = await ledger.loadLedger(admin, "직원", "2026-12-15");
  assert.equal(calc.summarizeLedger(balance, "2026").refreshRemaining, 1);
  row.valid_from = "2026-12-16";
  const future = await ledger.loadLedger(admin, "직원", "2026-12-15");
  assert.equal(calc.summarizeLedger(future, "2026").refreshRemaining, 0);
});

test("수정 기록 표가 없거나 기록 저장에 실패하면 원본을 바꾸지 않는다", async () => {
  for (const code of ["42P01", "PGRST205", "42501"]) {
    const { get, save, row } = setup("관리자", false, { errors: { leave_weekend_edit_log: { code } } });
    const response = await save((await get()).rows[0].version, { place: "현장" });
    assert.equal(response.status, code === "42501" ? 500 : 409);
    if (code !== "42501") assert.equal((await response.json()).error, "수정 기록 표가 아직 없어 저장할 수 없습니다. 관리자에게 문의하세요");
    assert.deepEqual(row, original);
  }
});

test("수정 시각이 없어도 원본을 비교한다", async () => {
  const { get, save, row } = setup("관리자");
  delete row.updated_at;
  const { version } = (await get()).rows[0];
  assert.equal((await save(version, { place: "현장" })).status, 200);
  assert.equal((await save(version, { place: "사무실" })).status, 409);
});

test("완료 전에는 수정할 수 없고 최초 승인 시각 변경은 조회 후와 저장 직전 모두 충돌한다", async () => {
  const pending = setup("관리자");
  for (const status of ["reported", "requested", "approved"]) {
    pending.row.status = status;
    if (status === "reported") assert.equal((await pending.get()).rows[0].version, undefined);
    const response = await pending.save("", { note: "변경" });
    assert.equal(response.status, 409);
    assert.match((await response.json()).error, /승인/);
  }
  for (const late of [true, false]) {
    const approve = row => { row.report_first_approved_at = "2026-10-07T00:00:00Z"; };
    const { row, get, save } = setup("관리자", false, { beforeUpdate: late ? approve : undefined });
    row.report_first_approved_at = null;
    const { version } = (await get()).rows[0];
    if (!late) approve(row);
    assert.equal((await save(version, { note: "변경" })).status, 409);
    assert.equal(row.work_note, "이전");
  }
});

test("부여 일수와 만료일이 비어 있으면 대장과 잔여 모두 인정 시간으로 계산한다", async () => {
  const { row, get, admin } = setup("관리자");
  Object.assign(row, { hours: 5, refresh_days: null, expires_on: null });
  const entry = (await get()).rows[0];
  assert.equal(entry.refresh, 1.5);
  assert.equal(entry.ends, "2027-01-06");
  for (const [date, days] of [["2026-12-15", 1.5], ["2027-01-06", 1.5], ["2027-01-07", 0]]) {
    const balance = await ledger.loadLedger(admin, "직원", date);
    assert.equal(calc.summarizeLedger(balance, date.slice(0, 4)).refreshRemaining, days);
  }
});

test("미래 근무와 평일 변경, 근무 당일 사용을 막고 등록된 휴일과 주말은 허용한다", async () => {
  for (const [date, expected] of [["2026-12-19", 400], ["2026-10-06", 400], ["2026-10-07", 200], ["2026-10-10", 200]]) {
    const { get, save } = setup("관리자", false, { holidays: [{ holiday_on: "2026-10-07" }] });
    const { version } = (await get()).rows[0];
    assert.equal((await save(version, { date, starts: calc.addDays(date, 1), ends: calc.refreshExpiresOn(date) })).status, expected);
  }
  assert.match(edit.validateWeekend({ ...values, starts: values.date }, false), /다음 날/);
});

test("인정 3시간에 종료일만 남아도 근무 내용을 저장한다", async () => {
  const { get, save, row } = setup("관리자");
  Object.assign(row, { recognized_hours: 3, refresh_days: 0 });
  const entry = (await get()).rows[0];
  assert.equal(entry.starts, null);
  assert.equal((await save(entry.version, { recognized: 3, refresh: 0, starts: null, note: "설치" })).status, 200);
  assert.equal(row.work_note, "설치");
});

test("소급 저장 후 이월 조회가 실패하면 저장을 유지하고 재계산 경고를 보낸다", async () => {
  const { get, save, row } = setup("관리자", false, { today: "2027-01-02", errors: { leave_grants: { code: "오류" } } });
  const { version } = (await get()).rows[0];
  const response = await save(version, { refresh: 2 }, true);
  assert.deepEqual(await response.json(), { ok: true, warning: "이월 재계산 실패, 다시 저장하거나 대표 관리에서 재계산" });
  assert.equal(row.refresh_days, 2);
});

test("리프레시를 줄이는데 잔여를 다시 확인하지 못하면 마이너스 승인 없이 남기지 않고 되돌린다 (12-23)", async () => {
  const { get, save, row } = setup("관리자", false, { today: "2027-01-02", errors: { leave_grants: { code: "오류" } } });
  const { version } = (await get()).rows[0];
  const response = await save(version, { refresh: 1 }, true);
  assert.equal(response.status, 500);
  assert.equal(row.refresh_days, 1.5);
});

test("기존 경로는 같은 날의 수동 조정을 보존하고 날짜 변경 시 사용 시작일까지 초기화한다", async () => {
  const { admin, row } = setup("관리자");
  Object.assign(row, { work_on: "2026-10-03", refresh_days: 1, valid_from: "2026-10-10", expires_on: "2027-02-01" });
  const { changeWeekend } = loadTs("lib/leave/weekend-edit.ts", {
    "next/server": { NextResponse: { json: Response.json } }, "./edit": changeRules, "./carry": carry,
    "./ledger-db": { ...ledger, kstToday: () => "2026-10-03" }, "@/lib/leave/ledger-db": { ...ledger, kstToday: () => "2026-10-03" }, "./notion-sink": {}, "./rules": rules,
    "@/lib/leave/all-mail": { notifyAllStaff: async () => false, holdWeekendRegistration: async () => undefined, weekendNotice: (...args) => args }
  });
  const save = workOn => changeWeekend(admin, "대표", true, id, { workOn, workReason: "설치" }, false);
  assert.equal((await save(row.work_on)).status, 200);
  assert.deepEqual([row.refresh_days, row.valid_from, row.expires_on], [1, "2026-10-10", "2027-02-01"]);
  assert.equal((await save("2026-10-04")).status, 200);
  assert.deepEqual([row.status, row.refresh_days, row.valid_from, row.expires_on], ["requested", null, null, null]);
});

test("비고만 바꿔도 변경으로 인식하며 대기 건의 수정 단추는 비활성이다", () => {
  const read = path => readFileSync(new URL("../../" + path, import.meta.url), "utf8");
  assert.match(read("app/projects/page.tsx"), /value=\{draft.note\}.*note: e.target.value/);
  assert.deepEqual(projects.projectChanges({ note: null }, { note: "현장" }, new Map()).map(c => c.key), ["note"]);
  assert.match(read("components/leave-annual/ledger-tabs.tsx"), /disabled=\{rows\[index\].pending\}/);
});

test("이력용 문서에는 표 생성과 행 수준 보안 활성화만 실행문으로 남는다", () => {
  const sql = readFileSync(new URL("../../supabase/pending/leave_weekend_edit_log.sql", import.meta.url), "utf8");
  const statements = sql.replace(/--.*/g, "").split(";").map(s => s.trim()).filter(Boolean);
  assert.equal(statements.length, 2);
  assert.match(statements[0], /^create table if not exists public\.leave_weekend_edit_log/i);
  assert.match(statements[1], /^alter table public\.leave_weekend_edit_log enable row level security$/i);
});

test("저장 함수 누락과 원본 저장 실패 때 원본과 수정 기록을 모두 남기지 않는다", async () => {
  for (const code of ["42883", "PGRST202", "23505", "23514"]) {
    const { get, save, row, admin } = setup("관리자", false, { rpcError: { code } });
    const response = await save((await get()).rows[0].version, { place: "현장" });
    assert.equal(response.status, code === "23514" ? 500 : 409);
    if (["42883", "PGRST202"].includes(code)) {
      assert.equal((await response.json()).error, "수정 기록 함수가 아직 없어 저장할 수 없습니다. 관리자에게 문의하세요");
    }
    assert.deepEqual(row, original);
    assert.equal(admin.calls.some(call => call.mutation), false);
  }
});

test("저장 함수 제안은 서버 역할만 실행하고 원본 저장 실패 시 예외를 낸다", () => {
  for (const name of ["leave_weekend_edit_apply", "leave_member_departure_apply"]) {
    const sql = readFileSync(new URL("../../supabase/pending/" + name + ".sql", import.meta.url), "utf8");
    assert.match(sql, /security invoker/i);
    assert.doesNotMatch(sql, /security definer|exception when/i);
    assert.match(sql, /revoke execute .* from public, anon, authenticated/i);
    assert.match(sql, /grant execute .* to service_role/i);
    assert.match(sql, /for update/i);
    assert.match(sql, /raise exception/i);
    if (name === "leave_weekend_edit_apply") {
      assert.match(sql, /insert into public.leave_weekend_edit_log.+update public..+if saved is null then raise exception/is);
    } else {
      assert.match(sql, /update public.leave_staff.+update public.profiles.+if not found then raise exception/is);
    }
  }
});

test("전 직원 현황: 올해 퇴사자는 기록이 없어도 보이고, 지난해 이전 퇴사자는 올해에 안 보이며 퇴사한 해 이전 해에는 보인다", async () => {
  const { visibleStaff } = await import("../../lib/leave/staff-list.ts");
  const active = { name: "재직", departed: false, firstYear: 2020 };
  const left2026 = { name: "김퇴사", departed: true, firstYear: 2020, lastYear: 2026 };
  const left2025 = { name: "작년퇴사", departed: true, firstYear: 2019, lastYear: 2025 };
  const names = (year) => visibleStaff([active], [left2026, left2025], year, 2026).map((p) => p.name);
  assert.deepEqual(names(2026), ["김퇴사", "재직"]);
  assert.deepEqual(visibleStaff([active], [left2026], 2027, 2027).map((p) => p.name), ["재직"]);
  assert.deepEqual(names(2025), ["김퇴사", "작년퇴사", "재직"]);
  assert.deepEqual(names(2019), ["작년퇴사"]);
});

test("근무 내용이 비었거나 이관 안내 문구뿐이면 노션 업무명(reason)을 근무 내용으로 보여 주고 사유 칸은 따로 없다", () => {
  const row = { work_on: "2026-10-05", hours: 8, recognized_hours: 8, refresh_days: 1.5, status: "done", reason: "삼성SDR 제안업무" };
  for (const work_note of [null, "", "  ", "이전 연차대장 등록(노션 리프레시 신청내역)"]) {
    assert.equal(edit.weekendValues({ ...row, work_note }, false).note, "삼성SDR 제안업무");
  }
  assert.equal(edit.weekendValues({ ...row, work_note: "현장 설치" }, false).note, "현장 설치");
  assert.equal(edit.weekendValues({ ...row, work_note: null, reason: null }, false).note, null);
  assert.equal(edit.weekendValues({ ...row, work_note: "이전 연차대장 등록", reason: null }, true).note, "이전 연차대장 등록");
  assert.equal(Object.hasOwn(edit.fields, "reason"), false);
  assert.equal(Object.hasOwn(edit.weekendValues(row, false), "reason"), false);
  const before = edit.weekendValues({ ...row, work_note: null }, false);
  assert.deepEqual(edit.weekendChanges(before, { ...before, note: "삼성SDR 제안업무 현장" }).map(c => c.key), ["note"]);
  assert.equal(edit.weekendChanges(before, { ...before }).length, 0);
});
