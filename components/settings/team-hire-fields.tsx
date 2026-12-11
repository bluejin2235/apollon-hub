"use client";

import { useEffect, useState } from "react";

type Hire = { user_id: string; hire_date: string | null; leave_date: string | null; birthday_month?: number | null; birthday_day?: number | null; birth_date?: string | null; employee_no?: string | null };

/** 설정 > 팀원 관리 카드 안의 입사일·퇴사일 칸 (슈퍼관리자만). 저장하면 연차대장 계산이 이 입사일을 쓴다. */
export function TeamHireFields({ userId, hire, onSaved }: { userId: string; hire: Hire | undefined; onSaved: () => void }) {
  const [hireDate, setHireDate] = useState(hire?.hire_date ?? "");
  const [leaveDate, setLeaveDate] = useState(hire?.leave_date ?? "");
  const [msg, setMsg] = useState("");
  useEffect(() => {
    setHireDate(hire?.hire_date ?? "");
    setLeaveDate(hire?.leave_date ?? "");
  }, [hire?.hire_date, hire?.leave_date]);

  const [birth, setBirth] = useState(hire?.birth_date ?? "");
  const [empNo, setEmpNo] = useState(hire?.employee_no ?? "");
  useEffect(() => {
    setBirth(hire?.birth_date ?? "");
    setEmpNo(hire?.employee_no ?? "");
  }, [hire?.birth_date, hire?.employee_no]);
  const bDirty = birth !== (hire?.birth_date ?? "") || empNo !== (hire?.employee_no ?? "");

  async function saveBirthday() {
    setMsg("");
    const res = await fetch("/api/team/hire", {
      method: "PATCH",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ userId, birthDate: birth || null, employeeNo: empNo || null })
    });
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    if (res.ok) {
      setMsg("생년월일·사번을 저장했습니다.");
      onSaved();
    } else {
      setMsg(data.error ?? "저장하지 못했습니다.");
    }
  }
  const dirty = hireDate !== (hire?.hire_date ?? "") || leaveDate !== (hire?.leave_date ?? "");

  async function save() {
    setMsg("");
    const res = await fetch("/api/team/hire", {
      method: "PUT",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ userId, hireDate, leaveDate: leaveDate || null })
    });
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    if (res.ok) {
      setMsg("저장했습니다.");
      onSaved();
    } else {
      setMsg(data.error ?? "저장하지 못했습니다.");
    }
  }

  return (
    <div className="mt-3 flex flex-wrap items-end gap-2 border-t border-slate-100 pt-3 text-xs">
      <label className="flex flex-col gap-1 text-slate-600">
        입사일
        <input type="date" value={hireDate} onChange={(e) => setHireDate(e.target.value)} className="rounded-lg border border-slate-300 px-2 py-1.5 text-sm text-slate-900" />
      </label>
      <label className="flex flex-col gap-1 text-slate-600">
        퇴사일 (재직 중이면 비움)
        <input type="date" value={leaveDate} onChange={(e) => setLeaveDate(e.target.value)} className="rounded-lg border border-slate-300 px-2 py-1.5 text-sm text-slate-900" />
      </label>
      <button
        type="button"
        disabled={!hireDate || !dirty}
        onClick={() => void save()}
        className="rounded-lg bg-blue-600 px-3 py-2 text-xs font-semibold text-white disabled:bg-slate-300"
      >
        입사일 저장
      </button>
      <span className="text-[11px] text-slate-400">연차대장이 이 입사일로 올해 연차를 계산합니다.</span>
      <div className="flex w-full flex-wrap items-end gap-2 border-t border-slate-100 pt-3">
        <label className="flex flex-col gap-1 text-slate-600">
          생년월일 (양력)
          <input type="date" value={birth} onChange={(e) => setBirth(e.target.value)} className="rounded-lg border border-slate-300 px-2 py-1.5 text-sm text-slate-900" />
        </label>
        <label className="flex flex-col gap-1 text-slate-600">
          사번
          <input type="text" value={empNo} maxLength={20} onChange={(e) => setEmpNo(e.target.value)} className="w-28 rounded-lg border border-slate-300 px-2 py-1.5 text-sm text-slate-900" />
        </label>
        <button type="button" disabled={!bDirty} onClick={() => void saveBirthday()} className="rounded-lg bg-blue-600 px-3 py-2 text-xs font-semibold text-white disabled:bg-slate-300">
          생년월일·사번 저장
        </button>
        <span className="text-[11px] text-slate-400">연차대장 달력에 생일(월·일)이 해마다 자동으로 표시되고, 생일 반차 규칙에 쓰입니다. 본인과 대표만 봅니다.</span>
      </div>      {msg ? <span className="text-[11px] text-blue-700">{msg}</span> : null}
    </div>
  );
}
