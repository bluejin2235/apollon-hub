"use client";

import { projectChanges, type ProjectSnapshot } from "@/lib/leave/project-fields";
import { fetchWithTimeout } from "@/components/leave-annual/fetch-timeout";
import { Icon, Title } from "./project-ui";
import { columns, nextSort, sortProjects, type ProjectSort } from "./sort";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { nextProjectCode, PROJECT_TYPES } from "@/components/leave-annual/project-codes";

type Project = ProjectSnapshot & {
  id: string;
  updated_at: string | null;
  sv_departed: boolean;
  cd_departed: boolean;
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

function yearNow() {
  return new Intl.DateTimeFormat("en", { timeZone: "Asia/Seoul", year: "numeric" }).format(new Date());
}

function blankProject() {
  return { year: yearNow(), typeCode: "", name: "", status: "진행중", sv_user_id: "", cd_user_id: "", note: "" };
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

export default function ProjectsPage() {
  const [projects, setProjects] = useState<Project[]>([]);
  const [statuses, setStatuses] = useState<string[]>([]);
  const [staff, setStaff] = useState<Staff[]>([]);
  const [access, setAccess] = useState(false);
  const [canManage, setCanManage] = useState(false);
  const [canDelete, setCanDelete] = useState(false);
  const [editing, setEditing] = useState<Project | null>(null);
  const [canRetry, setCanRetry] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [sort, setSort] = useState<ProjectSort>({ key: "code", direction: "ascending" });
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
    setStaff(result.data.staff ?? []);
    setCanDelete(result.data.canDelete === true);
    setCanManage(result.data.canManage === true);
    setError("");
    setAccess(true);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const typeNames = Object.values(PROJECT_TYPES);
  const filtered = projects.filter((project) => (
    (!filter.status || project.status === filter.status) &&
    (!filter.type || project.type === filter.type) &&
    `${project.code}_${project.name}`.toLowerCase().includes(filter.query.trim().toLowerCase())
  ));
  const shown = sortProjects(filtered, sort);
  const preview = draft.typeCode ? nextProjectCode(projects.map((project) => project.code), draft.year.slice(-2), draft.typeCode) : null;

  const names = new Map(staff.map(({ id, name }) => [id, name]));
  if (editing?.sv_user_id && editing.sv_name) names.set(editing.sv_user_id, editing.sv_name);
  if (editing?.cd_user_id && editing.cd_name) names.set(editing.cd_user_id, editing.cd_name);
  const changes = editing ? projectChanges(editing, draft, names) : [];
  const canSave = draft.name.trim() && (editing ? changes.length > 0 : !!preview);

  function openForm(project: Project | null) {
    setEditing(project);
    setDraft(project ? {
      year: /^A\d{2}/.test(project.code) ? "20" + project.code.slice(1, 3) : "",
      typeCode: "", name: project.name, status: project.status, note: project.note ?? "",
      sv_user_id: project.sv_user_id ?? "", cd_user_id: project.cd_user_id ?? ""
    } : blankProject());
    setFormError("");
    dialog.current?.showModal();
  }

  function heading(key: keyof Project, title: string) {
    const change = changes.find((item) => item.key === key);
    return <span className="pm-between">{title}{change && <small className="pm-muted">{change.text}</small>}</span>;
  }

  async function deleteProject(project: Project) {
    if (!canDelete || busy) return;
    deleteDialog.current?.close();
    setBusy(true);
    const result = await call(endpoint + "?id=" + encodeURIComponent(project.id), "DELETE");
    setNotice(result.ok ? "프로젝트를 삭제했습니다." : result.data.error ?? "삭제하지 못했습니다.");
    if (result.status === 403) setCanDelete(false);
    if (result.ok) await load();
    setBusy(false);
  }

  async function saveProject(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canSave || busy) return;
    setBusy(true);
    setFormError("");
    const values = { name: draft.name, status: draft.status, note: draft.note,
      svUserId: draft.sv_user_id || null, cdUserId: draft.cd_user_id || null };
    const patch = Object.fromEntries(changes.map(({ key }) => {
      const field = key === "sv_user_id" ? "svUserId" : key === "cd_user_id" ? "cdUserId" : key;
      return [field, values[field]];
    }));
    const result = editing
      ? await call(endpoint, "PATCH", { id: editing.id, updated_at: editing.updated_at, ...patch })
      : await call(endpoint, "POST", { year: draft.year, typeCode: draft.typeCode, ...values });
    if (result.ok) {
      dialog.current?.close();
      setNotice(editing ? "변경 사항을 저장했습니다." : result.data.code + " 프로젝트를 추가했습니다.");
      await load();
    } else {
      setFormError(result.data.error ?? "저장하지 못했습니다.");
      if (result.status === 409) {
        if (editing) {
          dialog.current?.close();
          setNotice(result.data.error ?? "다른 사람이 먼저 수정했습니다. 새로고침 후 다시 하세요");
        }
        await load();
      }
    }
    setBusy(false);
  }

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
          <Title h="프로젝트 리스트" p="프로젝트 SV가 없거나 SV 본인이 신청하면 대표이사가 메시지함에서 승인합니다." right={canManage && (
            <button type="button" className="pm-btn" disabled={busy} onClick={() => openForm(null)}>
              <Icon name="plus" />프로젝트 추가
            </button>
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
                    {canManage || canDelete ? <th scope="col" role="columnheader" className="pm-management-heading">관리</th> : null}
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
                        <span className={`pm-badge ${statusTones[project.status] ?? ""}`}>{project.status}</span>
                      </td>
                      <td role="cell" className="pm-assignee">
                        <span className="pm-mobile-label">SV</span>{project.sv_name || <span className="pm-muted">미정</span>}
                      </td>
                      <td role="cell" className="pm-assignee">
                        <span className="pm-mobile-label">CD</span>{project.cd_name || <span className="pm-muted">미정</span>}
                      </td>
                      <td role="cell" className="pm-muted pm-note" data-empty={!project.note && !project.sv_departed && !project.cd_departed}>
                        <span className="pm-mobile-label">비고</span>{(project.sv_departed || project.cd_departed) && <strong className="pm-badge pm-warn">다시 지정 필요</strong>} {project.note}
                      </td>
                      {canManage || canDelete ? <td role="cell" className="pm-management">
                        {canManage && <button type="button" disabled={busy} onClick={() => openForm(project)}>수정</button>}
                        {canDelete && <button type="button" disabled={busy} className="pm-delete" onClick={() => {
                          setDeleteTarget(project);
                          deleteDialog.current?.showModal();
                        }}>삭제</button>}
                      </td> : null}
                    </tr>
                  </tbody>
                ))}
              </table>
            )}
          </section>
        </div>
      )}

      {canDelete ? <dialog ref={deleteDialog} aria-labelledby="delete-project-title" onClose={() => setDeleteTarget(null)}
        className="pm-dialog pm-confirm-dialog pm-stack">
        <h2 id="delete-project-title">프로젝트를 삭제할까요?</h2>
        {deleteTarget && <div className="pm-details">
          <strong><span className="pm-accent">{deleteTarget.code}</span>　{deleteTarget.name}</strong>
          <p className="pm-muted">상태 {deleteTarget.status} · SV {deleteTarget.sv_name || "미정"} · CD {deleteTarget.cd_name || "미정"}</p>
        </div>}
        <p className="pm-error">삭제하면 되돌릴 수 없습니다.</p>
        <div className="pm-actions">
          <button type="button" className="pm-btn pm-alt" onClick={() => deleteDialog.current?.close()}>취소</button>
          <button type="button" className="pm-btn pm-danger" onClick={() => { if (deleteTarget) void deleteProject(deleteTarget); }}>삭제</button>
        </div>
      </dialog> : null}
      {canManage && <dialog ref={dialog} aria-labelledby="new-project-title" onCancel={(event) => { if (busy) event.preventDefault(); }} className="pm-dialog pm-create-dialog">
        <form onSubmit={(event) => void saveProject(event)} className="pm-stack">
          <h2 id="new-project-title">{editing ? "프로젝트 수정" : "프로젝트 추가"}</h2>
          <fieldset disabled={busy} className="pm-form-grid">
            <label>연도
              <select disabled={!!editing} aria-label="연도" className="pm-field" value={draft.year} onChange={(e) => setDraft({ ...draft, year: e.target.value })}>
                {Array.from({ length: 100 }, (_, year) => String(2000 + year)).map((year) => <option key={year} value={year}>{year}</option>)}
              </select>
            </label>
            <label>유형
              <select disabled={!!editing} aria-label="유형" className="pm-field" required value={draft.typeCode} onChange={(e) => setDraft({ ...draft, typeCode: e.target.value })}>
                <option value="">{editing?.type ?? "선택"}</option>
                {Object.entries(PROJECT_TYPES).map(([code, name]) => <option key={code} value={code}>{code} · {name}</option>)}
              </select>
            </label>
            <div className="pm-form-wide pm-details pm-between">
              {editing ? <><span>코드　<strong>{editing.code}</strong></span><span className="pm-muted">🔒 코드는 잠김</span></>
                : <><span>예상 코드</span><output className="pm-num pm-accent">{preview ?? (draft.typeCode ? "번호 소진" : "—")}</output></>}
            </div>
            <label className="pm-form-wide">{heading("name", "프로젝트명")}
              <input required maxLength={120} className="pm-field" value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
            </label>
            <label className="pm-form-wide">{heading("status", "상태")}
              <select aria-label="상태" className="pm-field" value={draft.status} onChange={(e) => setDraft({ ...draft, status: e.target.value })}>
                {editing && !statuses.includes(editing.status) && <option disabled>{editing.status}</option>}
                {statuses.map((status) => <option key={status}>{status}</option>)}
              </select>
            </label>
            <div className="pm-form-wide pm-people">
              {(["sv_user_id", "cd_user_id"] as const).map((key) => {
                const old = editing?.[key];
                const label = key === "sv_user_id" ? "SV" : "CD";
                return <label key={key}>{heading(key, label)}
                  <select className="pm-field" aria-label={label} value={draft[key]} onChange={(e) => setDraft({ ...draft, [key]: e.target.value })}>
                    <option value="">미정</option>
                    {old && !staff.some(({ id }) => id === old) && <option disabled value={old}>{names.get(old) || "다시 지정 필요"}</option>}
                    {staff.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
                  </select>
                </label>;
              })}
            </div>
            <label className="pm-form-wide">{heading("note", "비고")}
              <textarea className="pm-field" rows={2} maxLength={300} value={draft.note} onChange={(e) => setDraft({ ...draft, note: e.target.value })} />
            </label>
          </fieldset>
          {formError ? <p role="alert" className="pm-error">{formError}</p> : null}
          <p className="pm-muted pm-small">{editing ? "고치면 바뀐 내용이 전 직원에게 메일로 공지됩니다." : "만들면 새 프로젝트 코드가 전 직원에게 메일로 공지됩니다."}</p>
          <div className="pm-actions">
            <button type="button" disabled={busy} className="pm-btn pm-alt" onClick={() => dialog.current?.close()}>취소</button>
            <button type="submit" disabled={busy || !canSave} className="pm-btn">{busy ? "저장 중" : editing ? "저장" : "만들기"}</button>
          </div>
        </form>
      </dialog>}
    </>
  );
}
