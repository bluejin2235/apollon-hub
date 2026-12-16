"use client";

import Link from "next/link";
import { Fragment, use, useState, useSyncExternalStore, type ReactNode } from "react";
import { Badge, Channel, formatDate, Missing, SampleBadge, Title, ValueLegend, VALUE_KINDS } from "@/components/online-pulse-ui/base";
import { ChartValues } from "@/components/online-pulse-ui/chart-values";
import { ProjectData, type Detail } from "@/components/online-pulse-ui/project-data";
import { usePulse } from "@/lib/online-pulse/client";
import { addDays, average, inferredMetricGaps, metricPoints, periodOptions, projectMetricPoints, selectedInterest, selectedInterestExplanation, todayInSeoul, validDay, weekEnding } from "@/lib/online-pulse/period";
import { tagName } from "@/lib/online-pulse/tags";

const number = (value: number) => value.toLocaleString("ko-KR", { maximumFractionDigits: 2 });
const shortDate = new Intl.DateTimeFormat("ko-KR", { month: "long", day: "numeric", timeZone: "Asia/Seoul" });

function subscribeToHash(onChange: () => void) {
  window.addEventListener("hashchange", onChange);
  return () => window.removeEventListener("hashchange", onChange);
}

const isCurveHash = () => window.location.hash === "#curve";
const getServerCurve = () => false;

function Value({ value, unit }: { value?: number; unit: string }) {
  return value === undefined ? <Missing /> : <>{number(value)}{unit}</>;
}

function Chart({ labels, series, title }: { labels: string[]; series: (number | undefined)[][]; title: string }) {
  const values = series.flat().filter((value) => value !== undefined);
  if (!values.length) return <p className="upcoming" role="status"><Missing /> 선택한 7일에 들어온 자료가 없습니다. 자료가 들어오면 두 줄 그래프가 여기 나옵니다.</p>;
  const top = Math.max(2, Math.ceil(Math.max(...values) / 2) * 2);
  const x = (index: number) => 60 + 624 * index / Math.max(1, labels.length - 1);
  const y = (value: number) => 164 - 144 * value / top;
  return <div className="pulse-chart-scroll" tabIndex={0} role="region" aria-label={title}><svg className="pulse-chart" viewBox="0 0 720 201" role="img" aria-label={title}>
    {[20, 92, 164].map((line, index) => <Fragment key={line}>
      <path d={`M60 ${line}H684`} stroke="var(--line)" />
      <text className="pulse-axis-value" x="48" y={line + 4} textAnchor="end">{number(top * (1 - index / 2))}</text>
    </Fragment>)}
    {series.map((points, seriesIndex) => (
      <g className={seriesIndex === 0 ? "pulse-series" : "pulse-series secondary"} key={seriesIndex}>
        {points.map((value, index) => {
          const previous = points[index - 1];
          return value === undefined ? null : <g key={index}>
            {previous !== undefined && <line x1={x(index - 1)} y1={y(previous)} x2={x(index)} y2={y(value)} />}
            <circle cx={x(index)} cy={y(value)} r="4"><title>{labels[index] + " · " + number(value)}</title></circle>
          </g>;
        })}
      </g>
    ))}
    {labels.map((label, index) => <text key={label} className={index === labels.length - 1 ? "pulse-axis-end" : labels.length > 3 && index % 2 === 1 ? "pulse-axis-intermediate" : undefined} x={x(index)} y="190" textAnchor="middle">{label}</text>)}
  </svg></div>;
}

function Comparison({ detail, curve, words, initialWord, picker, tabs }: { detail: Detail; curve: boolean; words: string[]; initialWord: string; picker: ReactNode; tabs: ReactNode }) {
  const { project, source } = detail;
  const [selectedWord, setSelectedWord] = useState(initialWord);
  const baselineWord = selectedWord || project.monthlyReport?.baselineWord || words[0] || "";
  const interest = projectMetricPoints(project, "naver", "daily_search_interest", "");
  const baseline = baselineWord ? metricPoints(project, "naver", "daily_baseline_interest", tagName(baselineWord)) : new Map<string, number>();
  const interestGaps = inferredMetricGaps(project, "naver", "daily_search_interest", "");
  const baselineGaps = baselineWord ? inferredMetricGaps(project, "naver", "daily_baseline_interest", tagName(baselineWord)) : undefined;
  const optionsForPeriod = periodOptions(project, "", baseline.keys());
  const [selectedEnd, setSelectedEnd] = useState("");
  const end = optionsForPeriod.includes(selectedEnd) ? selectedEnd : optionsForPeriod[0];
  const dates = end ? weekEnding(end) : [];
  const projectValues = dates.map((date) => interest.get(date));
  const baselineValues = dates.map((date) => baseline.get(date));
  const open = validDay(project.openDate) ? project.openDate : undefined;
  const today = todayInSeoul();
  const baselineAverage = average(baselineValues);
  const calculation = selectedInterest(project, "", end);
  const ratio = calculation.value;
  const weeks = [4, 12, 52];
  const curveByWeek = new Map((project.loveCurve ?? []).filter(({ percent }) => Number.isFinite(percent) && percent >= 0)
    .map(({ weekFromOpen, percent }) => [weekFromOpen, percent]));
  const anchor = curveByWeek.get(4);
  const milestones = weeks.map((week) => {
    const date = open ? addDays(open, week * 7) : undefined;
    const point = curveByWeek.get(week);
    return { week, date, value: anchor && date && date < today && point !== undefined ? point / anchor * 100 : undefined };
  });
  const allMissing = [...projectValues, ...baselineValues].every((value) => value === undefined);
  const missing = !allMissing && (projectValues.some((value) => value === undefined) || baselineValues.some((value) => value === undefined));
  const options = [...new Set([project.monthlyReport?.baselineWord, ...words].filter((word): word is string => Boolean(word)))];

  return <>
    <div className="pulse-wrap"><span>{project.name} · 기준어 {baselineWord || <Missing />}</span><SampleBadge source={source} /></div>
    <section className="card">
      <div className="row" style={{ flexWrap: "wrap", alignItems: "flex-end", gap: 16 }}>
        {picker}
        {options.length > 1 && <label className="stack"><strong>기준어</strong><select className="field" value={baselineWord} onChange={(event) => setSelectedWord(event.target.value)}>
          {options.map((word) => <option key={word}>{word}</option>)}
        </select></label>}
        <label className="stack" hidden={curve}><strong>기간 · 끝 날짜까지 7일</strong><select className="field" value={end ?? ""} disabled={!end} onChange={(event) => setSelectedEnd(event.target.value)}>
          {optionsForPeriod.map((date) => <option key={date} value={date}>{formatDate(addDays(date, -6))} ~ {formatDate(date)}</option>)}
        </select></label>
      </div>
    </section>
    {tabs}
    <div id="interest" className="stack compare-panel" hidden={curve}>
      <p className="muted">선택 7일 · {end ? `${formatDate(dates[0])} ~ ${formatDate(end)}` : <Missing />}</p>
      <div className="grid pulse-two">
        <section className="card stack"><div className="row"><Channel id="naver" /><Badge tone="tint">{VALUE_KINDS[0]}</Badge></div>
          <h2>선택 7일 검색 관심 배수</h2><div><strong className="big accent">{ratio === undefined ? "" : number(ratio) + "배"}</strong>{ratio === undefined && <Missing />}</div>
          <p>{selectedInterestExplanation(calculation)}</p>
        </section>
        <section className="card stack"><div className="row"><Channel id="naver" /><Badge tone="tint">{VALUE_KINDS[0]}</Badge></div>
          <h2>{baselineWord || "기준어"}</h2><div><strong className="big accent"><Value value={baselineAverage} unit="점" /></strong></div>
          <p>기준어의 선택 7일 검색 관심 일평균</p>
        </section>
      </div>
      <section className="card stack"><h2>네이버 일별 검색 관심</h2>
        <Chart labels={dates.map((date) => shortDate.format(new Date(date)))} series={[projectValues, baselineValues]} title="프로젝트와 기준어의 일별 검색 관심" />
        {!!dates.length && !allMissing && <ChartValues labels={dates.map((date) => formatDate(date))} series={[
          { name: project.name, unit: "점", values: projectValues },
          { name: baselineWord || "기준어", unit: "점", values: baselineValues }
        ]} />}
        {!allMissing && <div className="pulse-wrap"><span className="row"><i className="pulse-key" />{project.name}</span><span className="row"><i className="pulse-key secondary" />{baselineWord || "기준어"}</span>{missing && <Missing />}</div>}
        {missing && <div className="pulse-days">{dates.map((date, index) => projectValues[index] === undefined || baselineValues[index] === undefined ? (
          <div key={date}><span>{shortDate.format(new Date(date))}</span>{projectValues[index] === undefined && <span>{project.name} {interestGaps.has(date) ? "자료일 추정으로 빈 값" : <Missing />}</span>}
            {baselineValues[index] === undefined && <span>{baselineWord || "기준어"} {baselineGaps?.has(date) ? "자료일 추정으로 빈 값" : <Missing />}</span>}</div>
        ) : null)}</div>}
      </section>
    </div>
    <div id="curve" className="compare-panel" hidden={!curve}><section className="card stack">
      <div className="between"><h2>{project.name} 사랑 곡선</h2><Badge tone="tint">{VALUE_KINDS[0]}</Badge></div>
      <p>오픈 4주 뒤의 네이버 검색 관심을 100으로 두고 이후에 남은 비율을 봅니다.</p>
      <Chart labels={weeks.map((week) => `오픈 ${week}주`)} series={[milestones.map(({ value }) => value)]} title="오픈 이후 네이버 검색 관심이 남은 비율" />
      <ChartValues labels={milestones.map(({ week, date }) => `오픈 ${week}주${date ? " · " + formatDate(date) : ""}`)} series={[{ name: project.name, unit: "%", values: milestones.map(({ value }) => value) }]} />
      <div className="row"><i className="pulse-key" />{project.name} · 오픈 4주 뒤 기준</div>
      <dl className="facts">{milestones.map(({ week, date, value }) => <div key={week}><dt>{week}주 뒤 {date && `· ${formatDate(date)}`}</dt><dd><Value value={value} unit="" /></dd></div>)}</dl>
    </section></div>
  </>;
}

export default function ComparePage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const query = use(searchParams);
  const { file, loading } = usePulse();
  const [selected, setSelected] = useState(query["프로젝트"] ?? "");
  const curve = useSyncExternalStore(subscribeToHash, isCurveHash, getServerCurve);
  const projects = file?.projects ?? [];
  const id = projects.find((project) => project.id === selected)?.id || projects.find(({ name }) => name === "노원달빛산책")?.id || projects[0]?.id;
  const picker = projects.length > 1 ? <label className="stack"><strong>프로젝트</strong><select className="field" value={id} onChange={(event) => setSelected(event.target.value)}>
    {projects.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
  </select></label> : null;
  const tabs = <nav className="history-tabs" aria-label="비교 기준">
    <a href="#interest" aria-current={!curve ? "page" : undefined}>검색 관심 비교</a>
    <a href="#curve" aria-current={curve ? "page" : undefined}>사랑 곡선</a>
  </nav>;
  return <>
    <ValueLegend />
    <Title title="비교" action={<Link className="btn alt" href="/online-pulse/projects">프로젝트 목록</Link>} />
    {id ? <ProjectData key={id} id={id} showLegend={false}>{(detail) => <Comparison detail={detail} curve={curve} words={file?.baselineWords ?? []} initialWord={file?.baselineWords?.find((word) => word === query["기준어"]) ?? ""} picker={picker} tabs={tabs} />}</ProjectData>
      : <>{tabs}{loading ? <p role="status">불러오는 중</p> : <Missing />}</>}
  </>;
}
