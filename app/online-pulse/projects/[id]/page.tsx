"use client";

import Link from "next/link";
import { use, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { Badge, formatDate, Missing, SampleBadge, Title, ProjectTabs, VALUE_KINDS } from "@/components/online-pulse-ui/base";
import { ProjectData, useTagRequests, type Detail } from "@/components/online-pulse-ui/project-data";
import { pulseJson } from "@/lib/online-pulse/client";
import { decodePathSegment, projectPath, projectTags, tagPath, type TagRequest } from "@/lib/online-pulse/tags";
import { addDays, periodOptions } from "@/lib/online-pulse/period";
import type { PulseProjectDetail } from "@/lib/online-pulse/types";
import { isIsoDate } from "@/lib/online-pulse/validate";

type Kind = "" | (typeof VALUE_KINDS)[number];
type Query = Record<string, string | string[] | undefined>;

const PHASES: Record<TagRequest["phase"], string> = {
  pending: "시험 수집 대기",
  checked: "잡힌 건수 확인",
  failed: "수집 안 됨",
  enabling: "켜는 중",
  enabled: "켜짐",
  deleting: "삭제 대기",
  deleted: "삭제 완료"
};

function ProjectSettings({ project }: { project: PulseProjectDetail }) {
  const [end, setEnd] = useState(project.collectEnd ?? "");
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    try {
      const response = await pulseJson("/api/online-pulse/requests", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ kind: "change_end", projectId: project.id, collectEnd: end })
      });
      setStatus(response.ok ? "요청을 저장했습니다. 다음 수집 때 반영합니다." : "요청을 저장하지 못했습니다.");
    } catch {
      setStatus("요청을 저장하지 못했습니다.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <form className="card stack" id="project-settings" onSubmit={save}>
      <h2>프로젝트 설정</h2>
      <label className="stack"><strong>수집 끝 날짜</strong><input type="date" className="field" required value={end} onChange={(event) => setEnd(event.target.value)} /></label>
      <div className="actions"><button className="btn" disabled={busy || !end || end === project.collectEnd}>요청 저장</button></div>
      {status ? <p role="status">{status}</p> : null}
    </form>
  );
}

function ProjectView({ data, query }: { data: Detail; query: Query }) {
  const router = useRouter();
  const { project, source, uploadedAt } = data;
  const [tag, setTag] = useState(typeof query["태그"] === "string" ? query["태그"] : "");
  const [kind, setKind] = useState<Kind>(VALUE_KINDS.find((item) => item === query["값"]) ?? "");
  const [settings, setSettings] = useState(query["설정"] === "1");
  const root = projectPath(project.id);
  const editable = data.canEdit && source === "live" && !project.readOnly && project.status !== "참고";
  const requests = useTagRequests(project.id, editable, true);
  const storedTags = projectTags(project);
  const tags = [...new Set([...storedTags, ...(requests?.tags.filter(({ phase }) => ["enabling", "enabled", "deleting"].includes(phase)).map(({ tag }) => tag) ?? [])])];
  const dates = periodOptions(project, tag);
  const defaultEnd = dates[0];
  const dateRange = (date: string) => formatDate(addDays(date, -6)) + " ~ " + formatDate(date);
  const [end, setEnd] = useState(typeof query["끝"] === "string" && dates.includes(query["끝"]) ? query["끝"] : "");
  const statuses = new Map(requests?.tags.map(({ tag, phase }) => [tag, PHASES[phase]]));
  const heroNumber = project.interestCalculation?.value ?? project.ratioToBaseline.value;
  const heroValue = heroNumber == null ? undefined : heroNumber.toLocaleString("ko-KR", { maximumFractionDigits: 2 });
  const curve = (project.loveCurve ?? []).filter(({ percent }) => Number.isFinite(percent) && percent >= 0);
  const curveMax = Math.max(100, ...curve.map(({ percent }) => percent));
  const open = formatDate(project.openDate);
  const refreshed = formatDate(project.generatedAt ?? uploadedAt, "time");
  function viewHref(page: string) {
    const params = new URLSearchParams();
    if (tag && tags.includes(tag)) params.set("태그", tag);
    if (kind) params.set("값", kind);
    if (end || defaultEnd) params.set("끝", end || defaultEnd);
    return root + (page ? "/" + page : "") + (params.size ? "?" + params : "");
  }

  function showSummary(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    router.push(viewHref("summary"));
  }

  return (
    <>
      <Title title={project.name} description={<>{open ? `오픈 ${open}` : <Missing />} · {project.status} <SampleBadge source={source} /></>} />
      <ProjectTabs screen="tags" href={viewHref} />
      <div className="grid pulse-form">
        <section className="card stack project-card">
          <span className="muted small">네이버 검색 관심 · 오픈 전 12주 평균 대비</span>
          <div>
            <strong className="big accent">{heroValue ?? ""}</strong>
            {heroValue ? <span className="muted">배</span> : <Missing />}
          </div>
          {curve.length >= 2 ? (
            <svg viewBox="0 0 240 90" role="img" aria-label="사랑 곡선 (오픈 4주 뒤 = 100)" className="pulse-chart">
              <polyline fill="none" stroke="currentColor" strokeWidth="2" points={curve.map(({ weekFromOpen, percent }) =>
                `${10 + ((weekFromOpen - curve[0].weekFromOpen) / Math.max(1, curve.at(-1)!.weekFromOpen - curve[0].weekFromOpen)) * 220},${80 - (percent / curveMax) * 70}`).join(" ")} />
            </svg>
          ) : <p className="muted small">사랑 곡선은 오픈 뒤 자료가 쌓이면 보입니다.</p>}
          {curve.length >= 2 ? <span className="muted small">사랑 곡선 (오픈 4주 뒤 = 100)</span> : null}
        </section>
        <section className="card stack">
          <h2>수집 기간</h2>
          <div className="between"><span className="muted">종료 예정</span><strong>{project.collectEnd ? formatDate(project.collectEnd) : <Missing />}</strong></div>
          <div className="between"><span className="muted">종료까지</span><strong>{(() => {
            const day = project.collectEnd?.slice(0, 10);
            if (!isIsoDate(day)) return "-";
            const left = Math.round((Date.parse(day + "T00:00:00Z") - Date.parse(new Date(Date.now() + 9 * 3600 * 1000).toISOString().slice(0, 10) + "T00:00:00Z")) / 86400000);
            return left < 0 ? "종료됨" : left === 0 ? "오늘 종료" : left + "일 남음";
          })()}</strong></div>
          <p className="muted small">종료 14일 전에 관리자에게 회사 메일로 알립니다.</p>
          {editable ? <div><button type="button" className="btn" onClick={() => { setSettings(true); window.setTimeout(() => document.getElementById("project-settings")?.scrollIntoView({ behavior: "smooth" }), 50); }}>연장하기</button></div> : null}
        </section>
      </div>
      <form className="stack" onSubmit={showSummary}>
        <fieldset className="tag-picker">
          <legend>태그</legend>
          <div className="pulse-wrap">
            <label className="tag-choice"><input type="radio" name="태그" value="" checked={!tag} onChange={() => { setTag(""); setEnd(""); }} /><span>전체</span></label>
            {tags.map((name) => (
              <label className="tag-choice" key={name}>
                <input type="radio" name="태그" value={name} checked={tag === name} onChange={() => { setTag(name); setEnd(""); }} />
                <span>#{name} · {statuses.get(name) ?? (storedTags.includes(name) ? "켜짐" : requests?.error ? "상태 확인 실패" : requests ? "켜짐" : "확인 중")}</span>
              </label>
            ))}
            {editable ? <Link className="btn alt" href={root + "/tags/new"}>+ 추가</Link> : null}
          </div>
        </fieldset>
        <div className="grid pulse-form">
          <section className="card stack">
            <h2>기간과 값 종류</h2>
            <label className="stack">
              <strong>기간 · 끝 날짜까지 7일</strong>
              <select className="field" name="기간" disabled={!defaultEnd} value={end} onChange={(event) => setEnd(event.target.value)}>
                <option value="">{defaultEnd ? dateRange(defaultEnd) : ""}</option>
                {dates.filter((date) => date !== defaultEnd || end === date).map((date) => <option value={date} key={date}>{dateRange(date)}</option>)}
              </select>
              {!defaultEnd && <span><Missing /></span>}
            </label>
            <label className="stack">
              <strong>값 종류</strong>
              <select className="field" name="값" value={kind} onChange={(event) => setKind(event.target.value as Kind)}>
                <option value="">모든 값 종류</option>
                {VALUE_KINDS.map((option) => <option key={option}>{option}</option>)}
              </select>
            </label>
            <div className="actions"><button className="btn">태그 요약 보기</button></div>
          </section>
          <section className="card stack">
            <h2>측정 기준</h2>
            <p>네이버 검색 관심 · 오픈 전 12주 평균 대비</p>
            <p>최근 갱신 · {refreshed || <Missing />}</p>
            {editable ? <div><button type="button" className="text-link" aria-expanded={settings} onClick={() => setSettings(!settings)}>프로젝트 설정</button></div> : null}
          </section>
        </div>
        {editable && requests?.tags.some(({ phase }) => phase !== "deleted" && phase !== "enabled") && (
          <section className="card stack"><h2>태그 요청</h2>
            {requests.tags.filter(({ phase }) => phase !== "deleted" && phase !== "enabled").map(({ tag, phase }) => (
              <div className="between rule" key={tag}><strong>#{tag}</strong><Badge tone="tint">{PHASES[phase]}</Badge>
                {(phase === "pending" || phase === "checked" || phase === "failed") && (
                  <Link className="text-link" href={tagPath(project.id, tag) + (phase === "pending" ? "/pending" : "/check")}>요청 보기</Link>
                )}
              </div>
            ))}
          </section>
        )}
        {editable && requests?.error && <p role="status">{requests.error}</p>}
      </form>
      {editable && settings && <>
        <ProjectSettings project={project} />
        <section className="card stack"><h2>수집 태그</h2>
          {tags.filter((name) => {
            const state = requests?.tags.find(({ tag }) => tag === name);
            return requests && !requests.error && (!state || ["enabling", "enabled"].includes(state.phase));
          }).map((name) => <div className="between rule" key={name}><strong>#{name}</strong><Link className="text-link" href={tagPath(project.id, name) + "/delete"}>태그 삭제</Link></div>)}
        </section>
      </>}
    </>
  );
}

export default function ProjectDetailPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Query> }) {
  const id = decodePathSegment(use(params).id);
  const query = use(searchParams);
  return <ProjectData key={id} id={id}>{(data) => <ProjectView data={data} query={query} />}</ProjectData>;
}
