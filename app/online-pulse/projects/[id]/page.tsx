"use client";

import Link from "next/link";
import { use, useEffect, useState, type FormEvent } from "react";
import { Badge, Channel, CHANNELS, formatDate, Missing, SampleBadge, Title, VALUE_KINDS, ValueLegend } from "@/components/online-pulse-ui/base";
import { pulseJson, usePulse } from "@/lib/online-pulse/client";
import type { PulseDataSource, PulseProjectDetail } from "@/lib/online-pulse/types";

type Kind = "" | (typeof VALUE_KINDS)[number];
type Selection = { tag: string; kind: Kind };
type DetailResponse = { project: PulseProjectDetail; source: PulseDataSource; uploadedAt: string | null };
type Result =
  | { state: "loading" | "missing" | "error" }
  | { state: "ready"; data: DetailResponse };

const tagName = (value: string) => value.trim().replace(/^#+/, "");
const METRICS = {
  naver: { id: "weekly_index_last", label: "주간 검색 관심 지수", kind: VALUE_KINDS[0], tone: "tint" },
  youtube: { id: "yt_posts", label: "영상 표본 수", kind: VALUE_KINDS[1], tone: undefined },
  instagram: { id: "ig_posts_merged", label: "게시물 표본 집계", kind: VALUE_KINDS[1], tone: undefined },
  facebook: null,
  tiktok: null
} as const;

function TagSummary({ project, selection, source }: { project: PulseProjectDetail; selection: Selection; source: PulseDataSource }) {
  return (
    <section className="card stack" id="tag-summary" aria-label="태그 요약">
      <h2>태그 요약 · {selection.tag ? `#${selection.tag}` : "전체"}</h2>
      {CHANNELS.map(({ id }) => {
        const metric = METRICS[id];
        const series = metric && (!selection.kind || selection.kind === metric.kind)
          ? project.series?.filter((entry) => entry.channel === id && entry.metric === metric.id && (selection.tag ? tagName(entry.term ?? "") === selection.tag : !entry.term))
          : undefined;
        const latest = series?.flatMap(({ points }) => points).reduce<{ date: string; value: number } | null>(
          (current, point) => !current || point.date > current.date ? point : current, null
        );
        const failed = project.recentFailures?.some((failure) => failure.channel === id)
          && project.lastFailedAt && (!project.lastCollectedAt || Date.parse(project.lastFailedAt) > Date.parse(project.lastCollectedAt));
        return (
          <div className="between rule" key={id}>
            <Channel id={id} />
            {metric && latest && !failed ? (
              <span className="row">
                <span>{formatDate(latest.date)} · {metric.label} <strong>{latest.value.toLocaleString("ko-KR")}</strong></span>
                <Badge tone={metric.tone}>{metric.kind}</Badge><SampleBadge source={source} />
              </span>
            ) : <Missing />}
          </div>
        );
      })}
    </section>
  );
}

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

function ProjectView({ data }: { data: DetailResponse }) {
  const { role } = usePulse();
  const { project, source, uploadedAt } = data;
  const [tag, setTag] = useState("");
  const [kind, setKind] = useState<Kind>("");
  const [selection, setSelection] = useState<Selection | null>(null);
  const [settings, setSettings] = useState(false);
  const tags = [...new Set([...(project.baselineTags ?? []), ...(project.workTags ?? [])].map(tagName).filter(Boolean))];
  const dates = (project.series ?? []).flatMap(({ points }) => points.map((point) => point.date)).sort();
  const first = formatDate(dates[0]);
  const last = formatDate(dates.at(-1));
  const period = first && last ? (first === last ? first : `${first} ~ ${last}`) : "";
  const open = formatDate(project.openDate);
  const refreshed = formatDate(project.generatedAt ?? uploadedAt, "time");
  const editable = role === "admin" && !project.readOnly && project.status !== "참고";

  function showSummary(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSelection({ tag, kind });
  }

  return (
    <>
      <Title title={project.name} description={<>{open ? `오픈 ${open}` : <Missing />} · {project.status} <SampleBadge source={source} /></>} />
      <form className="stack" onSubmit={showSummary}>
        <fieldset className="tag-picker">
          <legend>태그</legend>
          <div className="pulse-wrap">
            <label className="tag-choice"><input type="radio" name="태그" value="" checked={!tag} onChange={() => setTag("")} /><span>전체</span></label>
            {tags.map((name) => (
              <label className="tag-choice" key={name}>
                <input type="radio" name="태그" value={name} checked={tag === name} onChange={() => setTag(name)} />
                <span>#{name} <small>상태 미확인</small></span>
              </label>
            ))}
            {editable ? <button className="btn alt" type="button" disabled title="태그 추가 기능은 준비 중입니다">+ 추가</button> : null}
          </div>
        </fieldset>
        <div className="grid pulse-form">
          <section className="card stack">
            <h2>기간과 값 종류</h2>
            <label className="stack">
              <strong>기간</strong>
              <select className="field" name="기간" disabled={!period} aria-describedby={!period ? "period-missing" : undefined}><option>{period}</option></select>
              {!period ? <span id="period-missing"><Missing /></span> : null}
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
        {selection ? <TagSummary project={project} selection={selection} source={source} /> : null}
      </form>
      {editable && settings ? <ProjectSettings project={project} /> : null}
    </>
  );
}

function ProjectDetail({ id }: { id: string }) {
  const [result, setResult] = useState<Result>({ state: "loading" });
  useEffect(() => {
    const controller = new AbortController();
    void pulseJson<DetailResponse>(`/api/online-pulse/projects/${encodeURIComponent(id)}`, { signal: controller.signal })
      .then((response) => {
        if (controller.signal.aborted) return;
        if (response.ok && response.data.project) setResult({ state: "ready", data: response.data });
        else setResult({ state: response.status === 404 ? "missing" : "error" });
      })
      .catch(() => { if (!controller.signal.aborted) setResult({ state: "error" }); });
    return () => controller.abort();
  }, [id]);

  return (
    <>
      <ValueLegend />
      {result.state === "ready" ? <ProjectView data={result.data} /> : result.state === "loading" ? (
        <p className="muted" role="status">불러오는 중</p>
      ) : (
        <p role="status">{result.state === "missing" ? "프로젝트를 찾을 수 없습니다." : "프로젝트를 불러오지 못했습니다."}{" "}
          <Link className="text-link" href="/online-pulse/projects">목록으로</Link>
        </p>
      )}
    </>
  );
}

export default function ProjectDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  return <ProjectDetail key={id} id={id} />;
}
