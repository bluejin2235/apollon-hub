"use client";

import Link from "next/link";
import { Badge, formatDate, Icon, Mark, Missing, SampleBadge, Title, ValueLegend } from "@/components/online-pulse-ui/base";
import { BaselineCard, ProjectCard } from "@/components/online-pulse-ui/cards";
import { CollectionChannel, collectionChannels, weeklyChannel } from "@/components/online-pulse-ui/collection-status";
import { usePulse } from "@/lib/online-pulse/client";

export default function OnlinePulseHome() {
  const { file, source, role, loading, error } = usePulse();
  const baselineWords = file?.baselineWords ?? [];
  const projects = file?.projects ?? [];
  const failed = projects.flatMap(({ id, name, collection }) => (collection ?? [])
    .filter(({ latest }) => latest === "failure")
    .map(({ channel, lastFailureDataDate }) => ({ id, name, channel, dataDate: lastFailureDataDate })));
  const lastSuccess = projects.reduce<string | null>((latest, { lastCollectedAt }) =>
    lastCollectedAt && (!latest || Date.parse(lastCollectedAt) > Date.parse(latest)) ? lastCollectedAt : latest, null);
  const lastSuccessText = formatDate(lastSuccess, "time");
  const running = projects.filter(({ status }) => status === "수집 중" || status === "곧 종료");

  return (
    <>
      <ValueLegend />
      <Title title="홈" description="작품이 온라인에서 얼마나 화제가 됐는지 살펴봅니다."
        action={<Link className="btn" href="/online-pulse/projects">프로젝트 목록</Link>} />
      {loading ? <p className="muted" role="status">불러오는 중</p> : error ? <p role="alert">프로젝트를 불러오지 못했습니다.</p> : (
        <>
          {failed.length ? (
            <div className="upcoming between">
              <div className="stack">
                <span className="row"><Icon name="warning" /><strong>최근 수집 실패</strong> <SampleBadge source={source} /></span>
                <ul>{failed.map(({ id, name, channel, dataDate }) => <li key={id + ":" + channel}>
                  {name} · {collectionChannels.find(([key]) => key === channel)?.[1] ?? "기타 채널"} · {dataDate ? formatDate(dataDate) + " 자료 없음" : "자료일 미확인"}
                </li>)}</ul>
              </div>
              {role === "admin" ? <Link className="text-link" href="/online-pulse/admin/status">수집 기록 보기</Link> : null}
            </div>
          ) : null}
          <div className="grid split">
            <div className="stack">
              <div className="between"><h2>프로젝트와 기준어</h2></div>
              <div className="grid pulse-two">
                {running.map((project) => <ProjectCard key={project.id} project={project} source={source} />)}
                {baselineWords.length ? baselineWords.map((name) => <BaselineCard key={name} name={name} data={file?.baselineCards?.[name]} source={source} />) : <BaselineCard source={source} />}
              </div>
              {!running.length ? <p className="muted">수집 중인 프로젝트가 없습니다.</p> : null}
            </div>
            <div className="stack">
              <h2>최근 수집 소식</h2>
              <section className="card stack">
                <div className="row">
                  <Mark name={lastSuccessText ? "check" : "warning"} tone={lastSuccessText ? "good" : "warn"} />
                  <div>
                    <strong>마지막 수집 성공</strong> <SampleBadge source={source} />
                    <p className="muted">{lastSuccessText || <Missing />}</p>
                  </div>
                </div>
                {collectionChannels.map(([id, label]) => {
                  const records = projects.flatMap(({ collection }) => collection?.filter((row) => row.channel === id) ?? []);
                  const latest = (key: "lastSuccess" | "lastFailure") => records.flatMap((row) => row[key] ?? []).sort((a, b) => Date.parse(b) - Date.parse(a))[0];
                  const success = latest("lastSuccess");
                  const failure = latest("lastFailure");
                  return <div className="details stack" key={id}>
                    <div className="between"><CollectionChannel channel={id} label={label} />
                      {weeklyChannel(id) && <Badge tone="weekly">주간 표본</Badge>}</div>
                    <p>최근 {weeklyChannel(id) ? "확인" : "갱신"} · {formatDate(success, "time") || <Missing />}</p>
                    {failure && <p className="warning">최근 실패 · {formatDate(failure, "time")}</p>}
                  </div>;
                })}
              </section>
              <Link className="btn alt" href="/online-pulse/compare">기준어와 비교</Link>
            </div>
          </div>
        </>
      )}
    </>
  );
}
