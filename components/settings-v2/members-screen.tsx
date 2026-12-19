"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Avatar } from "@/components/org/avatar";
import { Lock } from "lucide-react";
import { useEscClose } from "@/lib/ui/use-esc-close";
import { JobTitleSelect } from "@/components/settings-v2/job-title-select";
import { isActiveStaff, kstToday } from "@/lib/leave/staff-status";
import {
  Field,
  Notice,
  ScreenTitle,
  ghostBtn,
  inputCls,
  primaryBtn,
  roleLabel
} from "@/components/settings-v2/ui";
import { authedFetch, readApiError, useOrgDirectory } from "@/lib/org/use-directory";
import type { OrgDirectory, OrgMember, OrgRole, OrgUnit } from "@/lib/org/types";

type HireRow = { user_id: string; hire_date: string | null; leave_date: string | null; birthday_month: number | null; birthday_day: number | null; birth_date?: string | null; employee_no?: string | null };

const ROLES: OrgRole[] =["멤버", "중간관리자", "슈퍼관리자"];

export function unitOptions(units: OrgUnit[]): Array<{ id: string; label: string }> {
  const parts = units.filter((unit) => unit.parent_id === null).sort((a, b) => a.sort - b.sort);
  const out: Array<{ id: string; label: string }> = [];
  for (const part of parts) {
    const teams = units.filter((unit) => unit.parent_id === part.id).sort((a, b) => a.sort - b.sort);
    out.push({ id: part.id, label: part.name });
    for (const team of teams) out.push({ id: team.id, label: `${part.name} ▸ ${team.name}` });
  }
  return out;
}

function unitLabel(directory: OrgDirectory, member: OrgMember): string {
  const found = unitOptions(directory.units).find((option) => option.id === member.org_unit_id);
  return found?.label ?? (member.department || "-");
}

function RoleChips({ value, onChange }: { value: OrgRole; onChange: (role: OrgRole) => void }) {
  return (
    <div className="flex flex-wrap gap-2" role="group" aria-label="역할">
      {ROLES.map((role) => (
        <button
          key={role}
          type="button"
          onClick={() => onChange(role)}
          aria-pressed={value === role}
          className={`rounded-lg px-3 py-1.5 text-sm font-medium ${
            value === role ? "bg-violet-100 text-violet-800" : "bg-slate-100 text-slate-700"
          }`}
        >
          {roleLabel(role)}
        </button>
      ))}
    </div>
  );
}

function TempPassword({ value }: { value: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="rounded-xl border border-apollon-200 bg-apollon-50 p-3 text-sm">
      <p className="text-xs text-slate-600">임시 비밀번호 (메일은 보내지 않습니다. 직접 전달해 주세요)</p>
      <div className="mt-2 flex items-center justify-between gap-2">
        <code className="rounded border border-slate-200 bg-white px-2 py-1 text-apollon-800">{value}</code>
        <button
          type="button"
          className="rounded-md border border-slate-300 bg-white px-2 py-1 text-xs"
          onClick={async () => {
            await navigator.clipboard.writeText(value);
            setCopied(true);
          }}
        >
          {copied ? "복사됨" : "복사"}
        </button>
      </div>
    </div>
  );
}

function InviteDialog({ directory, onClose, onDone }: { directory: OrgDirectory; onClose: () => void; onDone: () => void }) {
  const options = useMemo(() => unitOptions(directory.units), [directory.units]);
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [jobTitle, setJobTitle] = useState("");
  const [unitId, setUnitId] = useState(options[0]?.id ?? "");
  const [department, setDepartment] = useState("");
  const [role, setRole] = useState<OrgRole>("멤버");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [tempPassword, setTempPassword] = useState("");
  useEscClose(onClose);

  const orgReady = directory.orgReady && options.length > 0;

  const submit = async () => {
    setError("");
    const unit = options.find((option) => option.id === unitId);
    const dept = orgReady ? (unit?.label.split(" ▸ ").pop() ?? "") : department.trim();
    if (!email.trim() || !name.trim() || !dept) {
      setError("이메일 · 이름 · 소속을 모두 입력해 주세요.");
      return;
    }
    setBusy(true);
    const res = await authedFetch("/api/team/invite", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email,
        name,
        department: dept,
        role,
        job_title: jobTitle,
        org_unit_id: orgReady ? unitId : undefined
      })
    });
    setBusy(false);
    if (!res.ok) {
      setError(await readApiError(res, "초대에 실패했습니다."));
      return;
    }
    const json = (await res.json()) as { temporaryPassword?: string };
    setTempPassword(json.temporaryPassword ?? "");
    onDone();
  };

  return (
    <div className="fixed inset-0 z-[65] flex items-start justify-center overflow-y-auto bg-slate-900/40 p-4" role="dialog" aria-modal aria-label="구성원 초대">
      <div className="mt-10 w-full max-w-[520px] rounded-2xl border border-slate-200 bg-white p-5 shadow-xl md:p-6">
        <h2 className="text-lg font-bold text-slate-900">구성원 초대</h2>
        <p className="mb-4 mt-1 text-xs text-slate-500">초대하면 임시 비밀번호가 만들어지고, 처음 로그인 때 바꿉니다. (가입 화면은 없음)</p>
        <div className="space-y-3">
          <Field label="이메일">
            <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} className={inputCls} placeholder="newmember@apollonworks.com" />
          </Field>
          <Field label="이름">
            <input value={name} onChange={(e) => setName(e.target.value)} className={inputCls} maxLength={40} />
          </Field>
          <Field label="직책">
            <JobTitleSelect value={jobTitle} stored={null} onChange={setJobTitle} />
          </Field>
          {orgReady ? (
            <Field label="파트 → 팀">
              <select value={unitId} onChange={(e) => setUnitId(e.target.value)} className={inputCls}>
                {options.map((option) => (
                  <option key={option.id} value={option.id}>
                    {option.label}
                  </option>
                ))}
              </select>
            </Field>
          ) : (
            <Field label="소속(부서)" hint="조직도 표가 준비되면 파트 → 팀 목록에서 고르게 됩니다.">
              <input value={department} onChange={(e) => setDepartment(e.target.value)} className={inputCls} />
            </Field>
          )}
          <Field label="역할">
            <RoleChips value={role} onChange={setRole} />
          </Field>
        </div>
        {error ? (
          <div className="mt-3">
            <Notice tone="error">{error}</Notice>
          </div>
        ) : null}
        {tempPassword ? (
          <div className="mt-3">
            <TempPassword value={tempPassword} />
          </div>
        ) : null}
        <div className="mt-4 flex gap-2">
          {!tempPassword ? (
            <button type="button" className={primaryBtn} onClick={() => void submit()} disabled={busy}>
              {busy ? "초대 중…" : "초대 보내기"}
            </button>
          ) : null}
          <button type="button" className={ghostBtn} onClick={onClose}>
            {tempPassword ? "닫기" : "취소"}
          </button>
        </div>
      </div>
    </div>
  );
}

function LockedLabel({ text, lock }: { text: string; lock: string }) {
  return (
    <span className="mb-1.5 flex items-center gap-2 text-xs font-semibold text-slate-700">
      {text}
      <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-medium text-slate-600">
        <Lock size={10} aria-hidden /> {lock}
      </span>
    </span>
  );
}

function DetailDialog({
  directory,
  member,
  selfId,
  hire,
  onClose,
  onSaved
}: {
  directory: OrgDirectory;
  member: OrgMember;
  selfId: string | null;
  hire: HireRow | undefined;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [name, setName] = useState(member.name);
  const [jobTitle, setJobTitle] = useState(member.job_title ?? "");
  const [phone, setPhone] = useState(member.phone ?? "");
  const [phonePublic, setPhonePublic] = useState(member.phone_public || !member.phone);
  const [unitId, setUnitId] = useState(member.org_unit_id ?? "");
  const [role, setRole] = useState<OrgRole>(member.role);
  const [status, setStatus] = useState(member.status);
  const [leaveDate, setLeaveDate] = useState(hire?.leave_date ?? "");
  const [hireDate, setHireDate] = useState(hire?.hire_date ?? "");
  const [birth, setBirth] = useState(hire?.birth_date ?? "");
  const [empNo, setEmpNo] = useState(hire?.employee_no ?? "");
  const [hireMissing, setHireMissing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ tone: "ok" | "error" | "warn"; text: string } | null>(null);
  const [tempPassword, setTempPassword] = useState("");
  useEscClose(onClose);
  // 「저장했습니다」 안내는 2~3초 보이고 사라진다 (오류는 그대로 둔다)
  useEffect(() => {
    if (message?.tone !== "ok") return;
    const timer = window.setTimeout(() => setMessage(null), 3000);
    return () => window.clearTimeout(timer);
  }, [message]);

  const hireJson = async (method: "PUT" | "PATCH", body: Record<string, unknown>, failText: string): Promise<string | null> => {
    const res = await fetch("/api/team/hire", {
      method,
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ userId: member.id, ...body })
    });
    if (res.ok) return null;
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    return data.error ?? failText;
  };

  /** 한 번의 [저장]: 입사일 → 생년월일·사번 → 프로필(퇴사면 퇴사일까지). 입사일이 먼저 들어가야 퇴사 처리가 된다. */
  const save = async () => {
    setMessage(null);
    setHireMissing(false);
    const savedHire = hire?.hire_date ?? "";
    if (status === "퇴사" && !hireDate) {
      setHireMissing(true);
      setMessage({ tone: "error", text: "입사일을 먼저 넣어 주세요." });
      return;
    }
    if (status === "퇴사" && member.status !== "퇴사" && !window.confirm(`${member.name} 님을 ${leaveDate}자로 퇴사 처리할까요? 더 이상 로그인할 수 없습니다.`)) return;
    setBusy(true);
    const done: string[] = [];
    const stop = (text: string) => {
      setBusy(false);
      setMessage({ tone: "error", text: done.length ? `${done.join(" · ")}은(는) 저장했지만, ${text}` : text });
      if (done.length) onSaved();
    };
    if (hireDate !== savedHire) {
      if (!hireDate) return stop("입사일은 비울 수 없습니다.");
      const failed = await hireJson("PUT", { hireDate }, "입사일을 저장하지 못했습니다.");
      if (failed) return stop(failed);
      done.push("입사일");
    }
    if (birth !== (hire?.birth_date ?? "") || empNo !== (hire?.employee_no ?? "")) {
      const failed = await hireJson("PATCH", { birthDate: birth || null, employeeNo: empNo || null }, "생년월일·사번을 저장하지 못했습니다.");
      if (failed) return stop(failed);
      done.push("생년월일·사번");
    }
    const body: Record<string, unknown> = { name, job_title: jobTitle, phone, phone_public: phonePublic, role, status };
    if (directory.orgReady) body.org_unit_id = unitId || null;
    if (status === "퇴사") body.leave_date = leaveDate;
    const res = await authedFetch(`/api/admin/members/${member.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body)
    });
    if (!res.ok) {
      const text = await readApiError(res, "저장에 실패했습니다.");
      if (text.includes("입사일을 먼저")) setHireMissing(true);
      return stop(text);
    }
    setBusy(false);
    setMessage({ tone: "ok", text: status === "퇴사" && member.status !== "퇴사" ? "퇴사 처리했습니다." : "저장했습니다." });
    onSaved();
  };

  const issue = async (action: "reset-password" | "resend-invite") => {
    setBusy(true);
    setMessage(null);
    const res = await authedFetch(`/api/admin/members/${member.id}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action })
    });
    setBusy(false);
    if (!res.ok) {
      setMessage({ tone: "error", text: await readApiError(res, "처리에 실패했습니다.") });
      return;
    }
    setTempPassword(((await res.json()) as { temporaryPassword: string }).temporaryPassword);
  };

  return (
    <div className="fixed inset-0 z-[65] flex items-start justify-center overflow-y-auto bg-slate-900/40 p-4" role="dialog" aria-modal aria-label="구성원 상세">
      <div className="mt-10 w-full max-w-[520px] rounded-2xl border border-slate-200 bg-white p-5 shadow-xl md:p-6">
        <div className="mb-4 flex items-center gap-3">
          <Avatar name={member.name} photoUrl={member.photo_url} sizeClass="h-12 w-12" textClass="text-lg" />
          <div className="min-w-0">
            <h2 className="truncate text-lg font-bold text-slate-900">구성원 상세 ({member.name})</h2>
            <p className="truncate text-xs text-slate-500">{member.email} · 관리자가 고치기</p>
          </div>
        </div>
        <div className="space-y-3">
          <Field label="이름">
            <input value={name} onChange={(e) => setName(e.target.value)} className={inputCls} maxLength={40} />
          </Field>
          <Field label="직책">
            <JobTitleSelect value={jobTitle} stored={member.job_title} onChange={setJobTitle} />
          </Field>
          <Field label="휴대폰" hint="휴대폰 번호는 모두 공개가 기본입니다. 숨기는 것은 슈퍼관리자만 여기서 바꿉니다.">
            <input value={phone} onChange={(e) => setPhone(e.target.value)} className={inputCls} maxLength={20} inputMode="tel" />
            <label className="mt-1.5 flex items-center gap-2 text-xs text-slate-700">
              <input type="checkbox" checked={phonePublic} onChange={(e) => setPhonePublic(e.target.checked)} />
              프로필 카드 · 조직도에 공개
            </label>
          </Field>
          <Field label="소속 (파트 → 팀)" hint={directory.orgReady ? undefined : "조직도 표가 준비되면 바꿀 수 있습니다."}>
            <select value={unitId} onChange={(e) => setUnitId(e.target.value)} disabled={!directory.orgReady} className={inputCls}>
              <option value="">{directory.orgReady ? "소속 미지정" : member.department || "-"}</option>
              {unitOptions(directory.units).map((option) => (
                <option key={option.id} value={option.id}>
                  {option.label}
                </option>
              ))}
            </select>
          </Field>
          <Field label="역할">
            <RoleChips value={role} onChange={setRole} />
          </Field>
          <Field label="상태">
            <select value={status} onChange={(e) => setStatus(e.target.value as OrgMember["status"])} className={inputCls}>
              <option value="근무">근무</option>
              <option value="휴직">휴직</option>
              <option value="퇴사" disabled={member.id === selfId && member.status !== "퇴사"}>
                퇴사
              </option>
            </select>
          </Field>
          {status === "퇴사" && <Field label="퇴사일 (필수)">
            <input type="date" required value={leaveDate} onChange={(e) => setLeaveDate(e.target.value)} className={inputCls} />
          </Field>}

          {/* 입사일·생년월일·사번 (연차대장과 같은 칸 leave_staff). 아래 [저장] 하나로 함께 저장 */}
          <div className="space-y-3 border-t border-slate-100 pt-3">
            <div>
              <LockedLabel text="입사일" lock="대표만 수정" />
              <input
                type="date"
                value={hireDate}
                onChange={(e) => {
                  setHireDate(e.target.value);
                  setHireMissing(false);
                }}
                aria-label="입사일"
                aria-invalid={hireMissing}
                className={`${inputCls} ${hireMissing ? "border-rose-500 ring-2 ring-rose-200" : ""}`}
              />
              {hireMissing ? (
                <p className="mt-1 text-xs font-semibold text-rose-700">입사일을 먼저 넣어 주세요</p>
              ) : (
                <p className="mt-1 text-xs text-slate-500">연차대장이 이 입사일로 올해 연차를 계산합니다.</p>
              )}
            </div>
            <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
              <div>
                <LockedLabel text="생년월일 (양력)" lock="본인·대표만" />
                <input type="date" value={birth} onChange={(e) => setBirth(e.target.value)} aria-label="생년월일 (양력)" className={inputCls} />
              </div>
              <div>
                <LockedLabel text="사번" lock="대표만 수정" />
                <input value={empNo} maxLength={20} onChange={(e) => setEmpNo(e.target.value)} aria-label="사번" className={inputCls} />
              </div>
            </div>
            <p className="text-xs text-slate-500">연차대장 달력에 생일(월·일)이 해마다 자동으로 표시되고, 생일 반차 규칙에 쓰입니다. 본인과 대표만 봅니다.</p>
          </div>

          <div className="space-y-2 border-t border-slate-100 pt-3">
            <p className="text-xs font-semibold text-slate-700">계정 관리</p>
            <div className="grid gap-2 sm:grid-cols-2">
              <button type="button" className={ghostBtn} onClick={() => void issue("reset-password")} disabled={busy}>
                비밀번호 초기화
              </button>
              <button type="button" className={ghostBtn} onClick={() => void issue("resend-invite")} disabled={busy}>
                초대 다시 보내기
              </button>
            </div>
          </div>
        </div>

        {message ? (
          <div className="mt-3">
            <Notice tone={message.tone}>{message.text}</Notice>
          </div>
        ) : null}
        {tempPassword ? (
          <div className="mt-3">
            <TempPassword value={tempPassword} />
          </div>
        ) : null}

        <div className="mt-4 flex justify-end gap-2 border-t border-slate-100 pt-4">
          <button type="button" className={ghostBtn} onClick={onClose}>
            닫기
          </button>
          <button type="button" className={primaryBtn} onClick={() => void save()} disabled={busy || (status === "퇴사" && !leaveDate)}>
            {busy ? "저장 중…" : "저장"}
          </button>
        </div>
      </div>
    </div>
  );
}

/** 구성원 관리 — 슈퍼관리자 첫 화면: 목록 · 초대 · 역할 */
export function MembersScreen({ selfId }: { selfId: string | null }) {
  const { directory, loading, error, reload } = useOrgDirectory(true, { admin: true });
  const [keyword, setKeyword] = useState("");
  const [invite, setInvite] = useState(false);
  const [detailId, setDetailId] = useState<string | null>(null);
  // 저장 뒤 다시 불러온 새 값을 보여 주려고, 눌렀던 줄이 아니라 지금 목록에서 찾는다.
  const detail = detailId ? (directory?.members.find((member) => member.id === detailId) ?? null) : null;
  const setDetail = (member: OrgMember | null) => setDetailId(member?.id ?? null);
  const [employment, setEmployment] = useState<"재직" | "퇴사" | "전체">("재직");
  const [hires, setHires] = useState<HireRow[]>([]);

  const loadHires = useCallback(async () => {
    const res = await fetch("/api/team/hire", { credentials: "same-origin" });
    if (!res.ok) return;
    setHires(((await res.json()) as { hires?: HireRow[] }).hires ?? []);
  }, []);
  useEffect(() => {
    void loadHires();
  }, [loadHires]);

  const today = kstToday();
  const departed = useMemo(
    () => new Set(hires.filter(({ leave_date }) => !isActiveStaff({ leave_date }, today)).map((row) => row.user_id)),
    [hires, today]
  );

  // 퇴사 판정: 상태 퇴사 · 서버가 알려 준 퇴사일 지남(departed) · 입사 정보 조회로 찾은 퇴사일 지남. 어느 하나라도 맞으면 퇴사.
  const isFormer = useCallback(
    (member: OrgMember) => departed.has(member.id) || member.status === "퇴사" || Boolean(member.departed),
    [departed]
  );
  const rows = useMemo(() => {
    const list = directory?.members ?? [];
    const q = keyword.trim().toLowerCase();
    return list.filter((member) => {
      const former = isFormer(member);
      if (employment !== "전체" && former !== (employment === "퇴사")) return false;
      if (!q) return true;
      return (
        member.name.toLowerCase().includes(q) ||
        member.department.toLowerCase().includes(q) ||
        (member.job_title ?? "").toLowerCase().includes(q) ||
        member.email.toLowerCase().includes(q)
      );
    });
  }, [directory, keyword, employment, isFormer]);
  const active = (directory?.members ?? []).filter((member) => member.status === "근무" && !isFormer(member)).length;

  return (
    <>
      <ScreenTitle>구성원 관리</ScreenTitle>
      {error ? <Notice tone="error">{error}</Notice> : null}
      {loading && !directory ? <p className="text-sm text-slate-500">불러오는 중…</p> : null}
      {directory ? (
        <>
          <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <span className="rounded-lg bg-emerald-100 px-3 py-1 text-sm font-semibold text-emerald-800">정상 {active}</span>
              <div role="group" aria-label="재직 구분" className="flex w-fit rounded-xl border border-slate-200 bg-slate-100 p-1 text-sm">
                {(["재직", "퇴사", "전체"] as const).map((value) => (
                  <button
                    type="button"
                    key={value}
                    aria-pressed={employment === value}
                    onClick={() => setEmployment(value)}
                    className={`rounded-lg px-3 py-1 ${employment === value ? "bg-white font-bold text-slate-900 shadow-sm" : "text-slate-600"}`}
                  >
                    {value}
                  </button>
                ))}
              </div>
            </div>
            <div className="flex items-center gap-2">
              <input
                value={keyword}
                onChange={(e) => setKeyword(e.target.value)}
                placeholder="이름·소속 검색"
                className={`${inputCls} w-44 md:w-60`}
              />
              <button type="button" className={primaryBtn} onClick={() => setInvite(true)}>
                + 초대
              </button>
            </div>
          </div>

          {/* PC: 표 */}
          <div className="hidden overflow-x-auto rounded-2xl border border-slate-200 bg-white md:block">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 text-xs text-slate-500">
                <tr>
                  <th className="px-4 py-2.5">구성원</th>
                  <th className="px-4 py-2.5">직책</th>
                  <th className="px-4 py-2.5">소속</th>
                  <th className="px-4 py-2.5">역할</th>
                  <th className="px-4 py-2.5">상태</th>
                  <th className="px-4 py-2.5" />
                </tr>
              </thead>
              <tbody>
                {rows.map((member) => (
                  <tr key={member.id} className="cursor-pointer border-t border-slate-100 hover:bg-slate-50" onClick={() => setDetail(member)}>
                    <td className="px-4 py-2.5">
                      <span className="flex items-center gap-3">
                        <Avatar name={member.name} photoUrl={member.photo_url} sizeClass="h-8 w-8" textClass="text-xs" />
                        <span className="font-semibold text-slate-900">{member.name}</span>
                      </span>
                    </td>
                    <td className="px-4 py-2.5 text-slate-700">{member.job_title ?? "-"}</td>
                    <td className="px-4 py-2.5 text-slate-700">{unitLabel(directory, member)}</td>
                    <td className="px-4 py-2.5">
                      <span className={`rounded px-2 py-0.5 text-xs font-semibold ${member.role === "슈퍼관리자" ? "bg-emerald-100 text-emerald-800" : "bg-slate-100 text-slate-700"}`}>
                        {roleLabel(member.role)}
                      </span>
                    </td>
                    <td className="px-4 py-2.5">
                      {isFormer(member) ? (
                        <span className="rounded bg-slate-200 px-2 py-0.5 text-xs font-semibold text-slate-700">퇴사</span>
                      ) : (
                        <span className="rounded bg-emerald-100 px-2 py-0.5 text-xs font-semibold text-emerald-800">{member.status === "근무" ? "정상" : member.status}</span>
                      )}
                    </td>
                    <td className="px-4 py-2.5 text-right text-slate-400">…</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* 휴대폰: 카드 */}
          <div className="space-y-2 md:hidden">
            {rows.map((member) => (
              <button
                key={member.id}
                type="button"
                onClick={() => setDetail(member)}
                className="flex w-full items-center gap-3 rounded-2xl border border-slate-200 bg-white p-3 text-left"
              >
                <Avatar name={member.name} photoUrl={member.photo_url} sizeClass="h-10 w-10" />
                <span className="min-w-0 flex-1">
                  <span className="flex min-w-0 items-center gap-2">
                    <span className="min-w-0 truncate font-bold text-slate-900">{member.name}</span>
                    <span className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-semibold ${member.role === "슈퍼관리자" ? "bg-emerald-100 text-emerald-800" : "bg-slate-100 text-slate-700"}`}>
                      {roleLabel(member.role)}
                    </span>
                    {isFormer(member) ? <span className="shrink-0 rounded bg-slate-200 px-1.5 py-0.5 text-[10px] font-semibold text-slate-700">퇴사</span> : null}
                  </span>
                  <span className="block truncate text-xs text-slate-600">
                    {[member.job_title, unitLabel(directory, member)].filter(Boolean).join(" · ")}
                  </span>
                </span>
              </button>
            ))}
          </div>

          {rows.length === 0 ? <p className="mt-4 text-sm text-slate-500">찾는 구성원이 없습니다.</p> : null}
          {!directory.orgReady ? (
            <div className="mt-4">
              <Notice tone="warn">조직도 표 · 직책 · 사진 칸이 아직 DB에 준비되지 않아 일부 항목은 저장되지 않습니다.</Notice>
            </div>
          ) : null}

          {invite ? <InviteDialog directory={directory} onClose={() => setInvite(false)} onDone={() => void reload({ keep: true })} /> : null}
          {detail ? (
            <DetailDialog
              key={detail.id}
              directory={directory}
              member={detail}
              selfId={selfId}
              hire={hires.find((row) => row.user_id === detail.id)}
              onClose={() => setDetail(null)}
              onSaved={() => { void reload({ keep: true }); void loadHires(); }}
            />
          ) : null}
        </>
      ) : null}
    </>
  );
}
