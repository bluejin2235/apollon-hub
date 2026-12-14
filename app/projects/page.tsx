"use client";

import { fetchWithTimeout } from "@/components/leave-annual/fetch-timeout";
import { Icon, Title } from "./project-ui";
import { columns, nextSort, sortProjects, type ProjectSort } from "./sort";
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
  sv_name: string;
  cd_name: string;
};

type Staff = { id: string; name: string };

const statusTones: Record<string, string> = {
  상시: "pm-tint",
  확정: "pm-good",
  진행중: "pm-good",
  종료: "",
  예정: "pm-warn"
};

const assignmentNotice = "SV·CD는 대표이사가 정합니다. 바꾸려면 대표이사에게 요청해 주세요.";

function yearNow() {
  return new Intl.DateTimeFormat("en", { timeZone: "Asia/Seoul", year: "numeric" }).format(new Date()).slice(-2);
}

function blankProject() {
  return { year: yearNow(), typeCode: "", name: "", status: "진행중" };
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

function ProjectValue({ label, value, display, options, onChange, busy, tone }: {
  label: string;
  value: string;
  display: string;
  options: { value: string; label: string }[];
  onChange: (value: string) => void;
  busy: boolean;
  tone?: string;
}) {
  const [editing, setEditing] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);

  function finishEditing() {
    setEditing(false);
    trigger.current?.focus();
  }

  return (
    <div className="pm-value">
      <button
        ref={trigger}
        type="button"
        className="pm-edit"
        aria-label={`${label} 편집 · ${display}`}
        aria-disabled={busy}
        onClick={() => { if (!busy) setEditing(true); }}
      >
        <span className={tone === undefined ? "" : `pm-badge ${tone}`}>{display}</span>
        <Icon name="pencil" />
      </button>
      {editing && !busy ? (
        <select
          ref={(element) => {
            if (!element) return;
            if (!options.some((option) => option.value === value)) element.selectedIndex = -1;
            element.focus();
          }}
          className="pm-field pm-edit-field"
          aria-label={label}
          value={value}
          onBlur={() => setEditing(false)}
          onKeyDown={(event) => { if (event.key === "Escape") finishEditing(); }}
          onChange={(event) => {
            finishEditing();
            if (event.target.value !== value) onChange(event.target.value);
          }}
        >
          {options.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
        </select>
      ) : null}
    </div>
  );
}

export default function ProjectsPage() {
  const [projects, setProjects] = useState<Project[]>([]);
  const [statuses, setStatuses] = useState<string[]>([]);
  const [staff, setStaff] = useState<Staff[]>([]);
  const [access, setAccess] = useState(false);
  const [canManage, setCanManage] = useState(false);
  const [canRetry, setCanRetry] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [sort, setSort] = useState<ProjectSort>(null);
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
      setError(result.data.error ?? "프로젝트를 불러오지 못했습니다.");
      return;
    }
    setProjects(result.data.projects);
    setStatuses(result.data.statuses);
    setCanManage(result.data.canManage === true);
    setError("");
    setAccess(true);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (!access || !canManage) return;
    void call("/api/leave/staff").then((result) => {
      if (result.ok) setStaff(result.data.staff ?? []);
      else setNotice(result.data.error ?? "담당자 목록을 불러오지 못했습니다.");
    });
  }, [access, canManage]);

  const staffOptions = [{ value: "", label: "선택" }, ...staff.map(({ id, name }) => ({ value: id, label: name }))];
  const typeNames = Object.values(PROJECT_TYPES);
  const filtered = projects.filter((project) => (
    (!filter.status || project.status === filter.status) &&
    (!filter.type || project.type === filter.type) &&
    `${project.code}_${project.name}`.toLowerCase().includes(filter.query.trim().toLowerCase())
  ));
  const shown = sortProjects(filtered, sort);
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
    <>
      {!access ? (
        <div className="pm-content">
          <div className="pm-card pm-stack">
            <p className="pm-muted" role={error ? "alert" : "status"}>{error || "프로젝트를 불러오는 중입니다."}</p>
            {error && canRetry ? <div><button type="button" className="pm-btn pm-alt" onClick={() => void load()}>다시 불러오기</button></div> : null}
          </div>
        </div>
      ) : (
        <div className="pm-content">
          <Title h="프로젝트 리스트" p={canManage ? "프로젝트 SV가 없거나 SV 본인이 신청하면 대표이사가 메시지함에서 승인합니다." : assignmentNotice} right={(
            <button type="button" className="pm-btn" disabled={busy} onClick={() => {
              setDraft(blankProject());
              setFormError("");
              dialog.current?.showModal();
            }}><Icon name="plus" />프로젝트 추가</button>
          )} />
          <section className="pm-card pm-stack" aria-label="프로젝트 목록">
            {notice ? <p role="status" className="pm-notice">{notice}</p> : null}
            <div className="pm-filters">
              <input aria-label="코드·프로젝트명 검색" className="pm-field" placeholder="코드·프로젝트명 검색" value={filter.query} onChange={(event) => setFilter({ ...filter, query: event.target.value })} />
              <select aria-label="유형 필터" className="pm-field" value={filter.type} onChange={(event) => setFilter({ ...filter, type: event.target.value })}>
                <option value="">전체 유형</option>
                {typeNames.map((type) => <option key={type}>{type}</option>)}
              </select>
              <select aria-label="상태 필터" className="pm-field" value={filter.status} onChange={(event) => setFilter({ ...filter, status: event.target.value })}>
                <option value="">전체 상태</option>
                {statuses.map((status) => <option key={status}>{status}</option>)}
              </select>
              <span className="pm-muted pm-num pm-small pm-count">{shown.length} / {projects.length}건</span>
            </div>

            {shown.length === 0 ? <p className="pm-muted pm-empty">조건에 맞는 프로젝트가 없습니다.</p> : (
              <table className="pm-table" aria-label="프로젝트 코드 목록" role="table">
                <thead role="rowgroup">
                  <tr role="row">
                    {columns.map(([key, heading]) => {
                      const direction = sort?.key === key ? sort.direction : undefined;
                      return (
                        <th scope="col" role="columnheader" key={key} aria-sort={direction}>
                          <button type="button" className="pm-sort" onClick={() => setSort((current) => nextSort(current, key))}>
                            {heading}{direction && <span aria-hidden="true">{direction === "ascending" ? "▲" : "▼"}</span>}
                          </button>
                        </th>
                      );
                    })}
                    {canManage ? <th scope="col" role="columnheader" className="pm-delete-heading">삭제</th> : null}
                  </tr>
                </thead>
                {shown.map((project) => (
                  <tbody key={project.id} role="rowgroup">
                    <tr role="row">
                      <td role="cell" className="pm-num pm-accent pm-code">{project.code}</td>
                      <th role="rowheader" scope="row" className="pm-name">{project.name}</th>
                      <td role="cell" className="pm-type"><span className="pm-badge">{project.type}</span></td>
                      <td role="cell">
                        <span className="pm-mobile-label">상태</span>
                        {canManage ? <ProjectValue label={`${project.name} 상태`} value={project.status} display={project.status} options={statusOptions} tone={statusTones[project.status] ?? ""} busy={busy} onChange={(status) => void updateProject(project.id, { status })} />
                          : <span className={`pm-badge ${statusTones[project.status] ?? ""}`}>{project.status}</span>}
                      </td>
                      <td role="cell" className="pm-assignee">
                        <span className="pm-mobile-label">SV</span>
                        {canManage ? <ProjectValue label={`${project.name} SV`} value={project.sv_user_id ?? ""} display={project.sv_name || "선택"} options={staffOptions} busy={busy} onChange={(id) => void updateProject(project.id, { svUserId: id || null })} />
                          : project.sv_name || "미지정"}
                      </td>
                      <td role="cell" className="pm-assignee">
                        <span className="pm-mobile-label">CD</span>
                        {canManage ? <ProjectValue label={`${project.name} CD`} value={project.cd_user_id ?? ""} display={project.cd_name || "선택"} options={staffOptions} busy={busy} onChange={(id) => void updateProject(project.id, { cdUserId: id || null })} />
                          : project.cd_name || "미지정"}
                      </td>
                      <td role="cell" className="pm-muted pm-note" data-empty={!project.note}>
                        <span className="pm-mobile-label">비고</span>{project.note}
                      </td>
                      {canManage ? <td role="cell" className="pm-remove">
                        <button type="button" aria-label={`${project.name} 삭제`} title="삭제" disabled={busy} className="pm-edit" onClick={() => { setDeleteTarget(project); deleteDialog.current?.showModal(); }}>
                          <Icon name="trash" />
                        </button>
                      </td> : null}
                    </tr>
                  </tbody>
                ))}
              </table>
            )}
          </section>
        </div>
      )}

      {canManage ? <dialog ref={deleteDialog} aria-labelledby="delete-project-title" onClose={() => setDeleteTarget(null)}
        className="pm-dialog pm-confirm-dialog pm-stack">
        <h2 id="delete-project-title">프로젝트를 삭제할까요?</h2>
        <p className="pm-details">{deleteTarget ? `${deleteTarget.code}_${deleteTarget.name}` : ""}</p>
        <div className="pm-actions">
          <button type="button" className="pm-btn pm-alt" onClick={() => deleteDialog.current?.close()}>돌아가기</button>
          <button type="button" className="pm-btn pm-danger" onClick={() => { if (deleteTarget) void deleteProject(deleteTarget); }}>삭제</button>
        </div>
      </dialog> : null}
      <dialog ref={dialog} aria-labelledby="new-project-title" onCancel={(event) => { if (busy) event.preventDefault(); }} className="pm-dialog pm-create-dialog">
        <form onSubmit={(event) => void createProject(event)} className="pm-stack">
          <h2 id="new-project-title">프로젝트 추가</h2>
          <fieldset disabled={busy} className="pm-form-grid">
            <label>연도
              <select aria-label="연도" className="pm-field" value={draft.year} onChange={(e) => setDraft({ ...draft, year: e.target.value })}>
                {Array.from({ length: 100 }, (_, year) => String(year).padStart(2, "0")).map((year) => <option key={year} value={year}>20{year}</option>)}
              </select>
            </label>
            <label>유형
              <select aria-label="유형" className="pm-field" required value={draft.typeCode} onChange={(e) => setDraft({ ...draft, typeCode: e.target.value })}>
                <option value="">선택</option>
                {Object.entries(PROJECT_TYPES).map(([code, name]) => <option key={code} value={code}>{code} · {name}</option>)}
              </select>
            </label>
            <div className="pm-form-wide pm-details pm-between">
              <span>예상 코드</span><output className="pm-num pm-accent">{preview ?? (draft.typeCode ? "번호 소진" : "—")}</output>
            </div>
            <label className="pm-form-wide">프로젝트명
              <input required maxLength={120} className="pm-field" value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
            </label>
            <label className="pm-form-wide">상태
              <select aria-label="상태" className="pm-field" value={draft.status} onChange={(e) => setDraft({ ...draft, status: e.target.value })}>
                {statuses.map((status) => <option key={status}>{status}</option>)}
              </select>
            </label>
            <p className="pm-form-wide pm-muted">{assignmentNotice}</p>
          </fieldset>
          {formError ? <p role="alert" className="pm-error">{formError}</p> : null}
          <p className="pm-muted pm-small">만들면 새 프로젝트 코드가 전 직원에게 메일로 공지됩니다.</p>
          <div className="pm-actions">
            <button type="button" disabled={busy} className="pm-btn pm-alt" onClick={() => dialog.current?.close()}>취소</button>
            <button type="submit" disabled={busy || !preview || !draft.name.trim()} className="pm-btn">{busy ? "저장 중" : "만들기"}</button>
          </div>
        </form>
      </dialog>
    </>
  );
}
