"use client";

import Link from "next/link";
import { addDays, validDay } from "@/lib/online-pulse/period";
import { useEffect, useState, type FormEvent } from "react";
import { pulseJson, usePulse } from "@/lib/online-pulse/client";
import type { PulseSettings } from "@/lib/online-pulse/settings";
import { Badge, formatDate, Missing } from "./base";

type Mode = "alerts" | "assign" | "role";
const titles = { alerts: "알림 설정", assign: "프로젝트 배정", role: "프로젝트 권한" };
const buttons = { alerts: "알림 설정 저장", assign: "프로젝트 배정 저장", role: "권한 저장" };

export function AdminSettings({ mode }: { mode: Mode }) {
  const [data, setData] = useState<PulseSettings>();
  const [loadError, setLoadError] = useState(false);
  const [version, setVersion] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    void pulseJson<PulseSettings>("/api/online-pulse/admin/settings", { signal: controller.signal })
      .then((response) => {
        if (controller.signal.aborted) return;
        if (response.ok) setData(response.data);
        else setLoadError(true);
      }).catch(() => { if (!controller.signal.aborted) setLoadError(true); });
    return () => controller.abort();
  }, [version]);
  return <section className="card stack">
    <h2>{titles[mode]}</h2>
    {loadError ? <p role="status">관리 설정을 불러오지 못했습니다.</p> : data ? <SettingsForm data={data} mode={mode} reload={() => setVersion((value) => value + 1)} /> : <p role="status">설정을 불러오는 중</p>}
  </section>;
}

function SettingsForm({ mode, data, reload }: { mode: Mode; data: PulseSettings; reload: () => void }) {
  const [projectId, setProjectId] = useState(data.projects[0]?.id ?? "");
  const [profileId, setProfileId] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [waiting, setWaiting] = useState(false);
  const { file } = usePulse();
  const project = file?.projects.find(({ id }) => id === projectId);
  const end = validDay(project?.collectEnd) ? project.collectEnd : undefined;
  const isAlert = mode === "alerts";
  const ready = !waiting && (isAlert ? data.alerts !== null : data.assignments !== null);
  const alert = data.alerts?.find((row) => row.project_id === projectId);
  const assigned = data.assignments?.filter((row) => row.project_id === projectId) ?? [];
  const current = assigned.find((row) => row.profile_id === profileId);
  const people = mode === "role" ? data.people.filter(({ id }) => assigned.some((row) => row.profile_id === id)) : data.people;
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    const payload = { action: mode, projectId, profileId, role: fields.get("role"),
      assigned: fields.get("assigned") === "on", endWarning: fields.has("endWarning"), surge: fields.has("surge") };
    setBusy(true);
    setMessage("");
    try {
      const result = await pulseJson<{ ready?: boolean; error?: string; reason?: string }>("/api/online-pulse/admin/settings", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload)
      });
      if (result.data.ready === false) setWaiting(true);
      else if (result.ok) { setMessage("저장했습니다."); reload(); }
      else setMessage(result.data.error ?? "저장하지 못했습니다.");
    } catch {
      setMessage("저장하지 못했습니다.");
    } finally {
      setBusy(false);
    }
  }
  return <form className="stack" onSubmit={save}>
    {!ready && <p role="status"><Badge tone="warn">저장 준비 후 켜짐</Badge> 설정을 저장할 표가 아직 준비되지 않았습니다.</p>}
    {ready && !projectId && <p>수집기에서 등록한 프로젝트가 아직 없습니다.</p>}
    {ready && !isAlert && !people.length && <p>{mode === "role" ? "먼저 사람 화면에서 프로젝트에 배정해 주세요." : "배정할 허브 구성원이 없습니다."}</p>}
    <fieldset disabled={!ready || busy}>
      <label className="stack">프로젝트<select className="field" value={projectId} onChange={(event) => { setProjectId(event.target.value); setProfileId(""); setMessage(""); }}>
        <option value="" disabled>프로젝트 선택</option>{data.projects.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
      </select></label>
      {!isAlert && <label className="stack">사람<select className="field" value={profileId} onChange={(event) => { setProfileId(event.target.value); setMessage(""); }}>
        <option value="" disabled>사람 선택</option>{people.map(({ id, name, department }) => <option key={id} value={id}>{name} · {department}</option>)}
      </select></label>}
      <div className="stack" key={JSON.stringify([projectId, profileId, alert, current])}>
        {isAlert ? <>
          <label className="row"><input name="endWarning" type="checkbox" defaultChecked={alert?.end_warning ?? true} /> 종료 14일 전 회사 메일</label>
          <label className="row"><input name="surge" type="checkbox" defaultChecked={alert?.surge ?? true} /> 검색 관심 급상승 회사 메일</label>
        </> : mode === "assign" ? <label className="row"><input name="assigned" type="checkbox" defaultChecked={!!current} /> 프로젝트에 배정</label> :
          <label className="stack">역할<select className="field" name="role" defaultValue={current?.role ?? "viewer"}><option value="viewer">열람자</option><option value="editor">편집자</option></select></label>}
      </div>
      <button className="btn" disabled={!projectId || (!isAlert && !profileId)}>{buttons[mode]}</button>
    </fieldset>
    {message && <p role="status">{message}</p>}
    {isAlert && <>
      <section className="details stack"><h3>수집 누락</h3>
        <dl className="facts"><div><dt>확인 조건</dt><dd>일별 수집 값이 비어 있을 때</dd></div>
          <div><dt>확인 시각</dt><dd>오전 8시 · 한국 시간</dd></div><div><dt>확인 담당</dt><dd>측정 운영 담당</dd></div></dl>
        <p>수집 누락은 화면에서 확인합니다.</p>
        <Link className="text-link" href="/online-pulse/admin/status">수집 상태 보기</Link>
      </section>
      <section className="details stack"><h3>프로젝트 종료</h3>
        <dl className="facts"><div><dt>수집 종료일</dt><dd>{formatDate(end) || "종료일 없음"}</dd></div>
          <div><dt>종료 임박 · 14일 전</dt><dd>{end ? formatDate(addDays(end, -14)) : <Missing />}</dd></div>
          <div><dt>종료 안내 · 종료 다음 날</dt><dd>{end ? formatDate(addDays(end, 1)) : <Missing />}</dd></div>
          <div><dt>받는 사람</dt><dd>{project?.admins.join(", ") || "프로젝트 담당자"}</dd></div></dl>
        {project && <Link className="text-link" href={"/online-pulse/admin/project?" + new URLSearchParams({ 프로젝트: project.id })}>종료일 확인</Link>}
      </section>
    </>}
    {mode === "assign" && <div className="details stack"><h3>역할 현황</h3>
      <dl className="facts"><div><dt>관리자</dt><dd>측정 운영 담당</dd></div>
        {(["editor", "viewer"] as const).map((role) => <div key={role}><dt>{role === "editor" ? "편집자" : "열람자"}</dt>
          <dd>{data.assignments ? new Set(data.assignments.filter((row) => row.role === role).map((row) => row.profile_id)).size + "명" : <Missing />}</dd></div>)}
      </dl>
    </div>}
    {ready && mode === "assign" && !!assigned.length && <ul>{assigned.map((row) => {
      const person = data.people.find(({ id }) => id === row.profile_id);
      return person ? <li key={row.profile_id}>{person.name} · {row.role === "editor" ? "편집자" : "열람자"}</li> : null;
    })}</ul>}
  </form>;
}
