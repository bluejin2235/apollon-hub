// 마이너스 연차는 대표 승인 없이 생기지 않는다 (블루진 12-23, 빈틈 점검)
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { test } from "node:test";
import { loadTs } from "../luna/helpers.cjs";

// 저장 · 수정 · 삭제가 실제로 반영되는 작은 메모리 DB (되돌리기를 확인하려면 필요하다)
function memDb(tables) {
  let seq = 0;
  return {
    from(table) {
      const rows = (tables[table] ??= []);
      const filters = []; let action = null; let payload = null; let conflict = null; let one = false; let returning = false;
      const match = (row) => filters.every(([key, op, value]) =>
        op === "eq" ? row[key] === value || (typeof value === "number" && Number(row[key]) === value) : op === "neq" ? row[key] !== value :
        op === "in" ? value.includes(row[key]) : op === "gte" ? row[key] >= value : op === "lte" ? row[key] <= value :
        op === "gt" ? row[key] > value : row[key] < value);
      const b = {
        select() { returning = action !== null; return b; },
        eq(k, v) { filters.push([k, "eq", v]); return b; }, neq(k, v) { filters.push([k, "neq", v]); return b; },
        is(k, v) { filters.push([k, "eq", v]); return b; }, in(k, v) { filters.push([k, "in", v]); return b; },
        gte(k, v) { filters.push([k, "gte", v]); return b; }, lte(k, v) { filters.push([k, "lte", v]); return b; },
        gt(k, v) { filters.push([k, "gt", v]); return b; }, lt(k, v) { filters.push([k, "lt", v]); return b; },
        or() { return b; }, order() { return b; }, limit() { return b; }, range() { return b; },
        maybeSingle() { one = true; return b; }, single() { one = true; return b; },
        insert(v) { action = "insert"; payload = v; return b; }, update(v) { action = "update"; payload = v; return b; },
        upsert(v, o) { action = "upsert"; payload = v; conflict = o?.onConflict?.split(",") ?? ["id"]; return b; },
        delete() { action = "delete"; return b; },
        then(resolve, reject) {
          let data;
          if (action === "insert") {
            data = (Array.isArray(payload) ? payload : [payload]).map((v) => ({ id: "new-" + (++seq), ...v }));
            rows.push(...data);
          } else if (action === "upsert") {
            const found = rows.find((row) => conflict.every((key) => row[key] === payload[key]));
            if (found) Object.assign(found, payload); else rows.push({ id: "new-" + (++seq), ...payload });
            data = [found ?? rows.at(-1)];
          } else if (action === "update") {
            data = rows.filter(match); for (const row of data) Object.assign(row, payload);
          } else if (action === "delete") {
            data = rows.filter(match); for (const row of data) rows.splice(rows.indexOf(row), 1);
          } else data = rows.filter(match).map((row) => ({ ...row }));
          if (action && !returning && action !== "insert") data = null;
          return Promise.resolve({ data: one ? (data?.[0] ?? null) : data, error: null }).then(resolve, reject);
        }
      };
      return b;
    }
  };
}
const fakeDb = memDb;

const hooks = registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith("@/")) return nextResolve("../../" + specifier.slice(2) + ".ts", context);
    if (context.parentURL?.endsWith(".ts") && specifier.startsWith(".")) return nextResolve(specifier + ".ts", context);
    return nextResolve(specifier, context);
  }
});
const ledgerModule = await import("../../lib/leave/ledger-db.ts");
const { recalcCarryAfter } = await import("../../lib/leave/carry.ts");
const rules = await import("../../lib/leave/rules.ts");
const calc = await import("../../lib/leave/calc.ts");
const birthday = await import("../../lib/leave/birthday.ts");
hooks.deregister();

const today = "2026-12-14";
const userId = "00000000-0000-4000-8000-000000000001";
const grant = (year, days) => ({ id: "annual-" + year, user_id: userId, kind: "annual", year, granted_on: year + "-01-01", expires_on: year + "-12-31", days });
const annual = (start, end = start, days = 1) => ({ id: "r-" + start, user_id: userId, leave_type: "annual", status: "confirmed", start_on: start, end_on: end, days });
const fixture = (requests = [annual("2026-12-01")], grants = [grant(2026, 17), grant(2027, 15)]) => fakeDb({
  leave_staff: [{ user_id: userId, hire_date: "2020-06-11", leave_date: null }],
  leave_grants: grants, leave_requests: requests, leave_holidays: [], leave_weekend_work: []
});
const guard = loadTs("lib/leave/negative-guard.ts", {
  "next/server": { NextResponse: { json: Response.json } },
  "@/lib/leave/ledger-db": { ...ledgerModule, kstToday: () => today }
});

test("마이너스 차이 계산: 늘어난 만큼만, 계산 못 하면 null", () => {
  assert.equal(guard.addedDebt(0, 2.5), 2.5);
  assert.equal(guard.addedDebt(3, 1), 0);
  assert.equal(guard.addedDebt(null, 1), null);
  assert.equal(guard.addedDebt(1, null), null);
});

test("확정된 사용이 할당보다 많아지면 마이너스로 잰다", async () => {
  assert.equal(await guard.ledgerDebt(fixture(), userId, today), 0);
  const over = fixture([annual("2026-11-02", "2026-11-20", 15), annual("2026-12-01", "2026-12-04", 4)]);
  assert.equal(await guard.ledgerDebt(over, userId, today), 2);
});

function requestsRoute(admin) {
  return loadTs("app/api/leave/requests/route.ts", {
    "next/server": { NextResponse: { json: Response.json }, after: () => undefined },
    "@/lib/leave/access": { requireLeaveUser: async () => ({ admin, user: { id: userId } }) },
    "@/lib/leave/mail": { leaveMailLive: () => false },
    "@/lib/leave/request-confirmation": { createNotionEvent: async () => "skipped", mailConfirmed: async () => {} },
    "@/lib/leave/request-overlap": { findLeaveOverlap: async () => ({ data: [], error: null }) },
    "@/lib/leave/ledger-db": { ...ledgerModule, kstToday: () => today },
    "@/lib/leave/calc": calc, "@/lib/leave/carry": { recalcCarryAfter }, "@/lib/leave/rules": rules,
    "@/lib/leave/birthday": birthday, "@/lib/leave/menstrual": {}, "@/lib/leave/annual": {}, "@/lib/leave/edit": {},
    "@/lib/leave/cert": {}, "@/lib/leave/congrats": {}, "@/lib/leave/request-edit": {}
  });
}

test("동시에 들어온 다른 신청 때문에 마이너스가 되면 확정을 거두고 409", async () => {
  const requests = [annual("2026-12-01")];
  const admin = fixture(requests);
  const from = admin.from;
  let raced = false;
  admin.from = (table) => {
    const q = from(table);
    if (table !== "leave_requests") return q;
    const insert = q.insert;
    q.insert = (...args) => {
      // 이 신청이 잔여 확인을 통과한 뒤, 저장 직전에 같은 사람의 15일 신청이 먼저 확정된다
      if (!raced) { raced = true; requests.push(annual("2026-11-02", "2026-11-20", 15)); }
      return insert.apply(q, args);
    };
    return q;
  };
  const { POST } = requestsRoute(admin);
  const response = await POST({ json: async () => ({ leaveType: "annual", startOn: "2026-12-21", endOn: "2026-12-24" }) });
  assert.equal(response.status, 409);
  const body = await response.json();
  assert.equal(body.code, "balance_changed");
  const mine = requests.find((row) => row.start_on === "2026-12-21");
  assert.ok(mine, "신청 행이 저장되어 있어야 한다");
  assert.equal(mine.status, "cancelled");
});

test("동시 신청이 없으면 그대로 확정된다", async () => {
  const requests = [annual("2026-12-01")];
  const { POST } = requestsRoute(fixture(requests));
  const response = await POST({ json: async () => ({ leaveType: "annual", startOn: "2026-12-21", endOn: "2026-12-24" }) });
  assert.equal(response.status, 200);
  assert.equal((await response.json()).status, "confirmed");
});

function grantsRoute(admin) {
  return loadTs("app/api/leave/admin/grants/route.ts", {
    "next/server": { NextResponse: { json: Response.json } },
    "@/lib/leave/access": { requireLeaveCeo: async () => ({ admin, user: { id: "ceo" } }) },
    "@/lib/leave/ledger-db": { ...ledgerModule, kstToday: () => today },
    "@/lib/leave/negative-guard": guard,
    "@/lib/leave/calc": calc, "@/lib/leave/carry": { recalcCarry: async () => undefined }, "@/lib/leave/rules": rules
  });
}

test("대표가 부여를 줄여 이미 쓴 휴가가 마이너스가 되면 「마이너스 승인」 없이는 되돌린다", async () => {
  const grants = [grant(2026, 17)];
  const admin = fixture([annual("2026-11-02", "2026-11-20", 15)], grants);
  const { PUT } = grantsRoute(admin);
  const body = { userId, year: 2026, days: 10 };
  const refused = await PUT({ json: async () => body });
  assert.equal(refused.status, 409);
  assert.equal((await refused.json()).code, "negative_confirm_required");
  assert.equal(Number(grants.find((g) => g.kind === "annual" && g.year === 2026).days), 17);

  const approved = await PUT({ json: async () => ({ ...body, confirmNegative: true }) });
  assert.equal(approved.status, 200);
  assert.equal((await approved.json()).negativeDays, 5);
});

test("다음 해 할당을 줄여 이미 잡힌 다음 해 휴가가 마이너스가 되어도 막는다", async () => {
  const grants = [grant(2026, 0), grant(2027, 15)];
  const admin = fixture([annual("2027-01-04", "2027-01-22", 15)], grants);
  const { PUT } = grantsRoute(admin);
  const refused = await PUT({ json: async () => ({ userId, year: 2027, days: 10 }) });
  assert.equal(refused.status, 409);
  assert.equal((await refused.json()).negativeDays, 5);
  assert.equal(Number(grants.find((g) => g.year === 2027).days), 15);
});

test("마이너스를 만들 수 있는 대표 · 관리자 조작은 모두 마이너스 확인을 거친다", () => {
  const read = (path) => readFileSync(new URL("../../" + path, import.meta.url), "utf8");
  for (const path of ["app/api/leave/admin/sick/route.ts", "app/api/leave/admin/grants/route.ts", "app/api/leave/admin/holidays/route.ts", "app/api/leave/weekend/ledger/route.ts", "lib/leave/weekend-edit.ts"]) {
    const source = read(path);
    assert.match(source, /confirmNegative/, path);
    assert.match(source, /negativeConfirmResponse|마이너스 승인이 필요/, path);
  }
  const requests = read("app/api/leave/requests/route.ts");
  // 병가(연차 대체)도 대신 신청한 사람이 본인 대신 급여 공제 동의를 넣을 수 없다
  assert.match(requests, /balance\.status === "requested" && targetId !== gate\.user\.id\) return/);
  assert.match(requests, /code: "balance_changed"/);
  assert.match(read("lib/leave/request-edit.ts"), /code: "balance_changed"/);
});
