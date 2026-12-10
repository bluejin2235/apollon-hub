"use client";

import { useEffect, useState } from "react";

type Hire = { user_id: string; hire_date: string | null; leave_date: string | null; birthday_month?: number | null; birthday_day?: number | null };

/** 설정 > 팀원 관리 카드 안의 입사일·퇴사일 칸 (슈퍼관리자만). 저장하면 연차대장 계산이 이 입사일을 쓴다. */
export function TeamHireFields({ userId, hire, onSaved }: { userId: string; hire: Hire | undefined; onSaved: () => void }) {
  const [hireDate, setHireDate] = useState(hire?.hire_date ?? "");
  const [leaveDate, setLeaveDate] = useState(hire?.leave_date ?? "");
  const [msg, setMsg] = useState("");
  useEffect(() => {
    setHireDate(hire?.hire_date ?? "");
    setLeaveDate(hire?.leave_date ?? "");
  }, [hire?.hire_date, hire?.leave_date]);

  const [bMonth, setBMonth] = useState(hire?.birthday_month ? String(hire.birthday_month) : "");
  const [bDay, setBDay] = useState(hire?.birthday_day ? String(hire.birthday_day) : "");
  useEffect(() => {
    setBMonth(hire?.birthday_month ? String(hire.birthday_month) : "");
    setBDay(hire?.birthday_day ? String(hire.birthday_day) : "");
  }, [hire?.birthday_month, hire?.birthday_day]);
  const bDirty = bMonth !== (hire?.birthday_month ? String(hire.birthday_month) : "") || bDay !== (hire?.birthday_day ? String(hire.birthday_day) : "");

  async function saveBirthday() {
    setMsg("");
    const res = await fetch("/api/team/hire", {
      method: "PATCH",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ userId, month: bMonth || null, day: bDay || null })
    });
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    if (res.ok) {
      setMsg("생일을 저장했습니다.");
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
          생일 월
          <select value={bMonth} onChange={(e) => setBMonth(e.target.value)} className="rounded-lg border border-slate-300 px-2 py-1.5 text-sm text-slate-900">
            <option value="">선택</option>
            {Array.from({ length: 12 }, (_, i) => (
              <option key={i + 1} value={String(i + 1)}>{i + 1}월</option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-slate-600">
          생일 일
          <select value={bDay} onChange={(e) => setBDay(e.target.value)} className="rounded-lg border border-slate-300 px-2 py-1.5 text-sm text-slate-900">
            <option value="">선택</option>
            {Array.from({ length: 31 }, (_, i) => (
              <option key={i + 1} value={String(i + 1)}>{i + 1}일</option>
            ))}
          </select>
        </label>
        <button type="button" disabled={!bDirty || (!!bMonth !== !!bDay)} onClick={() => void saveBirthday()} className="rounded-lg bg-blue-600 px-3 py-2 text-xs font-semibold text-white disabled:bg-slate-300">
          생일 저장
        </button>
        <span className="text-[11px] text-slate-400">생일 반차 규칙(생일 당일 오후)에 쓰이며, 월·일만 저장합니다.</span>
      </div>
      {msg ? <span className="text-[11px] text-blue-700">{msg}</span> : null}
    </div>
  );
}
