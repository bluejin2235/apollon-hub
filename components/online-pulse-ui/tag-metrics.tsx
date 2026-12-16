"use client";

import Link from "next/link";
import { Fragment, use } from "react";
import { Badge, Channel, CHANNELS, formatDate, Icon, SampleBadge, Title, ProjectTabs, PROJECT_METRIC_TABS, VALUE_KINDS } from "./base";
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

// 빈 곳은 배지를 반복하지 않고 「—」로 둔다 (맨 위 안내 한 줄에서 한꺼번에 알린다).
function Dash() {
  return <span className="muted" aria-label="값 없음">—</span>;
}

function Value({ value, unit }: { value?: number | null; unit: string }) {
  return value == null ? <Dash /> : <>{number(value)}{unit}</>;
}

// 값이 하나라도 있는 기간에만 그린다. mode "bars" = 막대, "line" = 선. 빈 날은 작은 회색 점.
function Chart({ days, title, baseline, mode }: { days: Day[]; title: string; baseline?: number; mode: "bars" | "line" }) {
  const values = days.flatMap(({ value }) => value === undefined ? [] : [value]);
  if (baseline !== undefined) values.push(baseline);
  const max = Math.max(1, Math.ceil(Math.max(...values, 0) / 2) * 2);
  const left = 44, right = 472, top = 16, bottom = 156;
  const step = (right - left) / Math.max(days.length, 1);
  const x = (index: number) => left + step * (index + 0.5);
  const y = (value: number) => bottom - value / max * (bottom - top);
  const font = { fontSize: 13 };
  return <div role="region" aria-label={title}><svg className="pulse-chart" style={{ maxWidth: 560 }} viewBox="0 0 480 190" role="img" aria-label={title}>
    {[top, (top + bottom) / 2, bottom].map((line, index) => <Fragment key={line}>
      <path d={`M${left} ${line}H${right}`} stroke="var(--line)" />
      <text style={font} x={left - 6} y={line + 4} textAnchor="end">{number(max * (1 - index / 2))}</text>
    </Fragment>)}
    {baseline !== undefined && <path d={`M${left} ${y(baseline)}H${right}`} stroke="var(--muted)" strokeDasharray="4 6" />}
    {days.map(({ date, value }, index) => {
      const previous = days[index - 1]?.value;
      const barWidth = Math.min(34, step * 0.55);
      return <Fragment key={date}>
        {value === undefined ? <circle cx={x(index)} cy={bottom - 4} r="3.5" fill="var(--muted)" opacity=".45"><title>빈 값</title></circle>
          : mode === "bars" ? <rect x={x(index) - barWidth / 2} y={y(value)} width={barWidth} height={Math.max(1, bottom - y(value))} rx="3" fill="var(--accent)"><title>{number(value)}</title></rect>
          : <g className="pulse-series">
            {previous != null && <line x1={x(index - 1)} y1={y(previous)} x2={x(index)} y2={y(value)} />}
            <circle cx={x(index)} cy={y(value)} r="4"><title>{number(value)}</title></circle>
          </g>}
        <text style={font} x={x(index)} y="180" textAnchor="middle">{shortDate.format(new Date(date))}</text>
      </Fragment>;
    })}
  </svg></div>;
}

function MetricCard({ title, label, value, unit, children }: {
  title?: string; label?: string; value?: number | null; unit: string; children?: React.ReactNode;
}) {
  return <section className="card stack metric">
    {title ? <h2>{title}</h2> : <span className="muted small">{label}</span>}
    <div>{value == null ? <strong className="big muted">—</strong> : <><strong className="big accent">{number(value)}</strong><span className="muted">{unit}</span></>}</div>
    {children}
  </section>;
}

function EmptyBox({ title, children }: { title: string; children?: React.ReactNode }) {
  return <div className="details" style={{ borderStyle: "dashed", textAlign: "center" }}><strong>{title}</strong>{children ? <p className="muted small">{children}</p> : null}</div>;
}

function ChartCard({ title, days, baseline, unit, mode }: { title: string; days: Day[]; baseline?: number; unit: string; mode: "bars" | "line" }) {
  const has = days.some(({ value }) => value !== undefined);
  const range = days.length ? formatDate(days[0].date) + " ~ " + formatDate(days.at(-1)!.date) : "";
  return <section className="card stack">
    <h2>{title}</h2>
    {has ? <>
      <Chart title={title} days={days} baseline={baseline} mode={mode} />
      <p className="muted small">회색 점 = 이 날은 값이 비어 있습니다 (0이 아님){baseline !== undefined ? " · 점선 = 공개 전 12주 일별 평균" : ""}</p>
      <ChartValues labels={days.map(({ date }) => formatDate(date))} series={[{ name: title, unit, values: days.map(({ value }) => value) }]} />
    </> : <EmptyBox title={days.length ? "선택한 7일에 들어온 자료가 없습니다" : "선택한 기간이 없습니다"}>{range ? range + " · 자료가 들어오면 그래프가 여기 나옵니다." : "기간을 고르면 그래프가 여기 나옵니다."}</EmptyBox>}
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

  // 「수집 안 됨」은 화면 맨 위 한 줄로 모은다. 이 화면에서 보는 지표가 모두 비어 있는 채널만 이름을 적는다.
  const screenRows = (screen === "interest" ? channelRows.slice(0, 2) : screen === "reviews" ? channelRows.slice(2, 3) :
    screen === "reactions" ? channelRows.slice(3) : channelRows).filter((row) => show(row.kind));
  const missingChannels = CHANNELS.filter(({ id }) => {
    const rows = screenRows.filter((row) => row.id === id);
    return rows.length > 0 && rows.every((row) => row.value == null);
  }).map(({ label }) => label);
  const showMissingLine = screen !== "empty" && !firstCollection && showScreen && (missingChannels.length > 0 || !!gap || !hasValues);
  const missingLine = showMissingLine ? <div className="upcoming between">
    <span className="row"><Icon name="warning" /><strong>수집 안 됨</strong>
      <span>{missingChannels.length ? missingChannels.join(" · ") : chosenGap || hasValues ? gapLabel : "수집 자료 없음"}</span></span>
    <span className="row" style={{ marginLeft: "auto" }}>
      <Link className="text-link" style={{ marginLeft: 0 }} href={href("empty", chosenGap?.date, chosenGap?.row.key)}>빈 값 안내 보기</Link>
      {role === "admin" && <Link className="text-link" style={{ marginLeft: 0 }} href={"/online-pulse/admin/status" + (chosenGap ? "?" + new URLSearchParams({ 채널: chosenGap.row.key }) : "")}>수집 상태 보기</Link>}
    </span>
  </div> : null;
  const period = end ? formatDate(dates[0]) + " ~ " + formatDate(end) : "기간 없음";
  const subtitle = <>{project.name} · 지금 보는 태그: {tag ? "#" + tag : "전체"} · {period}{kind ? " · " + kind : ""} <SampleBadge source={source} /></>;

  if (screen === "empty") return <>
    <Title title={title} description={<>{project.name} · 선택 기간에 비어 있는 값 <SampleBadge source={source} /></>}
      action={<div className="actions"><Link className="btn alt" href={href(returnToReactions ? "reactions" : "summary")}>{returnToReactions ? "반응" : "요약"}으로</Link>{role === "admin" && <Link className="btn" href={"/online-pulse/admin/status" + (chosenGap ? "?" + new URLSearchParams({ 채널: chosenGap.row.key }) : "")}>수집 기록 보기</Link>}</div>} />
    {tabs}
    <div className={hasValues && !gap ? "notice compact-notice" : "notice warn compact-notice"}><span><strong>{!hasValues ? "선택 기간에 확인할 수집 자료가 없습니다." : gap ? "선택 기간 7일 중 값이 비어 있는 날이 있습니다." : "채널별 자료 상태를 아래에서 확인합니다."}</strong>{" "}비어 있는 날은 0이 아니라 「빈 값」입니다.</span></div>
    {inferred && !failure?.inferred && <p className="muted">자료일 추정 · 자료일이 없는 실패 기록은 실행일 전날로 표시합니다.</p>}
    {chosenGap && <section className="card stack pulse-space"><h2>{gapLabel}</h2>
      {failure && <p>수집 안 됨 · {failure.status || "상세 사유 없음"}{failure.inferred ? " · 자료일 추정" : ""}</p>}
      {!failure && !weeklyGap && <p>{hasRequestedValue ? "이 날짜의 자료가 있습니다." : "수집 실패 사유가 기록되지 않았습니다."}</p>}
      {weeklyGap ? (!failure || hasRequestedValue) && <p>선택 기간 최신 주간 표본 · {weeklyPoint?.date && formatDate(weeklyPoint.date) + " · "}<Value value={weeklyPoint?.value} unit="건" /></p> : <div className="pulse-days">{[-2, -1, 0, 1, 2].map((offset) => {
        const day = addDays(chosenGap.date, offset);
        return <div key={day}><span>{formatDate(day)}</span><strong><Value value={nearby?.get(day)} unit={chosenGap.row.key === "naver" ? "점" : chosenGap.row.key === "youtube" ? "개" : "건"} /></strong></div>;
      })}</div>}
    </section>}
    <section className="card stack pulse-space"><h2>채널별 빈 값</h2>
      <table className="table"><thead><tr><th>채널</th><th>빈 날짜</th><th>이유</th></tr></thead><tbody>
      {tracked.map(({ id, key, metric, label, days, weekly, enabled }) => {
        const missing = days.filter(({ value }) => value === undefined);
        const manual = id === "facebook" || id === "tiktok";
        const failures = manual ? collectionFailureDays(project, key, metric, tag || undefined) : undefined;
        const weeklyFailures = dates.filter((date) => failures?.has(date));
        const reason = !enabled ? "프로젝트에서 채널을 켜지 않았습니다." :
          weekly !== undefined ? "주간 자료가 있습니다." :
          manual ? weeklyFailures.length ? "" : "사람이 확인한 주간 표본이 아직 없습니다." :
          !days.some(({ value }) => value !== undefined) ? "선택 기간에 해당 지표가 들어오지 않았습니다." :
          missing.length ? "일부 날짜의 값이 비어 있습니다." :
          "선택한 일별 값이 모두 있습니다.";
        const allMissing = !!days.length && missing.length === days.length;
        const count = !enabled || manual || !days.length ? <Dash /> : allMissing ? days.length + "일 전부" : missing.length ? missing.length + "일" : <Dash />;
        const dayLinks = (weeklyFailures.length > 0 || (enabled && missing.length > 0)) && <details>
          <summary className="text-link">날짜 보기</summary>
          {weeklyFailures.length > 0 && <div className="pulse-wrap">{weeklyFailures.map((date) => <Link key={date} className="text-link" href={href("empty", date, key)}>{shortDate.format(new Date(date))} · 수집 안 됨</Link>)}</div>}
          {enabled && <div className="pulse-wrap">{missing.map(({ date }) => <Link key={date} className="text-link" href={href("empty", date, key)} aria-current={chosenGap?.date === date && chosenGap.row.key === key ? "true" : undefined}>{shortDate.format(new Date(date))}</Link>)}</div>}
        </details>;
        return <tr key={id + label}><td><Channel id={id} /> <span className="muted">{label}</span></td><td>{count}</td><td>{reason}{dayLinks}</td></tr>;
      })}
      </tbody></table>
      <p className="muted small">네이버 카페, 공식 계정, 엑스 자료는 현재 수집 연결이 없어 비어 있습니다.</p>
    </section>
  </>;

  return <>
    <Title title={title} description={subtitle} action={<Link className="btn alt" aria-label="태그·기간·값 종류 바꾸기" href={href("")}>바꾸기</Link>} />
    {missingLine}
    {tabs}
    {inferred && <p className="muted">자료일 추정 · 자료일이 없는 실패 기록은 실행일 전날로 표시합니다.</p>}
    {firstCollection && provisional === undefined ? <div className="notice warn"><div><strong>{enabling ? "켜는 중 · 첫 정기 수집 대기" : "첫 정기 수집 대기"}</strong><p>#{tag}의 첫 정기 수집이 끝나면 값이 표시됩니다.</p></div></div> : !showScreen ? <div className="notice"><div><strong>선택한 값 종류의 지표가 이 화면에 없습니다.</strong><p><Link className="text-link" href={href("summary")}>태그 요약 보기</Link></p></div></div> :
      <div className="stack" id="tag-values">
        {screen === "summary" && <>
          {(show(0) || show(1)) && <div className="grid columns">
            {show(0) && <>
              <MetricCard label="관심 · 선택 7일" value={ratio} unit="배"><p>{selectedInterestExplanation(calculation)}</p><Link className="text-link" href={href("interest")}>관심 보기</Link></MetricCard>
              <MetricCard label="후기 · 블로그 검색 결과" value={reviewTotal} unit="건"><p>{reviewNote}</p><Link className="text-link" href={href("reviews")}>후기 보기</Link></MetricCard>
            </>}
            {show(1) && <MetricCard label="반응 · 유튜브 좋아요" value={likesTotal} unit="개"><p>{likesTotal == null ? "수집된 날이 없어 합계를 내지 못했습니다." : likesNote}</p>{likesSnapshot !== undefined && <p>최근 영상 표본 좋아요 <Value value={likesSnapshot} unit="개" /></p>}<Link className="text-link" href={href("reactions")}>반응 보기</Link></MetricCard>}
          </div>}
          <section className="card stack"><h2>채널별 보기</h2>
            <table className="table"><thead><tr><th>채널</th><th>항목</th><th>값 종류</th><th>값</th></tr></thead><tbody>
              {channelRows.filter((row) => show(row.kind)).map((row) => (
                <tr key={row.id + row.label}><td><Channel id={row.id} /></td><td>{row.label}</td><td><Kind index={row.kind} /></td><td><strong className="num"><Value value={row.value} unit={row.unit} /></strong></td></tr>
              ))}
            </tbody></table>
          </section>
          <section className="card stack"><h2>나라 · 언어 · 위치</h2>
            <p className="muted">알 수 없음 — 지금 수집기는 나라 · 언어 · 위치 값을 주지 않습니다. 자료가 들어오면 여기에 표시합니다.</p>
          </section>
        </>}
        {screen === "interest" && <>
          <div className="grid split"><ChartCard title="네이버 일별 검색 관심" days={interest} unit="점" baseline={chartBaseline} mode="line" />
            <MetricCard title="선택 7일 검색 관심 배수" value={ratio} unit="배"><p><Channel id="naver" /> · 선택 기간 일평균 <Value value={interestAverage} unit="점" /></p><p className="muted small">{selectedInterestExplanation(calculation)}</p></MetricCard>
          </div>
          <details className="card"><summary className="between" style={{ cursor: "pointer", listStyle: "none" }}><h2>대표 숫자의 계산 기준</h2><span className="muted small">펼치기</span></summary><div className="stack" style={{ marginTop: 16 }}><dl className="facts">
            <div><dt>첫 공개 전 기준 기간</dt><dd>{calculation.start ? formatDate(calculation.start) + " ~ " + formatDate(calculation.end) : <Dash />}</dd></div><div><dt>첫 공개 전 12주 평균</dt><dd><Value value={calculation.pre} unit="점" /></dd></div>
            <div><dt>선택 기간 일평균</dt><dd><Value value={interestAverage} unit="점" /></dd></div><div><dt>배수 계산에 사용한 선택 기간 값</dt><dd><Value value={calculation.post} unit="점" /></dd></div><div><dt>계산</dt><dd>{ratio === undefined ? <><Dash /> {calculation.reason}</> : `${number(calculation.post!)} ÷ ${number(calculation.pre!)} ≈ ${number(ratio)}배`}</dd></div>
          </dl><p className="muted">{project.monthlyReport?.baselineWord || "기준어"}와 동일 척도의 네이버 검색 관심 지수 · 측정 방법 {methodVersion(project.monthlyReport?.version) ?? "판 번호 미전달"} · {chartBaseline === undefined ? "같은 척도의 공개 전 일별 자료가 없어 점선을 표시할 수 없습니다." : "점선은 공개 전 12주 일별 평균입니다."}</p></div></details>
        </>}
        {screen === "reviews" && <>
          <div className="grid split"><ChartCard title="네이버 블로그 일별 검색 결과" days={reviews} unit="건" mode="bars" /><MetricCard label="7일 합계" value={reviewTotal} unit="건"><p className="muted small">{reviewNote}</p></MetricCard></div>
          {reviews.some(({ value }) => value !== undefined) && <section className="card stack"><div className="between"><h2>일별 결과 건수</h2><Kind index={0} /></div>
            <div className="pulse-days">{reviews.map(({ date, value }) => <div key={date}><span className="muted">{shortDate.format(new Date(date))}</span><strong><Value value={value} unit="건" /></strong></div>)}</div>
            <p className="muted small">검색 결과를 조회한 날의 건수입니다. 같은 글이 여러 날에 잡힐 수 있습니다.</p>
          </section>}
        </>}
        {screen === "reactions" && <>
          {show(1) && <>
            <div className="grid columns">
              <MetricCard label="유튜브 좋아요 · 7일 합계" value={likesTotal} unit="개"><p className="muted small">{likesTotal == null ? "수집된 날이 없어 합계를 내지 못했습니다." : likesNote}</p>{likesSnapshot !== undefined && <p className="muted small">최근 영상 표본 좋아요 <Value value={likesSnapshot} unit="개" /></p>}</MetricCard>
              <MetricCard label="인스타그램 게시물 표본" value={instagramPosts} unit="건"><p className="muted small">게시물 표본 · 대표 수치는 아닙니다.</p>{instagram != null && <p className="muted small">표본 지수 {number(instagram)}점 · 대표 배수 계산에서 제외합니다.</p>}</MetricCard>
              <MetricCard label="인스타그램 댓글 합계" value={instagramComments} unit="개"><p className="muted small">개수만 셉니다 · 글 내용은 저장하지 않습니다.</p></MetricCard>
            </div>
            <div className="grid split">
              <div className="stack"><ChartCard title="유튜브 일별 좋아요" days={likes} unit="개" mode="bars" />{provisional !== undefined && <div className="details between">
                <span>{formatDate(today)} 오전 <Badge tone="tint">임시</Badge></span>
                <strong><Value value={provisional} unit="개" /></strong><span className="muted">합계 제외</span>
              </div>}</div>
              <section className="card stack"><h2>가장 뜨거운 게시물</h2>{(() => {
                const top = [...(project.hotPosts ?? [])].filter(({ views }) => typeof views === "number").sort((a, b) => (b.views ?? 0) - (a.views ?? 0))[0];
                return top
                  ? <div className="details"><strong>{top.url && /^https:\/\//i.test(top.url) ? <a className="text-link" href={top.url} target="_blank" rel="noreferrer">유튜브 영상 {top.videoId}</a> : "유튜브 영상 " + top.videoId}</strong><p className="muted small">조회 {number(top.views ?? 0)}회{top.publishedAt ? " · 올린 날 " + formatDate(top.publishedAt) : ""}</p></div>
                  : <EmptyBox title="판정 자료 없음">이 프로젝트의 게시물 자료가 아직 들어오지 않았습니다.</EmptyBox>;
              })()}</section>
            </div>
          </>}
          {show(2) && <section className="card stack"><h2>주간 상위 게시물</h2><p className="muted small">주 1회 사람이 확인합니다 · 주간 표본</p>
            <table className="table"><thead><tr><th>채널</th><th>상태</th><th>확인 날짜</th></tr></thead><tbody>
              {weekly.map(({ id, date, value }) => (
                <tr key={id}><td><Channel id={id} /></td><td>{value === undefined ? <span className="muted">아직 확인 전</span> : <strong className="num"><Value value={value} unit="건" /></strong>}</td><td>{date ? formatDate(date) : <Dash />}</td></tr>
              ))}
            </tbody></table>
          </section>}
        </>}
      </div>}
  </>;
}

export function TagMetricsPage({ params, searchParams, screen }: { params: Promise<{ id: string }>; searchParams: Promise<Query>; screen: Screen }) {
  const id = decodePathSegment(use(params).id);
  const query = use(searchParams);
  return <ProjectData key={id} id={id} refreshTag={query["켜기"] === "1" && typeof query["태그"] === "string" ? tagName(query["태그"]) : undefined}>{(detail) => <Metrics detail={detail} screen={screen} query={query} />}</ProjectData>;
}
