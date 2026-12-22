import assert from "node:assert/strict";
import { test } from "node:test";
import { loadTs } from "../luna/helpers.cjs";

/** 내 정보 저장: 관리자가 숨긴 번호는 다시 공개되지 않고, 새로 넣는 번호만 기본 공개 (12-19 코덱스 검토 3) */
function run(existing, raceRow) {
  let row = existing ? { ...existing } : null;
  const svc = {
    from(table) {
      if (table !== "profile_contacts") {
        const q = { select: () => q, eq: () => q, maybeSingle: async () => ({ data: { job_title: null }, error: null }), update: () => ({ eq: async () => ({ error: null }) }) };
        return q;
      }
      return {
        select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: row ? { ...row } : null, error: null }) }) }),
        insert: async (r) => {
          if (raceRow) { row = { ...raceRow }; return { error: { code: "23505" } }; }
          row = { ...r }; return { error: null };
        },
        update(patch) {
          const filters = [];
          const apply = () => {
            if (!row || !filters.every((f) => f(row))) return [];
            row = { ...row, ...patch };
            return [{ user_id: row.user_id }];
          };
          const chain = {
            eq: () => chain,
            is: (col, val) => { filters.push((r) => (r[col] ?? null) === val); return chain; },
            select: async () => ({ data: apply(), error: null }),
            then: (resolve) => { apply(); resolve({ error: null }); }
          };
          return chain;
        }
      };
    }
  };
  const route = loadTs("app/api/me/profile/route.ts", {
    "next/server": { NextResponse: class { static json(body, init) { return { body, status: init?.status ?? 200 }; } } },
    "@/lib/org/job-titles": { acceptableJobTitle: () => true },
    "@/lib/org/leader-server": { computeIsLeader: async () => null },
    "@/lib/org/server": {
      cleanPhone: (v) => (typeof v === "string" && v ? v : null),
      cleanText: (v) => (typeof v === "string" ? v : null),
      jsonError: (error, status) => ({ body: { error }, status }),
      loadDirectory: async () => ({}),
      requireActor: async () => ({ actor: { id: "me" }, svc })
    }
  });
  return { route, get: () => row };
}

const body = (phone) => ({ json: async () => ({ name: "가상", job_title: "", phone }) });

test("관리자가 숨긴 번호는 본인 저장(번호 바꿈 포함)으로 공개되지 않는다", async () => {
  for (const phone of ["010-1111-2222", "010-9999-0000"]) {
    const { route, get } = run({ user_id: "me", phone: "010-1111-2222", phone_public: false });
    await route.PUT(body(phone));
    assert.equal(get().phone_public, false);
    assert.equal(get().phone, phone);
  }
});

test("처음 넣는 번호는 공개, 이미 공개된 번호는 공개 유지", async () => {
  for (const existing of [null, { user_id: "me", phone: null, phone_public: false }, { user_id: "me", phone: "010-3333-4444", phone_public: true }]) {
    const { route, get } = run(existing);
    await route.PUT(body("010-5555-6666"));
    assert.equal(get().phone_public, true);
  }
});

test("조회 뒤 다른 요청이 빈 행을 먼저 만들어도 새 번호는 공개, 숨긴 번호 행이면 숨김 유지", async () => {
  const a = run(null, { user_id: "me", phone: null, phone_public: false });
  await a.route.PUT(body("010-1212-3434"));
  assert.equal(a.get().phone_public, true);
  const b = run(null, { user_id: "me", phone: "010-0000-1111", phone_public: false });
  await b.route.PUT(body("010-1212-3434"));
  assert.equal(b.get().phone_public, false);
});