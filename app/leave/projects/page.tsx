"use client";

import { fetchWithTimeout } from "@/components/leave-annual/fetch-timeout";
import "../annual/leave-ui.css";
import "../annual/leave-mobile.css";
import "../annual/leave-layout.css";
import "@/components/leave-annual/ledger-tabs.css";
import "./project-sheet.css";
import { Icon, Shell, Title } from "@/components/leave-annual/base";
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

const statusTones: Record<string, string> = {
  상시: "tint",
  확정: "good",
  진행중: "good",
  종료: "",
  예정: "warn"
};

const columns = ["코드", "프로젝트명", "유형", "상태", "SV", "CD", "비고", "삭제"];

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

function staffOptions(staff: Staff[], value: string) {
  return [
    { value: "", label: "미지정" },
    ...(value && !staff.some((person) => person.id === value) ? [{ value, label: "기존 담당자" }] : []),
    ...staff.map((person) => ({ value: person.id, label: person.name }))
  ];
}

function StaffSelect({ label, staff, value, onChange }: {
  label: string; staff: Staff[]; value: string; onChange: (id: string) => void;
}) {
  return (
    <select aria-label={label} className="field" value={value} onChange={(event) => onChange(event.target.value)}>
      {staffOptions(staff, value).map((option) => (
        <option key={option.value} value={option.value}>{option.value ? option.label : "선택"}</option>
      ))}
    </select>
  );
}

function ProjectValue({ label, value, options, onChange, busy, tone }: {
  label: string;
  value: string;
  options: { value: string; label: string }[];
  onChange: (value: string) => void;
  busy: boolean;
  tone?: string;
}) {
  const [editing, setEditing] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const display = options.find((option) => option.value === value)?.label ?? value;

  function finishEditing() {
    setEditing(false);
    trigger.current?.focus();
  }

  return (
    <div className="project-value">
      <button
        ref={trigger}
        type="button"
        className="project-edit"
        aria-label={`${label} 편집 · ${display}`}
        aria-disabled={busy}
        onClick={() => { if (!busy) setEditing(true); }}
      >
        <span className={tone === undefined ? "" : `badge ${tone}`}>{display}</span>
        <Icon name="pencil" />
      </button>
      {editing && !busy ? (
        <select
          ref={(element) => element?.focus()}
          className="field project-edit-field"
          aria-label={label}
          value={value}
          onBlur={() => setEditing(false)}
          onKeyDown={(event) => { if (event.key === "Escape") finishEditing(); }}
          onChange={(event) => {
            finishEditing();
            if (event.target.value !== value) onChange(event.target.value);
          }}
        >
          {!options.some((option) => option.value === value) ? <option value={value}>{value}</option> : null}
          {options.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
        </select>
      ) : null}
    </div>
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

  const statusOptions = statuses.map((status) => ({ value: status, label: status }));

  return (
    <div className="lv leave-projects">
      <link rel="stylesheet" href="https://cdn.jsdelivr.net/gh/orioncactus/pretendard@v1.3.9/dist/web/static/pretendard.css" />
      {!access ? (
        <div className="content">
          <div className="card stack">
            <p className="muted" role={error ? "alert" : "status"}>{error || "프로젝트를 불러오는 중입니다."}</p>
            {error && canRetry ? <div><button type="button" className="btn alt" onClick={() => void load()}>다시 불러오기</button></div> : null}
          </div>
        </div>
      ) : (
        <Shell active="projects" data={null} crumb="프로젝트 코드 관리">
          <Title h="프로젝트 코드 관리" p="SV·CD 미지정 시 대표가 대신 승인합니다." right={(
            <button type="button" className="btn" disabled={busy} onClick={() => {
              setDraft(blankProject());
              setFormError("");
              dialog.current?.showModal();
            }}><Icon name="plus" />프로젝트 추가</button>
          )} />
          <section className="card stack company-ledger" aria-label="프로젝트 목록">
            {notice ? <p role="status" className="notice">{notice}</p> : null}
            <div className="row ledger-controls company-ledger-filters project-filters">
              <input aria-label="코드·프로젝트명 검색" className="field" placeholder="코드·프로젝트명 검색" value={filter.query} onChange={(event) => setFilter({ ...filter, query: event.target.value })} />
              <select aria-label="유형 필터" className="field ledger-select" value={filter.type} onChange={(event) => setFilter({ ...filter, type: event.target.value })}>
                <option value="">전체 유형</option>
                {typeNames.map((type) => <option key={type}>{type}</option>)}
              </select>
              <select aria-label="상태 필터" className="field ledger-select" value={filter.status} onChange={(event) => setFilter({ ...filter, status: event.target.value })}>
                <option value="">전체 상태</option>
                {statuses.map((status) => <option key={status}>{status}</option>)}
              </select>
              <span className="muted num small project-count">{shown.length} / {projects.length}건</span>
            </div>

            {shown.length === 0 ? <p className="muted project-empty">조건에 맞는 프로젝트가 없습니다.</p> : (
              <table className="company-ledger-table project-table" aria-label="프로젝트 코드 목록" role="table">
                <thead role="rowgroup">
                  <tr role="row">{columns.map((heading) => <th scope="col" role="columnheader" key={heading}>{heading}</th>)}</tr>
                </thead>
                {shown.map((project) => (
                  <tbody key={project.id} role="rowgroup">
                    <tr role="row">
                      <td role="cell" className="num accent project-code">{project.code}</td>
                      <th role="rowheader" scope="row" className="project-name">{project.name}</th>
                      <td role="cell" className="project-type"><span className="badge">{project.type}</span></td>
                      <td role="cell">
                        <span className="company-ledger-mobile-label">상태</span>
                        <ProjectValue label={`${project.name} 상태`} value={project.status} options={statusOptions} tone={statusTones[project.status] ?? ""} busy={busy} onChange={(status) => void updateProject(project.id, { status })} />
                      </td>
                      <td role="cell">
                        <span className="company-ledger-mobile-label">SV</span>
                        <ProjectValue label={`${project.name} SV`} value={project.sv_user_id ?? ""} options={staffOptions(supervisors, project.sv_user_id ?? "")} busy={busy} onChange={(id) => void updateProject(project.id, { svUserId: id || null })} />
                      </td>
                      <td role="cell">
                        <span className="company-ledger-mobile-label">CD</span>
                        <ProjectValue label={`${project.name} CD`} value={project.cd_user_id ?? ""} options={staffOptions(staff, project.cd_user_id ?? "")} busy={busy} onChange={(id) => void updateProject(project.id, { cdUserId: id || null })} />
                      </td>
                      <td role="cell" className="muted project-note" data-empty={!project.note}>
                        <span className="company-ledger-mobile-label">비고</span>{project.note}
                      </td>
                      <td role="cell" className="project-remove">
                        <button type="button" aria-label={`${project.name} 삭제`} title="삭제" disabled={busy} className="project-edit" onClick={() => { setDeleteTarget(project); deleteDialog.current?.showModal(); }}>
                          <Icon name="trash" />
                        </button>
                      </td>
                    </tr>
                  </tbody>
                ))}
              </table>
            )}
          </section>
        </Shell>
      )}

      <dialog ref={deleteDialog} aria-labelledby="delete-project-title" onClose={() => setDeleteTarget(null)}
        className="calendar-dialog project-confirm-dialog stack">
        <h2 id="delete-project-title">프로젝트를 삭제할까요?</h2>
        <p className="details">{deleteTarget ? `${deleteTarget.code}_${deleteTarget.name}` : ""}</p>
        <div className="actions">
          <button type="button" className="btn alt" onClick={() => deleteDialog.current?.close()}>돌아가기</button>
          <button type="button" className="btn danger" onClick={() => { if (deleteTarget) void deleteProject(deleteTarget); }}>삭제</button>
        </div>
      </dialog>
      <dialog ref={dialog} aria-labelledby="new-project-title" onCancel={(event) => { if (busy) event.preventDefault(); }} className="calendar-dialog project-create-dialog">
        <form onSubmit={(event) => void createProject(event)} className="stack">
          <h2 id="new-project-title">프로젝트 추가</h2>
          <fieldset disabled={busy} className="project-form-grid">
            <label>연도
              <select aria-label="연도" className="field" value={draft.year} onChange={(e) => setDraft({ ...draft, year: e.target.value })}>
                {Array.from({ length: 100 }, (_, year) => String(year).padStart(2, "0")).map((year) => <option key={year}>{year}</option>)}
              </select>
            </label>
            <label>유형
              <select aria-label="유형" className="field" required value={draft.typeCode} onChange={(e) => setDraft({ ...draft, typeCode: e.target.value })}>
                <option value="">선택</option>
                {Object.entries(PROJECT_TYPES).map(([code, name]) => <option key={code} value={code}>{code} · {name}</option>)}
              </select>
            </label>
            <div className="project-form-wide details between">
              <span>예상 코드</span><output className="num accent">{preview ?? (draft.typeCode ? "번호 소진" : "—")}</output>
            </div>
            <label className="project-form-wide">프로젝트명
              <input required maxLength={120} className="field" value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
            </label>
            <label className="project-form-wide">상태
              <select aria-label="상태" className="field" value={draft.status} onChange={(e) => setDraft({ ...draft, status: e.target.value })}>
                {statuses.map((status) => <option key={status}>{status}</option>)}
              </select>
            </label>
            <div className="project-form-wide approval-fields">
              <label>SV <StaffSelect label="SV" staff={supervisors} value={draft.svUserId} onChange={(id) => setDraft({ ...draft, svUserId: id })} /></label>
              <label>CD <StaffSelect label="CD" staff={staff} value={draft.cdUserId} onChange={(id) => setDraft({ ...draft, cdUserId: id })} /></label>
            </div>
          </fieldset>
          {formError ? <p role="alert" className="error">{formError}</p> : null}
          <div className="actions">
            <button type="button" disabled={busy} className="btn alt" onClick={() => dialog.current?.close()}>취소</button>
            <button type="submit" disabled={busy || !preview || !draft.name.trim()} className="btn">{busy ? "저장 중" : "만들기"}</button>
          </div>
        </form>
      </dialog>
    </div>
  );
}
