import { readLeaveBody } from "@/lib/leave/json-body";
import { isLeaveStaffId } from "@/lib/leave/rules";
import { departedProfileIds, isActiveStaff } from "@/lib/leave/staff-status";
import { NextRequest, NextResponse } from "next/server";
import { requireLeaveCeo } from "@/lib/leave/access";
import { annualAllocation, carryoverExpiresOn, yearEndCarry } from "@/lib/leave/calc";
import { recalcCarry } from "@/lib/leave/carry";
import { employedAtYearStart, loadLedger } from "@/lib/leave/ledger-db";
import { addedDebt, ledgerDebt, negativeCheckFailed, negativeConfirmResponse } from "@/lib/leave/negative-guard";

export const runtime = "nodejs";

/**
 * 해 시작 연차 만들기 (대표). 직원마다 올해 할당(입사일 기준)과 이월분(지난해 남은 올해분 → 올해 6/30 소멸)을 만든다.
 * 여러 번 눌러도 안전하다(같은 직원·종류·해는 한 번만). 1년 미만 직원은 산정표가 정해질 때까지 건너뛴다 (건너뛴 사람 목록을 돌려줌).
 * dryRun=true 면 저장하지 않고 계산만 보여 준다.
 */
export async function POST(request: NextRequest) {
  const gate = await requireLeaveCeo(request);
  if ("error" in gate) return gate.error;
  const body = await readLeaveBody(request);
  if (!body) return NextResponse.json({ error: "요청 본문은 객체여야 합니다." }, { status: 400 });
  const year = Number(body.year);
  if (!Number.isInteger(year) || year < 2020 || year > 2100) return NextResponse.json({ error: "연도" }, { status: 400 });
  const dryRun = body.dryRun === true;
  const { data: employees, error } = await gate.admin.from("leave_staff").select("user_id, hire_date, leave_date");
  if (error) return NextResponse.json({ error: "직원 조회에 실패했습니다." }, { status: 500 });
  const departed = await departedProfileIds(gate.admin, employees.map(row => row.user_id));
  const staff = employees.filter(row => isLeaveStaffId(row.user_id) && !departed.has(row.user_id) &&
    isActiveStaff(row) && employedAtYearStart(row.leave_date, year));
  // recalc: 이미 만든 해의 이월·이월 마이너스를 지난해 장부 기준으로 다시 계산 (소급 입력 뒤 보정)
  if (body.recalc === true) {
    let changed = 0;
    for (const s of staff) if ((await recalcCarry(gate.admin, String(s.user_id), year)).changed) changed += 1;
    return NextResponse.json({ ok: true, recalc: true, changed });
  }

  const plan: { userId: string; annual: number | null; carry: number; debt: number }[] = [];
  const skipped: string[] = [];
  for (const s of staff) {
    const id = String(s.user_id);
    const annual = annualAllocation(String(s.hire_date), year);
    if (annual === null) skipped.push(id);
    // 지난해 말 기준 남은 「올해분(annual)」이 이월. 이월분 자체는 다시 이월하지 않는다 (법무 확인 대기 — 가정)
    const prev = await loadLedger(gate.admin, id, `${year - 1}-12-31`, { cutoff: true }).catch(() => null);
    const { carry, debt } = yearEndCarry(prev);
    plan.push({ userId: id, annual, carry, debt });
  }
  if (dryRun) return NextResponse.json({ ok: true, dryRun: true, plan, skipped });

  const rows = plan.flatMap((p) => [
    ...(p.annual !== null ? [{ user_id: p.userId, kind: "annual", year, days: p.annual, granted_on: `${year}-01-01`, expires_on: null, note: "입사일 기준 자동 계산" }] : []),
    ...(p.debt > 0 ? [{ user_id: p.userId, kind: "carried_debt", year, days: p.debt, granted_on: `${year}-01-01`, expires_on: null, note: `${year - 1} 마이너스 연차 이월 (올해 할당에서 차감, 모자라면 마이너스로 남음)` }] : []),
    ...(p.carry > 0 ? [{ user_id: p.userId, kind: "carryover", year, days: p.carry, granted_on: `${year}-01-01`, expires_on: carryoverExpiresOn(year), note: `${year - 1} 남은 연차 이월` }] : [])
  ]);
  if (rows.length > 0) {
    const { error } = await gate.admin.from("leave_grants").upsert(rows, { onConflict: "user_id,kind,year", ignoreDuplicates: true });
    if (error) return NextResponse.json({ error: "저장하지 못했습니다" }, { status: 500 });
  }
  // 이월한 사람은 지난해 올해분의 남은 일수가 이월분과 겹쳐 두 번 쓰이지 않도록 지난해 말에 소멸 처리
  const carriers = plan.filter((p) => p.carry > 0).map((p) => p.userId);
  if (carriers.length > 0) {
    await gate.admin.from("leave_grants").update({ expires_on: `${year - 1}-12-31` }).eq("kind", "annual").eq("year", year - 1).in("user_id", carriers).is("expires_on", null);
  }
  return NextResponse.json({ ok: true, created: rows.length, skipped });
}

/**
 * 올해 할당 직접 입력 (대표). 계산기 주석: 전년 8할 미만 출근자 · 연도 중 휴직자 · 1년 미만 근속자는
 * 자동 계산과 다르면 관리자가 직접 입력한다. 같은 직원·해의 올해 할당(annual)을 덮어쓴다.
 */
export async function PUT(request: NextRequest) {
  const gate = await requireLeaveCeo(request);
  if ("error" in gate) return gate.error;
  const body = await readLeaveBody(request);
  if (!body) return NextResponse.json({ error: "요청 본문은 객체여야 합니다." }, { status: 400 });
  const userId = String(body.userId ?? "");
  const year = Number(body.year);
  const days = Number(body.days);
  if (!/^[0-9a-f-]{36}$/i.test(userId)) return NextResponse.json({ error: "직원 값" }, { status: 400 });
  if (!Number.isInteger(year) || year < 2020 || year > 2100) return NextResponse.json({ error: "연도" }, { status: 400 });
  if (!Number.isFinite(days) || days < 0 || days > 40 || Math.round(days * 4) !== days * 4) return NextResponse.json({ error: "일수(0.25 단위, 0~40)" }, { status: 400 });
  const { data: person } = await gate.admin.from("leave_staff").select("hire_date, leave_date").eq("user_id", userId).maybeSingle();
  if (!person || !isLeaveStaffId(userId.toLowerCase()) || !isActiveStaff(person) || (await departedProfileIds(gate.admin, [userId])).has(userId.toLowerCase()) || !employedAtYearStart(person.leave_date, year)) {
    return NextResponse.json({ error: "재직 중인 직원을 선택해 주세요." }, { status: 400 });
  }
  // 할당을 줄여 이미 확정된 휴가가 마이너스가 되면 대표가 「마이너스 승인」을 확인해야 남긴다 (빈틈 점검 12-23)
  const previous = await gate.admin.from("leave_grants").select("id, days, granted_on, expires_on, note").eq("user_id", userId).eq("kind", "annual").eq("year", year).maybeSingle();
  if (previous.error) return NextResponse.json({ error: "기존 할당을 확인하지 못했습니다." }, { status: 500 });
  const debtBefore = await ledgerDebt(gate.admin, userId, undefined, `${year}-12-31`);
  const { error } = await gate.admin.from("leave_grants").upsert(
    { user_id: userId, kind: "annual", year, days, granted_on: `${year}-01-01`, expires_on: null, note: "대표가 직접 입력" },
    { onConflict: "user_id,kind,year" }
  );
  if (error) return NextResponse.json({ error: "저장하지 못했습니다" }, { status: 500 });
  const added = addedDebt(debtBefore, await ledgerDebt(gate.admin, userId, undefined, `${year}-12-31`));
  if (added === null || (added > 0 && body.confirmNegative !== true)) {
    if (previous.data) await gate.admin.from("leave_grants").update({ days: previous.data.days, granted_on: previous.data.granted_on, expires_on: previous.data.expires_on, note: previous.data.note }).eq("id", previous.data.id);
    else await gate.admin.from("leave_grants").delete().eq("user_id", userId).eq("kind", "annual").eq("year", year);
    return added === null ? negativeCheckFailed() : negativeConfirmResponse(added);
  }
  return NextResponse.json({ ok: true, ...(added > 0 ? { negativeDays: added } : {}) });
}
