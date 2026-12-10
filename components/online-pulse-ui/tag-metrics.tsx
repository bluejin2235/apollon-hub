"use client";

import Link from "next/link";
import { Fragment, use } from "react";
import { Badge, Channel, formatDate, Mark, Missing, SampleBadge, Title, ProjectTabs, PROJECT_METRIC_TABS, VALUE_KINDS } from "./base";
import { ProjectData, type Detail } from "./project-data";
import { usePulse } from "@/lib/online-pulse/client";
import { projectPath, tagName } from "@/lib/online-pulse/tags";

type Screen = (typeof PROJECT_METRIC_TABS)[number][0] | "empty";
type Query = Record<string, string | string[] | undefined>;
type Day = { date: string; value: number | undefined };
const shortDate = new Intl.DateTimeFormat("ko-KR", { month: "long", day: "numeric", timeZone: "Asia/Seoul" });
const number = (value: number) => value.toLocaleString("ko-KR", { maximumFractionDigits: 2 });
const addDays = (date: string, offset: number) => new Date(Date.parse(date) + offset * 86400000).toISOString().slice(0, 10);
const validDay = (value: unknown): value is string => typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value)) && addDays(value, 0) === value;
const todayInSeoul = () => new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10);

function Kind({ index }: { index: number }) {
  return <Badge tone={index === 0 ? "tint" : index === 2 ? "weekly" : undefined}>{VALUE_KINDS[index]}</Badge>;
}

function Value({ value, unit }: { value?: number | null; unit: string }) {
  return value == null ? <Missing /> : <>{number(value)}{unit}</>;
}

function Chart({ days, title }: { days: Day[]; title: string }) {
  if (!days.length) return <div><Missing /></div>;
  const values = days.flatMap(({ value }) => value === undefined ? [] : [value]);
  const max = values.length ? Math.max(1, Math.ceil(Math.max(...values) / 2) * 2) : null;
  const x = (index: number) => 60 + index * (728 / Math.max(days.length - 1, 1));
  const y = (value: number) => 164 - value / (max ?? 1) * 144;
  return <svg className="pulse-chart" viewBox="0 0 820 220" role="img" aria-label={title}>
    {[20, 92, 164].map((line, index) => <Fragment key={line}>
      <path d={`M60 ${line}H788`} stroke="var(--line)" />
      {max != null && <text className="pulse-axis-value" x="48" y={line + 4} textAnchor="end">{number(max * (1 - index / 2))}</text>}
    </Fragment>)}
    {days.map(({ date, value }, index) => {
      const previous = days[index - 1]?.value;
      return <Fragment key={date}>
        {value === undefined ? <g>
          <rect className="missing-band" x={x(index) - 26} y="20" width="52" height="144" rx="3" />
          <text x={x(index)} y="49" textAnchor="middle">수집</text><text x={x(index)} y="66" textAnchor="middle">안 됨</text>
        </g> : <g className="pulse-series">
          {previous != null && <line x1={x(index - 1)} y1={y(previous)} x2={x(index)} y2={y(value)} />}
          <circle cx={x(index)} cy={y(value)} r="4"><title>{number(value)}</title></circle>
        </g>}
        <text className={index === days.length - 1 ? "pulse-axis-end" : index % 2 === 1 ? "pulse-axis-intermediate" : undefined} x={x(index)} y="190" textAnchor="middle">{shortDate.format(new Date(date))}</text>
        {value === undefined && <text x={x(index)} y="207" textAnchor="middle">빈칸</text>}
      </Fragment>;
    })}
  </svg>;
}

function sum(days: Day[]) {
  const values = days.flatMap(({ value }) => value === undefined ? [] : [value]);
  return values.length ? values.reduce((total, value) => total + value, 0) : undefined;
}

function MetricCard({ title, description, value, unit, kind, children }: {
  title: string; description?: string; value?: number | null; unit: string; kind: number; children?: React.ReactNode;
}) {
  return <section className="card stack metric">
    <h2>{title}</h2>{description && <p className="muted small">{description}</p>}
    <div><Kind index={kind} /></div>
    <div><strong className="big accent">{value == null ? "" : number(value) + unit}</strong>{value == null && <Missing />}</div>
    {children}
  </section>;
}

function ChartCard({ title, days, reaction = false }: { title: string; days: Day[]; reaction?: boolean }) {
  return <section className="card stack">
    <div className="between"><h2>{title}</h2></div><Chart title={title} days={days} />
    {reaction && <div className="pulse-wrap small"><span className="row"><i className="pulse-key" />집계 값</span><span className="row"><i className="missing-key" />수집 안 됨 · 빈칸</span></div>}
  </section>;
}

function Metrics({ detail, screen, query }: { detail: Detail; screen: Screen; query: Query }) {
  const { project, source } = detail;
  const { role } = usePulse();
  const root = projectPath(project.id);
  const tag = typeof query["태그"] === "string" ? tagName(query["태그"]) : "";
  const kind = VALUE_KINDS.find((item) => item === query["값"]);
  const show = (index: number) => !kind || kind === VALUE_KINDS[index];
  const series = project.series?.filter((entry) => tagName(entry.term ?? "") === tag) ?? [];
  const today = todayInSeoul();
  const latestDate = series.flatMap(({ points }) => points.map(({ date }) => date)).filter((date) => validDay(date) && date < today).sort().at(-1);
  const end = validDay(query["끝"]) && query["끝"] < today ? query["끝"] : latestDate;
  const dates = end ? Array.from({ length: 7 }, (_, index) => addDays(end, index - 6)) : [];
  const context = new URLSearchParams();
  if (tag) context.set("태그", tag);
  if (kind) context.set("값", kind);
  if (end) context.set("끝", end);
  const href = (page: string, day?: string) => {
    const params = new URLSearchParams(context);
    if (day) params.set("누락", day);
    return root + (page ? "/" + page : "") + (params.size ? "?" + params : "");
  };

  const failedDay = (channel: string, date: string) => {
    const failed = project.lastFailedAt;
    if (!failed || !project.recentFailures?.some((entry) => entry.channel === channel)) return false;
    if (project.lastCollectedAt && Date.parse(project.lastCollectedAt) >= Date.parse(failed)) return false;
    return Number.isFinite(Date.parse(failed)) && new Date(Date.parse(failed) + 9 * 3600000).toISOString().slice(0, 10) === date;
  };
  const points = (channel: string, metric: string) => series
    .filter((entry) => entry.channel === channel && entry.metric === metric)
    .flatMap((entry) => entry.points)
    .filter(({ date, value }) => validDay(date) && value >= 0 && date < today && !failedDay(channel, date));
  const daily = (channel: string, metric: string): Day[] => {
    const values = new Map(points(channel, metric).map(({ date, value }) => [date, value]));
    return dates.map((date) => ({ date, value: values.get(date) }));
  };
  const latest = (channel: string, metric: string) => points(channel, metric)
    .filter(({ date }) => dates.includes(date)).sort((a, b) => b.date.localeCompare(a.date))[0]?.value;

  const interest = daily("naver", "daily_search_interest");
  const reviews = daily("naver", "daily_blog_results");
  const likes = daily("youtube", "daily_likes");
  const interestCount = interest.filter(({ value }) => value != null).length;
  const average = interestCount ? (sum(interest) ?? 0) / interestCount : undefined;
  const ratio = !tag && end === latestDate ? project.ratioToBaseline.value : undefined;
  const reviewTotal = sum(reviews);
  const likesTotal = sum(likes);
  const instagram = latest("instagram", "daily_sample_index");
  const weekly = (["facebook", "tiktok"] as const).map((id) => ({ id, value: latest(id, "weekly_top_posts") }));
  const gap = likes.find(({ value }) => value === undefined);
  const chosenGap = likes.find(({ date, value }) => date === query["누락"] && value === undefined) ?? gap;
  const gapLabel = chosenGap ? shortDate.format(new Date(chosenGap.date)) + " 수집 안 됨" : "수집 안 됨";
  const title = screen === "empty" ? "수집 누락" : screen === "summary" ? "태그 요약" : PROJECT_METRIC_TABS.find(([id]) => id === screen)?.[1] ?? "";
  const firstCollection = project.enabledTags?.includes(tag) && !series.some(({ points }) => points.length);
  const showScreen = screen === "summary" || (screen === "reactions" ? show(1) || show(2) : show(0));

  function GapNotice({ compact = false }: { compact?: boolean }) {
    return <div className={`notice warn ${compact ? "compact-notice" : ""}`}>
      {!compact && <Mark name="warning" tone="warn" />}<div><strong>구글+유튜브 · {gapLabel}</strong>
        <p><Link className="text-link" href={href("empty", chosenGap?.date)}>빈 값 안내 보기</Link></p>
      </div>
    </div>;
  }

  const channelRows = [
    { id: "naver", label: "검색 관심 일평균", kind: 0, value: average, unit: "점" },
    { id: "naver", label: "주간 검색 관심 지수", kind: 0, value: latest("naver", "weekly_index_last"), unit: "점" },
    { id: "youtube", label: "좋아요", kind: 1, value: likesTotal, unit: "개" },
    { id: "youtube", label: "영상 표본 수", kind: 1, value: latest("youtube", "yt_posts"), unit: "건" },
    { id: "instagram", label: "표본 지수", kind: 1, value: instagram, unit: "점" },
    { id: "instagram", label: "게시물 표본 집계", kind: 1, value: latest("instagram", "ig_posts_merged"), unit: "건" },
    ...weekly.map(({ id, value }) => ({ id, label: "상위 게시물 표본", kind: 2, value, unit: "건" }))
  ] as const;

  const tabs = <ProjectTabs screen={screen} href={href} gap={chosenGap?.date} />;

  if (screen === "empty") return <>
    <Title title={title} description={<>{project.name} · 구글+유튜브 · {chosenGap ? formatDate(chosenGap.date) : <Missing />}</>} />
    {tabs}
    <div className="notice warn compact-notice"><strong>{gapLabel}</strong><SampleBadge source={source} /></div>
    <div className="actions pulse-space"><Link className="btn alt" href={href("reactions")}>반응으로 돌아가기</Link>{role === "admin" && <Link className="btn" href="/online-pulse/admin">수집 기록 보기</Link>}</div>
    <section className="card stack accrual pulse-accrual"><h2>최근 수집 흐름</h2>
      {chosenGap ? <ol>{[-1, 0, 1].map((offset) => {
        const date = addDays(chosenGap.date, offset);
        const value = likes.find((day) => day.date === date)?.value;
        return <li key={date} className={offset === 0 ? "next-accrual" : undefined}><strong>{shortDate.format(new Date(date))}</strong><span>{value != null && "좋아요 "}<Value value={value} unit="개" /></span></li>;
      })}</ol> : <div><Missing /></div>}
    </section>
  </>;

  return <>
    <Title title={title} description={project.name} action={<Link className="btn alt" href={href("")}>태그·기간·값 종류 바꾸기</Link>} />
    <div className="pulse-wrap tag-context">
      <Badge tone="tint">지금 보는 태그 · {tag ? "#" + tag : "전체"}</Badge>
      {end ? <Badge>{formatDate(dates[0])} ~ {formatDate(end)}</Badge> : <Missing />}
      <Badge>{kind ?? "모든 값 종류"}</Badge><SampleBadge source={source} />
    </div>
    {tabs}
    {firstCollection ? <div className="notice warn"><div><strong>첫 정기 수집 대기</strong><p>#{tag}의 첫 정기 수집이 끝나면 값이 표시됩니다.</p></div></div> : !showScreen ? <div className="notice"><div><strong>선택한 값 종류의 지표가 이 화면에 없습니다.</strong><p><Link className="text-link" href={href("summary")}>태그 요약 보기</Link></p></div></div> :
      <div className="stack" id="tag-values">
        {screen === "summary" && <>
          {(show(0) || show(1)) && <div className="grid columns">
            {show(0) && <>
              <MetricCard title="관심" description="네이버 검색 관심" value={ratio} unit="배" kind={0}><p>오픈 전 12주 평균 대비 · 수집 자료의 최신 배수</p><Link className="text-link" href={href("interest")}>관심 보기</Link></MetricCard>
              <MetricCard title="후기" description="네이버 블로그 검색 결과" value={reviewTotal} unit="건" kind={0}><p>일별 결과 합계 · 중복 가능</p><Link className="text-link" href={href("reviews")}>후기 보기</Link></MetricCard>
            </>}
            {show(1) && <MetricCard title="반응" description="구글+유튜브 좋아요" value={likesTotal} unit="개" kind={1}><p>수집된 날의 합계</p><Link className="text-link" href={href("reactions")}>반응 보기</Link></MetricCard>}
          </div>}
          <section className="card stack"><h2>채널별로 보기</h2><div className="channel-list">{channelRows.filter((row) => show(row.kind)).map((row) => (
            <div className="between rule channel-row" key={row.id + row.label}><div className="row"><Channel id={row.id} /><span className="muted">{row.label}</span></div><div className="row"><Kind index={row.kind} /><strong className="num"><Value value={row.value} unit={row.unit} /></strong></div></div>
          ))}</div></section>
          {show(1) && (gap || !likes.length) && <GapNotice compact />}
        </>}
        {screen === "interest" && <>
          <div className="grid split"><ChartCard title="네이버 일별 검색 관심" days={interest} />
            <MetricCard title="현재 검색 관심" value={ratio} unit="배" kind={0}><p><Channel id="naver" /> · 선택 기간 일평균 <Value value={average} unit="점" /></p><p>오픈 전 12주 평균 대비</p></MetricCard>
          </div>
          <section className="card stack"><h2>대표 숫자의 계산 기준</h2><dl className="facts">
            <div><dt>오픈 전 기준 기간</dt><dd><Missing /></dd></div><div><dt>오픈 전 12주 평균</dt><dd><Missing /></dd></div>
            <div><dt>선택 기간 일평균</dt><dd><Value value={average} unit="점" /></dd></div><div><dt>계산</dt><dd><Missing /></dd></div>
          </dl></section>
        </>}
        {screen === "reviews" && <>
          <div className="grid split"><ChartCard title="네이버 블로그 일별 검색 결과" days={reviews} /><MetricCard title="네이버 블로그 검색 결과" value={reviewTotal} unit="건" kind={0}><p>일별 결과 합계 · 중복 가능</p></MetricCard></div>
          <section className="card stack"><div className="between"><h2>일별 결과 건수</h2><Kind index={0} /></div>
            {reviews.length ? <div className="pulse-days">{reviews.map(({ date, value }) => <div key={date}><span className="muted">{shortDate.format(new Date(date))}</span><strong><Value value={value} unit="건" /></strong></div>)}</div> : <div><Missing /></div>}
            <p className="muted">검색 결과를 조회한 날의 건수입니다. 같은 글이 여러 날에 잡힐 수 있습니다.</p>
          </section>
        </>}
        {screen === "reactions" && <>
          {show(1) && <div className="grid split"><div className="stack"><ChartCard title="구글+유튜브 일별 좋아요" days={likes} reaction />{(gap || !likes.length) && <GapNotice />}</div>
            <div className="stack"><MetricCard title="구글+유튜브 좋아요" value={likesTotal} unit="개" kind={1}><p>수집된 날의 합계</p></MetricCard>
              <section className="card stack"><div className="between"><Channel id="instagram" /><Kind index={1} /></div><h2>표본 지수 <Value value={instagram} unit="점" /></h2><p>표본의 집계 지수입니다.</p></section>
            </div>
          </div>}
          {show(2) && <section className="card stack"><h2>주간 상위 게시물 표본</h2><p className="muted">주 1회 사람이 확인합니다.</p>{weekly.map(({ id, value }) => (
            <div className="between rule" key={id}><Channel id={id} /><div className="row"><Kind index={2} /><strong className="num"><Value value={value} unit="건" /></strong></div></div>
          ))}</section>}
        </>}
      </div>}
  </>;
}

export function TagMetricsPage({ params, searchParams, screen }: { params: Promise<{ id: string }>; searchParams: Promise<Query>; screen: Screen }) {
  const { id } = use(params);
  const query = use(searchParams);
  return <ProjectData key={id} id={id}>{(detail) => <Metrics detail={detail} screen={screen} query={query} />}</ProjectData>;
}
