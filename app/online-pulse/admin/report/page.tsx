"use client";

import Link from "next/link";
import { useState } from "react";
import { Badge, Channel, formatDate, Missing, SampleBadge, Title, ValueLegend, VALUE_KINDS } from "@/components/online-pulse-ui/base";
import { ProjectData, type Detail } from "@/components/online-pulse-ui/project-data";
import { usePulse } from "@/lib/online-pulse/client";
import { average, metricPoints, sum, weekEnding } from "@/lib/online-pulse/period";
import { projectPath, projectTags } from "@/lib/online-pulse/tags";

const metrics = [
  ["naver", "daily_search_interest", "검색 관심 일평균", "점", 0, average],
  ["youtube", "daily_likes", "좋아요", "개", 1, sum],
  ["instagram", "daily_sample_index", "표본 지수", "점", 1, "latest"],
  ["facebook", "weekly_top_posts", "상위 게시물 표본", "건", 2, "latest"],
  ["tiktok", "weekly_top_posts", "상위 게시물 표본", "건", 2, "latest"]
] as const;

function formatValue(value: number | undefined | null, unit: string) {
  return value == null ? <Missing /> : value.toLocaleString("ko-KR", { maximumFractionDigits: 2 }) + unit;
}

function Report({ detail, selector }: { detail: Detail; selector: React.ReactNode }) {
  const { project, source } = detail;
  const [tag, setTag] = useState("");
  const [selectedEnd, setSelectedEnd] = useState("");
  const tags = [...new Set([...projectTags(project), ...(project.enabledTags ?? [])])];
  const channels = metrics.map(([id, metric, label, unit, kind, aggregate]) => ({
    id, label, unit, kind, aggregate, points: metricPoints(project, id, metric, tag)
  }));
  const blogs = metricPoints(project, "naver", "daily_blog_results", tag);
  const dates = [...new Set([...channels.flatMap(({ points }) => [...points.keys()]), ...blogs.keys()])].sort().reverse();
  const end = dates.includes(selectedEnd) ? selectedEnd : dates[0];
  const days = end ? weekEnding(end) : [];
  const period = end ? `${formatDate(days[0])} ~ ${formatDate(end)}` : null;
  const likes = channels.find(({ id }) => id === "youtube")?.points;
  const missed = days.filter((date) => !likes?.has(date));
  const waiting = !!tag && project.enabledTags?.includes(tag) && !days.length;
  const summary = new URLSearchParams();
  if (tag) summary.set("태그", tag);
  if (end) summary.set("끝", end);
  const latestInterest = [...metricPoints(project, "naver", "daily_search_interest").keys()].sort().at(-1);
  const ratio = !tag && end && end === latestInterest ? project.ratioToBaseline.value : undefined;
  return <div className="grid pulse-report">
    <section className="card stack"><h2>리포트 선택</h2>
      <form className="stack" id="report-selection">
        {selector}
        <label className="stack"><strong>태그</strong><select className="field" value={tag} onChange={(event) => { setTag(event.target.value); setSelectedEnd(""); }}>
          <option value="">전체</option>{tags.map((tag) => <option key={tag} value={tag}>#{tag}</option>)}
        </select></label>
        <label className="stack"><strong>기간</strong><select className="field" value={end ?? ""} disabled={!dates.length} onChange={(event) => setSelectedEnd(event.target.value)}>
          {!dates.length && <option value="" />}{dates.map((date) => <option key={date} value={date}>{formatDate(weekEnding(date)[0])} ~ {formatDate(date)}</option>)}
        </select>{!dates.length && <span><Missing /></span>}</label>
      </form>
      <dl className="facts"><div><dt>측정 방법</dt><dd><Missing /></dd></div><div><dt>기준 기간</dt><dd>오픈 전 12주</dd></div></dl>
      <Link className="text-link" href={projectPath(project.id) + "/summary" + (summary.size ? "?" + summary : "")}>태그 요약 보기</Link>
    </section>
    <article className="mail"><div className="mailhead between"><div><h2>{project.name} 주간 리포트</h2>
      <p className="muted">{period || <Missing />}</p><p className="muted">태그 {tag ? "#" + tag : "전체"}</p></div>
      <div className="row"><Badge tone="tint">미리보기</Badge><SampleBadge source={source} /></div>
    </div>
      <div className="stack" id="report-values" hidden={waiting}><div><strong>현재 검색 관심 {formatValue(ratio, "배")}</strong>
        <p className="muted">오픈 전 12주 평균 대비 · 네이버 블로그 검색 결과 {formatValue(sum(days.map((date) => blogs.get(date))), "건")}</p></div>
        <div className="channel-list">{channels.map(({ id, label, unit, kind, aggregate, points }) => {
          const values = days.map((date) => points.get(date));
          const value = aggregate === "latest" ? values.filter((value) => value !== undefined).at(-1) : aggregate(values);
          return <div className="between rule channel-row" key={id}>
            <div className="row"><Channel id={id} /><span className="muted">{label}</span></div>
            <div className="row"><Badge tone={kind === 0 ? "tint" : kind === 2 ? "weekly" : undefined}>{VALUE_KINDS[kind]}</Badge><strong className="num">{formatValue(value, unit)}</strong></div>
          </div>;
        })}</div>
        {missed.length > 0 && <div className="notice warn compact-notice"><strong>구글+유튜브 수집 안 됨</strong>
          <span>{missed.map((date) => formatDate(date)).join(", ")}</span>
          {days.length > missed.length && <span>좋아요는 수집된 {days.length - missed.length}일의 합계입니다.</span>}
        </div>}
      </div>
      <div id="report-wait" hidden={!waiting}><div className="notice warn"><div><strong>첫 정기 수집 대기</strong>
        <p>#{tag}의 첫 정기 수집이 끝나면 값이 표시됩니다.</p>
      </div></div></div>
    </article>
  </div>;
}

export default function ReportPage() {
  const { file } = usePulse();
  const [selected, setSelected] = useState("");
  const projects = file?.projects ?? [];
  const id = projects.find((project) => project.id === selected)?.id || projects.find(({ name }) => name === "노원달빛산책")?.id || projects[0]?.id;
  const selector = <label className="stack"><strong>프로젝트</strong><select className="field" value={id} onChange={(event) => setSelected(event.target.value)}>
    {projects.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
  </select></label>;
  return <><ValueLegend /><Title title="리포트" description="프로젝트별 기간 리포트와 측정 기준을 확인합니다." />
    {id ? <ProjectData key={id} id={id} showLegend={false} loadingControls={selector}>
      {(detail) => <Report detail={detail} selector={selector} />}
    </ProjectData> : <Missing />}
  </>;
}
