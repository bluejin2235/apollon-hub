"use client";

import { fetchWithTimeout } from "@/components/leave-annual/fetch-timeout";
import "./project-sheet.css";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { nextProjectCode, PROJECT_TYPES } from "@/components/leave-annual/project-codes";

type Project = {
  id: string;
  code: string;
  name: string;
  type: string;
  status: string;
  note: string | null;
  sv_user_id: string | null;
  cd_user_id: string | null;
};

type Staff = { id: string; name: string; position: string | null };

const field = "min-w-0 rounded-lg border border-violet-200 bg-white px-2.5 py-2 text-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-violet-600";
const primary = "min-h-11 rounded-lg bg-violet-700 px-4 py-2 text-sm font-semibold text-white hover:bg-violet-800 disabled:opacity-50";
const statusColors: Record<string, string> = {
  상시: "bg-violet-100 text-violet-800",
  진행중: "bg-emerald-100 text-emerald-800",
  종료: "bg-slate-100 text-slate-600",
  예정: "bg-amber-100 text-amber-800"
};

function yearNow() {
  return new Intl.DateTimeFormat("en", { timeZone: "Asia/Seoul", year: "numeric" }).format(new Date()).slice(-2);
}

function blankProject() {
  return { year: yearNow(), typeCode: "", name: "", status: "진행중", svUserId: "", cdUserId: "" };
}

async function call(path: string, method?: string, body?: unknown) {
  try {
    return await fetchWithTimeout(path, {
      method,
      cache: "no-store",
      headers: body ? { "Content-Type": "application/json" } : undefined,
      body: body ? JSON.stringify(body) : undefined
    }, async (res) => {
      const data = await res.json().catch(() => ({}));
      return { ok: res.ok, status: res.status, data };
    });
  } catch {
    return { ok: false, status: 0, data: { error: "서버에 연결하지 못했습니다. 다시 시도해 주세요." } };
  }
}

function StaffSelect({ label, staff, value, onChange, compact = false }: {
  label: string; staff: Staff[]; value: string; onChange: (id: string) => void; compact?: boolean;
}) {
  return (
    <select aria-label={label} className={`${field} ${compact ? "w-20" : "w-full"}`} value={value} onChange={(e) => onChange(e.target.value)}>
      <option value="">선택</option>
      {value && !staff.some((person) => person.id === value) ? <option value={value}>기존 담당자</option> : null}
      {staff.map((person) => <option key={person.id} value={person.id}>{person.name}</option>)}
    </select>
  );
}

export default function LeaveProjectsPage() {
  const [projects, setProjects] = useState<Project[]>([]);
  const [statuses, setStatuses] = useState<string[]>([]);
  const [staff, setStaff] = useState<Staff[]>([]);
  const [access, setAccess] = useState(false);
  const [canRetry, setCanRetry] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [filter, setFilter] = useState({ status: "", type: "", query: "" });
  const [draft, setDraft] = useState(blankProject);
  const [formError, setFormError] = useState("");
  const [busy, setBusy] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const deleteDialog = useRef<HTMLDialogElement>(null);
  const [deleteTarget, setDeleteTarget] = useState<Project | null>(null);
  const endpoint = "/api/leave/projects";

  const load = useCallback(async () => {
    setError("");
    const result = await call(endpoint + "?manage=1");
    if (!result.ok) {
      setAccess(false);
      setCanRetry(result.status !== 401 && result.status !== 403);
      setError(result.status === 401 || result.status === 403 ? "대표만 프로젝트 코드를 관리할 수 있습니다." : result.data.error ?? "프로젝트를 불러오지 못했습니다.");
      return;
    }
    setProjects(result.data.projects);
    setStatuses(result.data.statuses);
    setError("");
    setAccess(true);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (!access) return;
    void call("/api/leave/staff").then((result) => {
      if (result.ok) setStaff(result.data.staff ?? []);
      else setNotice(result.data.error ?? "담당자 목록을 불러오지 못했습니다.");
    });
  }, [access]);

  const supervisors = staff.filter((person) => ["대표", "이사", "팀장"].includes(person.position ?? ""));
  const typeNames = Object.values(PROJECT_TYPES);
  const shown = projects.filter((project) => (
    (!filter.status || project.status === filter.status) &&
    (!filter.type || project.type === filter.type) &&
    `${project.code}_${project.name}`.toLowerCase().includes(filter.query.trim().toLowerCase())
  ));
  const preview = draft.typeCode ? nextProjectCode(projects.map((project) => project.code), draft.year, draft.typeCode) : null;

  async function updateProject(id: string, change: Record<string, string | null>) {
    setBusy(true);
    const result = await call(endpoint, "PATCH", { id, ...change });
    setNotice(result.ok ? "변경 사항을 저장했습니다." : result.data.error ?? "저장하지 못했습니다.");
    if (result.ok) await load();
    setBusy(false);
  }

  async function deleteProject(project: Project) {
    if (busy) return;
    deleteDialog.current?.close();
    setBusy(true);
    const result = await call(endpoint + "?id=" + encodeURIComponent(project.id), "DELETE");
    setNotice(result.ok ? "프로젝트를 삭제했습니다." : result.data.error ?? "삭제하지 못했습니다.");
    if (result.ok) await load();
    setBusy(false);
  }

  async function createProject(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!preview || busy) return;
    setBusy(true);
    setFormError("");
    const result = await call(endpoint, "POST", draft);
    if (result.ok) {
      dialog.current?.close();
      setNotice(`${result.data.code} 프로젝트를 추가했습니다.`);
      await load();
    } else {
      setFormError(result.data.error ?? "저장하지 못했습니다.");
      if (result.status === 409) await load();
    }
    setBusy(false);
  }

  if (!access) return (
    <div className="space-y-3 rounded-xl border border-violet-100 bg-white p-6 text-sm text-slate-600">
      <p role={error ? "alert" : "status"}>{error || "프로젝트를 불러오는 중입니다."}</p>
      {error && canRetry && <button type="button" className={primary} onClick={() => void load()}>다시 불러오기</button>}
    </div>
  );

  return (
    <div className="leave-projects grid min-w-0 gap-5 md:grid-cols-[148px_minmax(0,1fr)]">
      <nav aria-label="연차대장" className="flex flex-wrap gap-1 self-start rounded-2xl border border-violet-100 bg-white p-2 text-sm md:flex-col">
        <Link href="/leave/annual" className="rounded-lg px-3 py-2 font-semibold text-slate-600 hover:bg-violet-50">전사 연차대장</Link>
        <Link href="/leave/annual/new" className="rounded-lg px-3 py-2 text-slate-600 hover:bg-violet-50">연차 신청</Link>
        <Link href="/leave/annual/history" className="rounded-lg px-3 py-2 text-slate-600 hover:bg-violet-50">내 연차</Link>
        <Link href="/leave/annual/inbox" className="rounded-lg px-3 py-2 text-slate-600 hover:bg-violet-50">승인함</Link>
        <Link href="/leave/annual/rules" className="rounded-lg px-3 py-2 text-slate-600 hover:bg-violet-50">연차 규정</Link>
        <Link href="/leave/projects" aria-current="page" className="rounded-lg bg-violet-100 px-3 py-2 font-semibold text-violet-800">프로젝트 코드 관리</Link>
      </nav>

      <section className="min-w-0 space-y-4" aria-labelledby="projects-title">
        <header className="flex flex-wrap items-end justify-between gap-3 rounded-2xl border border-violet-100 bg-white p-4 sm:p-5">
          <div>
            <h1 id="projects-title" className="text-2xl font-bold tracking-tight text-slate-900">프로젝트 코드 관리</h1>
            <p className="mt-1.5 text-sm text-slate-600">SV·CD 미지정 시 대표가 대신 승인합니다.</p>
          </div>
          <button type="button" className={primary} disabled={busy} onClick={() => {
            setDraft(blankProject());
            setFormError("");
            dialog.current?.showModal();
          }}>+ 프로젝트 추가</button>
        </header>
        {notice ? <p role="status" className="rounded-lg bg-violet-50 px-3 py-2 text-sm text-violet-900">{notice}</p> : null}
        <div className="min-w-0 rounded-2xl border border-violet-100 bg-white">
          <div className="grid min-w-0 grid-cols-2 gap-2 p-3 lg:grid-cols-[minmax(0,1fr)_minmax(0,11rem)_7rem_auto] lg:items-center">
            <input aria-label="코드·프로젝트명 검색" className={`${field} col-span-2 lg:col-span-1`} placeholder="코드·프로젝트명 검색" value={filter.query} onChange={(e) => setFilter({ ...filter, query: e.target.value })} />
            <select aria-label="유형 필터" className={field} value={filter.type} onChange={(e) => setFilter({ ...filter, type: e.target.value })}>
              <option value="">전체 유형</option>
              {typeNames.map((type) => <option key={type}>{type}</option>)}
            </select>
            <select aria-label="상태 필터" className={field} value={filter.status} onChange={(e) => setFilter({ ...filter, status: e.target.value })}>
              <option value="">전체 상태</option>
              {statuses.map((status) => <option key={status}>{status}</option>)}
            </select>
            <span className="whitespace-nowrap px-1 text-sm tabular-nums text-slate-500">{shown.length} / {projects.length}건</span>
          </div>

          <div className="project-list overflow-x-auto rounded-b-2xl border-t border-violet-100" role="region" aria-label="프로젝트 목록" tabIndex={0}>
            <table className="w-full text-left text-sm">
              <thead className="bg-violet-50 text-xs text-violet-900">
                <tr>{["코드", "프로젝트명", "유형", "상태", "SV", "CD", "비고", "삭제"].map((heading) => (
                  <th scope="col" key={heading} className="whitespace-nowrap px-2 py-3 font-semibold first:pl-3">{heading}</th>
                ))}</tr>
              </thead>
              <tbody>
                {shown.map((project) => (
                  <tr key={project.id} className="border-t border-slate-100 hover:bg-violet-50/40">
                    <td className="whitespace-nowrap py-2 pl-3 pr-2 font-mono font-semibold tabular-nums text-violet-800">{project.code}</td>
                    <th scope="row" className="break-words px-2 py-2 font-medium text-slate-900">{project.name}</th>
                    <td className="max-w-32 px-2 py-2 text-xs text-slate-600">{project.type}</td>
                    <td className="whitespace-nowrap px-2 py-2">

                      <select aria-label={`${project.name} 상태`} disabled={busy} className={`rounded-full px-2 py-1 text-xs font-semibold ${statusColors[project.status] ?? ""}`} value={project.status} onChange={(e) => void updateProject(project.id, { status: e.target.value })}>
                        {statuses.map((status) => <option key={status}>{status}</option>)}
                      </select>
                    </td>
                    <td className="px-2 py-2">
                      <fieldset disabled={busy}>

                        <StaffSelect label={`${project.name} SV`} staff={supervisors} value={project.sv_user_id ?? ""} compact onChange={(id) => void updateProject(project.id, { svUserId: id || null })} />
                      </fieldset>
                    </td>
                    <td className="px-2 py-2">
                      <fieldset disabled={busy}>

                        <StaffSelect label={`${project.name} CD`} staff={staff} value={project.cd_user_id ?? ""} compact onChange={(id) => void updateProject(project.id, { cdUserId: id || null })} />
                      </fieldset>
                    </td>
                    <td className="min-w-16 max-w-28 break-words px-2 py-2 text-xs text-slate-500">{project.note}</td>
                    <td className="px-2 py-2 text-center">
                      <button type="button" aria-label={`${project.name} 삭제`} title="삭제" disabled={busy} className="min-h-11 min-w-11 rounded-lg p-2 text-slate-500 hover:bg-rose-50 hover:text-rose-700 disabled:opacity-50" onClick={() => { setDeleteTarget(project); deleteDialog.current?.showModal(); }}>
                        <i className="ti ti-trash text-base" aria-hidden="true" />
                      </button>
                    </td>
                  </tr>
                ))}
                {shown.length === 0 ? <tr><td colSpan={8} className="px-3 py-8 text-center text-sm text-slate-500">조건에 맞는 프로젝트가 없습니다.</td></tr> : null}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      <dialog ref={deleteDialog} aria-labelledby="delete-project-title" onClose={() => setDeleteTarget(null)}
        className="project-confirm-dialog fixed inset-0 m-auto w-[calc(100%-2rem)] max-w-sm rounded-xl p-5 shadow-xl backdrop:bg-slate-950/40">
        <h2 id="delete-project-title" className="text-lg font-bold">프로젝트를 삭제할까요?</h2>
        <p className="mt-2 break-words text-sm">{deleteTarget ? `${deleteTarget.code}_${deleteTarget.name}` : ""}</p>
        <div className="mt-4 flex flex-wrap justify-end gap-2">
          <button type="button" className={field} onClick={() => deleteDialog.current?.close()}>돌아가기</button>
          <button type="button" className={primary} onClick={() => { if (deleteTarget) void deleteProject(deleteTarget); }}>삭제</button>
        </div>
      </dialog>
      <dialog ref={dialog} aria-labelledby="new-project-title" onCancel={(event) => { if (busy) event.preventDefault(); }} className="project-create-dialog fixed inset-x-0 bottom-0 top-auto m-0 max-h-[90dvh] w-full max-w-full overflow-y-auto rounded-t-2xl p-0 shadow-xl backdrop:bg-slate-950/40 sm:inset-0 sm:m-auto sm:w-[32rem] sm:rounded-2xl">
        <form onSubmit={(event) => void createProject(event)} className="space-y-4 p-5 sm:p-6">
          <h2 id="new-project-title" className="text-xl font-bold text-slate-900">프로젝트 추가</h2>
          <fieldset disabled={busy} className="grid min-w-0 grid-cols-[5rem_minmax(0,1fr)] gap-3">
            <label className="grid min-w-0 gap-1 text-sm font-medium">연도
              <select className={field} value={draft.year} onChange={(e) => setDraft({ ...draft, year: e.target.value })}>
                {Array.from({ length: 100 }, (_, year) => String(year).padStart(2, "0")).map((year) => <option key={year}>{year}</option>)}
              </select>
            </label>
            <label className="grid min-w-0 gap-1 text-sm font-medium">유형
              <select className={field} required value={draft.typeCode} onChange={(e) => setDraft({ ...draft, typeCode: e.target.value })}>
                <option value="">선택</option>
                {Object.entries(PROJECT_TYPES).map(([code, name]) => <option key={code} value={code}>{code} · {name}</option>)}
              </select>
            </label>
            <div className="col-span-2 flex items-center justify-between gap-2 rounded-lg bg-violet-50 px-3 py-2 text-sm text-violet-900">
              <span>예상 코드</span><output className="font-mono font-semibold tabular-nums">{preview ?? (draft.typeCode ? "번호 소진" : "—")}</output>
            </div>
            <label className="col-span-2 grid gap-1 text-sm font-medium">프로젝트명
              <input required maxLength={120} className={field} value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
            </label>
            <label className="col-span-2 grid gap-1 text-sm font-medium">상태
              <select className={field} value={draft.status} onChange={(e) => setDraft({ ...draft, status: e.target.value })}>
                {statuses.map((status) => <option key={status}>{status}</option>)}
              </select>
            </label>
            <div className="col-span-2 grid grid-cols-2 gap-3 text-sm font-medium">
              <label className="grid min-w-0 gap-1">SV <StaffSelect label="SV" staff={supervisors} value={draft.svUserId} onChange={(id) => setDraft({ ...draft, svUserId: id })} /></label>
              <label className="grid min-w-0 gap-1">CD <StaffSelect label="CD" staff={staff} value={draft.cdUserId} onChange={(id) => setDraft({ ...draft, cdUserId: id })} /></label>
            </div>
          </fieldset>
          {formError ? <p role="alert" className="text-sm text-rose-700">{formError}</p> : null}
          <div className="flex justify-end gap-2">
            <button type="button" disabled={busy} className={field} onClick={() => dialog.current?.close()}>취소</button>
            <button type="submit" disabled={busy || !preview || !draft.name.trim()} className={primary}>{busy ? "저장 중" : "만들기"}</button>
          </div>
        </form>
      </dialog>
    </div>
  );
}
