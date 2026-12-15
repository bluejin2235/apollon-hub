"use client";

import Link from "next/link";
import { Fragment, use } from "react";
import { Badge, Channel, formatDate, Mark, Missing, SampleBadge, Title, ProjectTabs, PROJECT_METRIC_TABS, VALUE_KINDS } from "./base";
import { ChartValues } from "./chart-values";
import { ProjectData, useTagRequests, type Detail } from "./project-data";
import { usePulse } from "@/lib/online-pulse/client";
import { addDays, average, dailyTotals, collectionFailureDays, latestPeriodPoint, methodVersion, periodOptions, projectMetricPoints, selectedInterest, selectedInterestExplanation, todayInSeoul, validDay, weekEnding } from "@/lib/online-pulse/period";
import { decodePathSegment, projectPath, tagName } from "@/lib/online-pulse/tags";

type Screen = (typeof PROJECT_METRIC_TABS)[number][0] | "empty";
type Query = Record<string, string | string[] | undefined>;
type Day = { date: string; value: number | undefined };
const shortDate = new Intl.DateTimeFormat("ko-KR", { month: "long", day: "numeric", timeZone: "Asia/Seoul" });
const number = (value: number) => value.toLocaleString("ko-KR", { maximumFractionDigits: 2 });

function Kind({ index }: { index: number }) {
  return <Badge tone={index === 0 ? "tint" : index === 2 ? "weekly" : undefined}>{VALUE_KINDS[index]}</Badge>;
}

function Value({ value, unit }: { value?: number | null; unit: string }) {
  return value == null ? <Missing /> : <>{number(value)}{unit}</>;
}

function Chart({ days, title, baseline }: { days: Day[]; title: string; baseline?: number }) {
  if (!days.length) return <div><Missing /></div>;
  const values = days.flatMap(({ value }) => value === undefined ? [] : [value]);
  if (baseline !== undefined) values.push(baseline);
  const max = values.length ? Math.max(1, Math.ceil(Math.max(...values) / 2) * 2) : null;
  const x = (index: number) => 60 + index * (728 / Math.max(days.length - 1, 1));
  const y = (value: number) => 164 - value / (max ?? 1) * 144;
  return <div className="pulse-chart-scroll" tabIndex={0} role="region" aria-label={title}><svg className="pulse-chart" viewBox="0 0 820 220" role="img" aria-label={title}>
    {[20, 92, 164].map((line, index) => <Fragment key={line}>
      <path d={`M60 ${line}H788`} stroke="var(--line)" />
      {max != null && <text className="pulse-axis-value" x="48" y={line + 4} textAnchor="end">{number(max * (1 - index / 2))}</text>}
    </Fragment>)}
    {baseline !== undefined && <path d={`M60 ${y(baseline)}H788`} stroke="var(--muted)" strokeDasharray="4 6" />}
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
        {value === undefined && <text x={x(index)} y="207" textAnchor="middle">빈 값</text>}
      </Fragment>;
    })}
  </svg></div>;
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

function ChartCard({ title, days, reaction = false, baseline, unit }: { title: string; days: Day[]; reaction?: boolean; baseline?: number; unit: string }) {
  return <section className="card stack">
    <div className="between"><h2>{title}</h2></div><Chart title={title} days={days} baseline={baseline} />
    {!!days.length && <ChartValues labels={days.map(({ date }) => formatDate(date))} series={[{ name: title, unit, values: days.map(({ value }) => value) }]} />}
    {reaction && <div className="pulse-wrap small"><span className="row"><i className="pulse-key" />집계 값</span><span className="row"><i className="missing-key" />수집 안 됨 · 빈 값</span></div>}
  </section>;
}

function Metrics({ detail, screen, query }: { detail: Detail; screen: Screen; query: Query }) {
  const { project, source } = detail;
  const requests = useTagRequests(project.id, detail.canEdit && source === "live", true);
  const { role } = usePulse();
  const root = projectPath(project.id);
  const tag = typeof query["태그"] === "string" ? tagName(query["태그"]) : "";
  const kind = VALUE_KINDS.find((item) => item === query["값"]);
  const show = (index: number) => !kind || kind === VALUE_KINDS[index];
  const today = todayInSeoul();
  const terms = [...new Set((project.keywords ?? []).map(tagName).filter(Boolean))];
  const projectTerm = terms.length === 1 ? terms[0] : "";
  const series = (project.series ?? []).filter((entry) => {
    const term = tagName(entry.term ?? "");
    return tag ? term === tag : !term || term === project.id || term === projectTerm;
  });
  const defaultEnd = periodOptions(project, tag)[0];
  const end = validDay(query["끝"]) && query["끝"] < today ? query["끝"] : defaultEnd;
  const dates = end ? weekEnding(end) : [];
  const context = new URLSearchParams();
  if (tag) context.set("태그", tag);
  if (kind) context.set("값", kind);
  if (end) context.set("끝", end);
  if (query["켜기"] === "1") context.set("켜기", "1");
  const returnToReactions = screen === "reactions" || (screen === "empty" && query["돌아가기"] === "반응");
  const href = (page: string, day?: string, channel?: string) => {
    const params = new URLSearchParams(context);
    if (day) params.set("누락", day);
    if (channel) params.set("채널", channel);
    if (page === "empty" && returnToReactions) params.set("돌아가기", "반응");
    return root + (page ? "/" + page : "") + (params.size ? "?" + params : "");
  };

  const points = (channel: string, metric: string) => projectMetricPoints(project, channel, metric, tag);
  const daily = (channel: string, metric: string): Day[] => {
    const values = points(channel, metric);
    return dates.map((date) => ({ date, value: values.get(date) }));
  };
  const latestEntry = (channel: string, metric: string) => latestPeriodPoint(points(channel, metric), dates);
  const latest = (channel: string, metric: string) => latestEntry(channel, metric).value;

  const interest = daily("naver", "daily_search_interest");
  const reviews = daily("naver", "daily_blog_results");
  const likes = daily("youtube", "daily_likes");
  const provisional = screen === "reactions" && show(1) && (!end || end === addDays(today, -1))
    ? projectMetricPoints(project, "youtube", "daily_likes", tag, true).get(today) : undefined;
  const interestAverage = average(interest.map(({ value }) => value));
  const calculation = selectedInterest(project, tag, end);
  const dailyInterest = points("naver", "daily_search_interest");
  const first = calculation.start;
  const before = first ? Array.from({ length: 84 }, (_, index) => dailyInterest.get(addDays(first, index))) : [];
  const chartBaseline = before.length && before.every((value) => value !== undefined) ? average(before) : undefined;
  const weeklyInterest = [...points("naver", "weekly_search_interest")]
    .filter(([date]) => !!end && addDays(date, 6) <= end)
    .sort(([left], [right]) => left.localeCompare(right))
    .slice(-12)
    .map(([date, value]) => ({ date, value }));
  const weeklyInterestLatest = weeklyInterest.at(-1)?.value ?? latest("naver", "weekly_index_last");
  const ratio = calculation.value;
  const totals = dailyTotals(project, tag, dates);
  const reviewTotal = totals.reviews.value;
  const likesTotal = totals.likes.value;
  const reviewNote = `선택 7일의 일별 검색 결과 합계 · ${totals.reviews.count}일 집계 · 같은 글이 여러 날에 잡힐 수 있습니다.`;
  const likesNote = `수집된 날의 일별 좋아요 합계 · ${totals.likes.count}일 집계`;
  const likesSnapshot = latest("youtube", "yt_likes");
  const instagramPosts = latest("instagram", "ig_posts_merged");
  const instagramComments = latest("instagram", "ig_comments_merged");
  const instagram = latest("instagram", "daily_sample_index");
  const weekly = (["facebook", "tiktok"] as const).map((id) => ({ id, ...latestEntry(id, "weekly_top_posts") }));
  const tracked = [
    { id: "naver" as const, key: "naver", metric: "daily_search_interest", label: "검색 관심", days: interest, weekly: undefined, enabled: project.channels.includes("naver") },
    { id: "naver" as const, key: "blog", metric: "daily_blog_results", label: "블로그 후기", days: reviews, weekly: undefined, enabled: project.channels.includes("naver") },
    { id: "youtube" as const, key: "youtube", metric: "daily_likes", label: "일별 좋아요", days: likes, weekly: undefined, enabled: project.channels.includes("youtube") },
    { id: "instagram" as const, key: "instagram", metric: "ig_posts_merged", weekly: undefined, label: "게시물 표본", days: daily("instagram", "ig_posts_merged"), enabled: project.channels.includes("instagram") },
    ...weekly.map(({ id, value }) => ({ id, key: id, metric: "weekly_top_posts", label: "주간 표본", days: [], weekly: value, enabled: true })),
  ];
  const gaps = tracked.filter(({ enabled, weekly }) => enabled && weekly === undefined)
    .flatMap((row) => row.days.filter(({ value }) => value === undefined).map(({ date }) => ({ date, row })));
  const missingWeekly = weekly.filter(({ value }) => value === undefined).map(({ id }) => id === "facebook" ? "페이스북" : "틱톡");
  const gap = gaps.find(({ row }) => screen !== "reactions" || ["youtube", "instagram"].includes(row.key));
  const requestedDay = validDay(query["누락"]) ? query["누락"] : undefined;
  const requestedChannel = tracked.find(({ key }) => key === query["채널"]) ?? (query["채널"] === "news" ? { id: "news", key: "news", metric: "news_total", label: "뉴스" } : undefined);
  const chosenGap = requestedDay && requestedChannel ? { date: requestedDay, row: requestedChannel } : gap;
  const hasValues = tracked.some(({ days, weekly }) => weekly !== undefined || days.some(({ value }) => value !== undefined));
  const nearby = chosenGap ? points(chosenGap.row.id, chosenGap.row.metric) : undefined;
  const weeklyGap = chosenGap?.row.metric === "weekly_top_posts";
  const weeklyPoint = weeklyGap && nearby ? latestPeriodPoint(nearby, dates) : undefined;
  const failure = chosenGap && collectionFailureDays(project, chosenGap.row.key, chosenGap.row.metric, tag || undefined).get(chosenGap.date);
  const hasRequestedValue = weeklyGap ? weeklyPoint?.value !== undefined : !!chosenGap && !!nearby?.has(chosenGap.date);
  const shownChannels = screen === "reactions" ? ["youtube", "instagram", "facebook", "tiktok"] :
    screen === "interest" ? ["naver"] : screen === "reviews" ? ["blog"] : tracked.map(({ key }) => key);
  const inferred = tracked.some(({ key, metric }) => {
    if (!shownChannels.includes(key)) return false;
    const failures = collectionFailureDays(project, key, metric, tag || undefined);
    return dates.some((date) => failures.get(date)?.inferred);
  });
  const channelName = chosenGap ? ({ naver: "네이버", blog: "네이버", news: "네이버", youtube: "유튜브",
    instagram: "인스타그램", facebook: "페이스북", tiktok: "틱톡" }[chosenGap.row.key]) : undefined;
  const gapLabel = chosenGap ? [channelName, chosenGap.row.label, shortDate.format(new Date(chosenGap.date))].filter(Boolean).join(" · ") +
    (weeklyGap ? hasRequestedValue ? " · 선택 기간 자료 있음" : " · 선택 기간 값이 비어 있음" :
      hasRequestedValue ? " 자료 있음" : " 값이 비어 있음") : missingWeekly.length ? missingWeekly.join("·") + " 주간 표본이 없습니다." : "수집 자료 없음";
  const title = screen === "empty" ? "수집 자료 확인" : screen === "summary" ? "태그 요약" : PROJECT_METRIC_TABS.find(([id]) => id === screen)?.[1] ?? "";
  const request = requests?.tags.find((item) => item.tag === tag);
  const enabling = request?.phase === "enabling" || (!requests && query["켜기"] === "1" && !!tag);
  const firstCollection = enabling || (project.enabledTags?.includes(tag) || request?.phase === "enabled") && !series.some(({ points }) => points.length);
  const showScreen = screen === "summary" || (screen === "reactions" ? show(1) || show(2) : show(0));

  function GapNotice({ compact = false }: { compact?: boolean }) {
    return <div className={`notice warn ${compact ? "compact-notice" : ""}`}>
      {!compact && <Mark name="warning" tone="warn" />}<div><strong>{chosenGap || hasValues ? gapLabel : "수집 자료 없음"}</strong>
        <p><Link className="text-link" href={href("empty", chosenGap?.date, chosenGap?.row.key)}>빈 값 안내 보기</Link></p>
      </div>
    </div>;
  }

  const channelRows = [
    { id: "naver" as const, label: "검색 관심 일평균", kind: 0, value: interestAverage, unit: "점" },
    { id: "naver" as const, label: "주간 검색 관심 지수", kind: 0, value: weeklyInterestLatest, unit: "점" },
    { id: "naver" as const, label: "블로그 후기 검색 결과", kind: 0, value: reviewTotal, unit: "건" },
    { id: "youtube" as const, label: "일별 좋아요 합계", kind: 1, value: likesTotal, unit: "개" },
    { id: "youtube" as const, label: "영상 표본 수", kind: 1, value: latest("youtube", "yt_posts"), unit: "건" },
    { id: "instagram" as const, label: "표본 지수", kind: 1, value: instagram, unit: "점" },
    { id: "instagram" as const, label: "게시물 표본 집계", kind: 1, value: instagramPosts, unit: "건" },
    ...weekly.map(({ id, value }) => ({ id, label: "상위 게시물 표본", kind: 2, value, unit: "건" }))
  ] as const;

  const tabs = <ProjectTabs screen={screen} href={(page, day) => href(page, day, day ? chosenGap?.row.key : undefined)} gap={chosenGap?.date} />;

  if (screen === "empty") return <>
    <Title title={title} description={project.name} />
    {tabs}
    {inferred && !failure?.inferred && <p className="muted">자료일 추정 · 자료일이 없는 실패 기록은 실행일 전날로 표시합니다.</p>}
    <div className={hasValues && !gap ? "notice" : "notice warn"}><strong>{!hasValues ? "선택 기간에 확인할 수집 자료가 없습니다." : gap ? "선택 기간에 비어 있는 값이 있습니다." : "채널별 자료 상태를 아래에서 확인합니다."}</strong></div>
    <div className="actions pulse-space"><Link className="btn alt" href={href(returnToReactions ? "reactions" : "summary")}>{returnToReactions ? "반응" : "요약"}으로 돌아가기</Link>{role === "admin" && <Link className="btn" href={"/online-pulse/admin/status" + (chosenGap ? "?" + new URLSearchParams({ 채널: chosenGap.row.key }) : "")}>수집 기록 보기</Link>}</div>
    {chosenGap && <section className="card stack pulse-space"><h2>{gapLabel}</h2>
      {failure && <p>수집 안 됨 · {failure.status || "상세 사유 없음"}{failure.inferred ? " · 자료일 추정" : ""}</p>}
      {!failure && !weeklyGap && <p>{hasRequestedValue ? "이 날짜의 자료가 있습니다." : "수집 실패 사유가 기록되지 않았습니다."}</p>}
      {weeklyGap ? (!failure || hasRequestedValue) && <p>선택 기간 최신 주간 표본 · {weeklyPoint?.date && formatDate(weeklyPoint.date) + " · "}<Value value={weeklyPoint?.value} unit="건" /></p> : <div className="pulse-days">{[-2, -1, 0, 1, 2].map((offset) => {
        const day = addDays(chosenGap.date, offset);
        return <div key={day}><span>{formatDate(day)}</span><strong><Value value={nearby?.get(day)} unit={chosenGap.row.key === "naver" ? "점" : chosenGap.row.key === "youtube" ? "개" : "건"} /></strong></div>;
      })}</div>}
    </section>}
    <section className="card stack pulse-space"><h2>채널별 빈 값 안내</h2>
      {tracked.map(({ id, key, metric, label, days, weekly, enabled }) => {
        const missing = days.filter(({ value }) => value === undefined);
        const manual = id === "facebook" || id === "tiktok";
        const failures = manual ? collectionFailureDays(project, key, metric, tag || undefined) : undefined;
        const weeklyFailures = dates.filter((date) => failures?.has(date));
        const reason = !enabled ? "프로젝트에서 채널을 켜지 않았습니다." :
          weekly !== undefined ? "주간 자료가 있습니다." :
          manual ? weeklyFailures.length ? "" : "사람이 확인한 주간 표본이 아직 없습니다." :
          !days.some(({ value }) => value !== undefined) ? "선택 기간에 해당 지표가 들어오지 않았습니다." :
          missing.length ? "아래 날짜의 값이 비어 있습니다." :
          "선택한 일별 값이 모두 있습니다.";
        return <div className="between rule" key={id + label}><div><Channel id={id} /> · {label}</div><div>{reason && <p>{(manual ? weekly === undefined : !days.length || missing.length > 0) && <Missing />} {reason}</p>}
          {weeklyFailures.length > 0 && <div className="pulse-wrap">{weeklyFailures.map((date) => <Link key={date} className="text-link" href={href("empty", date, key)}>{shortDate.format(new Date(date))} · 수집 안 됨</Link>)}</div>}
          {enabled && <div className="pulse-wrap">{missing.map(({ date }) => <Link key={date} className="text-link" href={href("empty", date, key)} aria-current={chosenGap?.date === date && chosenGap.row.key === key ? "true" : undefined}>{shortDate.format(new Date(date))}</Link>)}</div>}
        </div></div>;
      })}
      <p className="muted">네이버 카페, 공식 계정, 엑스 자료는 현재 수집 연결이 없어 비어 있습니다.</p>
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
    {inferred && <p className="muted">자료일 추정 · 자료일이 없는 실패 기록은 실행일 전날로 표시합니다.</p>}
    {firstCollection && provisional === undefined ? <div className="notice warn"><div><strong>{enabling ? "켜는 중 · 첫 정기 수집 대기" : "첫 정기 수집 대기"}</strong><p>#{tag}의 첫 정기 수집이 끝나면 값이 표시됩니다.</p></div></div> : !showScreen ? <div className="notice"><div><strong>선택한 값 종류의 지표가 이 화면에 없습니다.</strong><p><Link className="text-link" href={href("summary")}>태그 요약 보기</Link></p></div></div> :
      <div className="stack" id="tag-values">
        {screen === "summary" && <>
          {(show(0) || show(1)) && <div className="grid columns">
            {show(0) && <>
              <MetricCard title="관심" description="선택 7일 검색 관심 배수" value={ratio} unit="배" kind={0}><p>{selectedInterestExplanation(calculation)}</p><Link className="text-link" href={href("interest")}>관심 보기</Link></MetricCard>
              <MetricCard title="후기" description="네이버 블로그 검색 결과" value={reviewTotal} unit="건" kind={0}><p>{reviewNote}</p><Link className="text-link" href={href("reviews")}>후기 보기</Link></MetricCard>
            </>}
            {show(1) && <MetricCard title="반응" description="유튜브 좋아요" value={likesTotal} unit="개" kind={1}><p>{likesNote}</p>{likesSnapshot !== undefined && <p>최근 영상 표본 좋아요 <Value value={likesSnapshot} unit="개" /></p>}<Link className="text-link" href={href("reactions")}>반응 보기</Link></MetricCard>}
          </div>}
          <section className="card stack"><h2>채널별로 보기</h2><div className="channel-list">{channelRows.filter((row) => show(row.kind)).map((row) => (
            <div className="between rule channel-row" key={row.id + row.label}><div className="row"><Channel id={row.id} /><span className="muted">{row.label}</span></div><div className="row"><Kind index={row.kind} /><strong className="num"><Value value={row.value} unit={row.unit} /></strong></div></div>
          ))}</div></section>
          {(gap || !hasValues || weekly.some(({ value }) => value === undefined)) && <GapNotice compact />}
        </>}
        {screen === "interest" && <>
          <div className="grid split"><div className="stack"><ChartCard title="네이버 일별 검색 관심" days={interest} unit="점" baseline={chartBaseline} />{interestAverage === undefined && <p><Missing /> 선택 기간의 검색 관심 원계열이 없습니다.</p>}</div>
            <MetricCard title="선택 7일 검색 관심 배수" value={ratio} unit="배" kind={0}><p><Channel id="naver" /> · 선택 기간 일평균 <Value value={interestAverage} unit="점" /></p><p>{selectedInterestExplanation(calculation)}</p></MetricCard>
          </div>
          <section className="card stack"><h2>대표 숫자의 계산 기준</h2><dl className="facts">
            <div><dt>첫 공개 전 기준 기간</dt><dd>{calculation.start ? formatDate(calculation.start) + " ~ " + formatDate(calculation.end) : <Missing />}</dd></div><div><dt>첫 공개 전 12주 평균</dt><dd><Value value={calculation.pre} unit="점" /></dd></div>
            <div><dt>선택 기간 일평균</dt><dd><Value value={interestAverage} unit="점" /></dd></div><div><dt>배수 계산에 사용한 선택 기간 값</dt><dd><Value value={calculation.post} unit="점" /></dd></div><div><dt>계산</dt><dd>{ratio === undefined ? <><Missing /> {calculation.reason}</> : `${number(calculation.post!)} ÷ ${number(calculation.pre!)} ≈ ${number(ratio)}배`}</dd></div>
          </dl><p className="muted">{project.monthlyReport?.baselineWord || "기준어"}와 동일 척도의 네이버 검색 관심 지수 · 측정 방법 {methodVersion(project.monthlyReport?.version) ?? "판 번호 미전달"} · {chartBaseline === undefined ? "같은 척도의 공개 전 일별 자료가 없어 점선을 표시할 수 없습니다." : "점선은 공개 전 12주 일별 평균입니다."}</p></section>
        </>}
        {screen === "reviews" && <>
          <div className="grid split"><ChartCard title="네이버 블로그 일별 검색 결과" days={reviews} unit="건" /><MetricCard title="네이버 블로그 검색 결과" value={reviewTotal} unit="건" kind={0}><p>{reviewNote}</p></MetricCard></div>
          <section className="card stack"><div className="between"><h2>일별 결과 건수</h2><Kind index={0} /></div>
            {reviews.length ? <div className="pulse-days">{reviews.map(({ date, value }) => <div key={date}><span className="muted">{shortDate.format(new Date(date))}</span><strong><Value value={value} unit="건" /></strong></div>)}</div> : <div><Missing /></div>}
            <p className="muted">검색 결과를 조회한 날의 건수입니다. 같은 글이 여러 날에 잡힐 수 있습니다.</p>
          </section>
        </>}
        {screen === "reactions" && <>
          {show(1) && <div className="grid split"><div className="stack"><ChartCard title="유튜브 일별 좋아요" days={likes} unit="개" reaction />{provisional !== undefined && <div className="details between">
              <span>{formatDate(today)} 오전 <Badge tone="tint">임시</Badge></span>
              <strong><Value value={provisional} unit="개" /></strong><span className="muted">합계 제외</span>
            </div>}{(gap || !hasValues || missingWeekly.length > 0) && <GapNotice />}</div>
            <div className="stack"><MetricCard title="유튜브 좋아요" value={likesTotal} unit="개" kind={1}><p>{likesNote}</p>{likesSnapshot !== undefined && <p>최근 영상 표본 좋아요 <Value value={likesSnapshot} unit="개" /></p>}</MetricCard>
              <section className="card stack"><div className="between"><Channel id="instagram" /><Kind index={1} /></div><h2>표본 지수 <Value value={instagram} unit="점" /></h2><p>게시물 표본 <Value value={instagramPosts} unit="건" /></p><p>댓글 합계 <Value value={instagramComments} unit="개" /> <span className="muted small">(개수만, 글 내용은 저장하지 않음)</span></p><p className="muted">인스타그램 표본 지수는 대표 배수 계산에서 제외합니다.</p></section>
            </div>
          </div>}
          {show(2) && <section className="card stack"><h2>주간 상위 게시물 표본</h2><p className="muted">주 1회 사람이 확인합니다.</p>{weekly.map(({ id, date, value }) => (
            <div className="between rule" key={id}><div><Channel id={id} /><p className="muted">확인일 · {date ? formatDate(date) : <Missing />}</p></div><div className="row"><Kind index={2} /><strong className="num"><Value value={value} unit="건" /></strong></div></div>
          ))}</section>}
        </>}
      </div>}
  </>;
}

export function TagMetricsPage({ params, searchParams, screen }: { params: Promise<{ id: string }>; searchParams: Promise<Query>; screen: Screen }) {
  const id = decodePathSegment(use(params).id);
  const query = use(searchParams);
  return <ProjectData key={id} id={id} refreshTag={query["켜기"] === "1" && typeof query["태그"] === "string" ? tagName(query["태그"]) : undefined}>{(detail) => <Metrics detail={detail} screen={screen} query={query} />}</ProjectData>;
}
