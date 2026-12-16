"use client";

import Link from "next/link";
import { Badge, formatDate, Icon, Mark, Missing, SampleBadge, Title, ValueLegend } from "@/components/online-pulse-ui/base";
import { projectHref } from "@/components/online-pulse-ui/cards";
import { CollectionChannel, collectionChannels, weeklyChannel } from "@/components/online-pulse-ui/collection-status";
import { usePulse } from "@/lib/online-pulse/client";
import type { PulseProjectSummary } from "@/lib/online-pulse/types";
import { isIsoDate } from "@/lib/online-pulse/validate";

const ratioValue = (project: PulseProjectSummary) => project.interestCalculation?.value ?? project.ratioToBaseline.value;
const ratioText = (value: number | null | undefined) => (value == null ? undefined : value.toLocaleString("ko-KR", { maximumFractionDigits: 2 }));

export default function OnlinePulseHome() {
  const { file, source, role, loading, error } = usePulse();
  const projects = file?.projects ?? [];
  const failed = projects.flatMap(({ collection }) => (collection ?? []).filter(({ latest }) => latest === "failure").map(({ channel }) => channel));
  const failedChannels = [...new Set(failed)].map((id) => collectionChannels.find(([key]) => key === id)?.[1] ?? "기타 채널");
  const lastSuccess = projects.reduce<string | null>((latest, { lastCollectedAt }) =>
    lastCollectedAt && (!latest || Date.parse(lastCollectedAt) > Date.parse(latest)) ? lastCollectedAt : latest, null);
  const lastSuccessText = formatDate(lastSuccess, "time");
  const running = projects.filter(({ status }) => status === "수집 중" || status === "곧 종료");
  // 대표 프로젝트: 수집 중 → 아니면 대표 숫자가 있는 첫 프로젝트
  const hero = running.find((project) => ratioValue(project) != null) ?? projects.find((project) => ratioValue(project) != null) ?? running[0] ?? projects[0];
  const heroValue = hero ? ratioText(ratioValue(hero)) : undefined;
  // 남은 일수는 종료일과 한국 기준 오늘로 다시 계산한다 (수집 당시 값을 믿지 않음). 종료일이 없거나 이미 지났으면 제외.
  const kstToday = Date.parse(new Date(Date.now() + 9 * 3600 * 1000).toISOString().slice(0, 10) + "T00:00:00Z");
  const leftDays = (project: PulseProjectSummary) => {
    const day = project.collectEnd?.slice(0, 10);
    return isIsoDate(day) ? Math.round((Date.parse(day + "T00:00:00Z") - kstToday) / 86400000) : null;
  };
  const ending = projects
    .filter((project) => project.status !== "종료" && project.status !== "참고")
    .map((project) => ({ project, left: leftDays(project) }))
    .filter(({ left }) => left !== null && left >= 0 && left <= 14);
  const editable = new Set(file?.editableProjectIds ?? []);

  return (
    <>
      <ValueLegend />
      <Title title="온라인 반응" description="작품이 온라인에서 얼마나 화제가 됐는지 살펴봅니다."
        action={<Link className="btn" href="/online-pulse/projects">프로젝트 목록</Link>} />
      {loading ? <p className="muted" role="status">불러오는 중</p> : error ? <p role="alert">프로젝트를 불러오지 못했습니다.</p> : (
        <>
          {failedChannels.length ? (
            <div className="upcoming between">
              <span className="row"><Icon name="warning" /><strong>수집 안 됨</strong> <span>{failedChannels.join(" · ")}</span> <SampleBadge source={source} /></span>
              {role === "admin" ? <Link className="text-link" href="/online-pulse/admin/status">수집 상태 보기</Link> : null}
            </div>
          ) : null}

          <div className="grid split">
            <section className="card stack project-card">
              <div className="between"><span className="muted small">대표 프로젝트 · 오픈 전 12주 평균 대비</span>{hero ? <Badge>{hero.status}</Badge> : null}</div>
              {hero ? (
                <>
                  <h2>{hero.name}</h2>
                  <div><strong className="big accent">{heroValue ?? ""}</strong>{heroValue ? <span className="muted">배</span> : <Missing />}</div>
                  <div className="between rule">
                    <span className="muted small">{hero.openDate ? "오픈 " + formatDate(hero.openDate) : ""}</span>
                    <Link className="text-link" href={projectHref(hero.id)}>사랑 곡선과 상세 보기</Link>
                  </div>
                </>
              ) : <p className="muted">프로젝트가 없습니다.</p>}
            </section>

            <div className="stack">
              <section className="card stack">
                <h2>수집 종료 임박</h2>
                {ending.length ? ending.map(({ project, left }) => (
                  <div className="stack" key={project.id}>
                    <div className="between"><span>{project.name}</span><strong>{left === 0 ? "오늘 종료" : `종료 ${left}일 전`}</strong></div>
                    <div className="actions">
                      {editable.has(project.id) ? <Link className="btn" href={projectHref(project.id) + "?설정=1"}>연장하기</Link> : null}
                      {role === "admin" ? <Link className="btn alt" href="/online-pulse/admin/alerts">알림 설정</Link> : null}
                    </div>
                  </div>
                )) : <p className="muted">14일 안에 끝나는 프로젝트가 없습니다.</p>}
              </section>
              <section className="card stack">
                <h2>가장 뜨거운 게시물</h2>
                <div className="details"><strong>판정 자료 없음</strong><p className="muted small">유튜브 게시물 자료를 아직 홈에서 읽지 못합니다. 프로젝트 상세에서 확인하세요.</p></div>
              </section>
              <section className="card stack">
                <h2>급상승 · 네이버 검색 관심</h2>
                <p className="muted">판정 자료 없음 — 급상승 판정은 수집기의 급상승 알림이 들어올 때 표시됩니다. 전날 대비 2배 이상이면 회사 메일로 알립니다.</p>
              </section>
            </div>
          </div>

          <div className="grid split">
            <section className="card stack">
              <h2>프로젝트 {projects.length}개</h2>
              {projects.length ? (
                <table className="table">
                  <thead><tr><th>이름</th><th>상태</th><th>대표 숫자</th></tr></thead>
                  <tbody>{projects.map((project) => {
                    const value = ratioText(ratioValue(project));
                    return <tr key={project.id}>
                      <td><Link className="text-link" href={projectHref(project.id)}>{project.name}</Link></td>
                      <td><Badge>{project.status}</Badge></td>
                      <td>{value ? value + "배" : <span className="muted small">자료 부족</span>}</td>
                    </tr>;
                  })}</tbody>
                </table>
              ) : <p className="muted">프로젝트가 없습니다.</p>}
              <Link className="btn alt" href="/online-pulse/compare">기준어와 비교</Link>
            </section>

            <section className="card stack">
              <div className="row">
                <Mark name={lastSuccessText ? "check" : "warning"} tone={lastSuccessText ? "good" : "warn"} />
                <div>
                  <strong>수집 소식</strong> <SampleBadge source={source} />
                  <p className="muted">마지막 수집 성공 · {lastSuccessText || <Missing />}</p>
                </div>
              </div>
              {collectionChannels.map(([id, label]) => {
                const records = projects.flatMap(({ collection }) => collection?.filter((row) => row.channel === id) ?? []);
                const latest = (key: "lastSuccess" | "lastFailure") => records.flatMap((row) => row[key] ?? []).sort((a, b) => Date.parse(b) - Date.parse(a))[0];
                const success = latest("lastSuccess");
                const failure = latest("lastFailure");
                return <div className="between rule" key={id}>
                  <span className="row"><CollectionChannel channel={id} label={label} />{weeklyChannel(id) && <Badge tone="weekly">주간 표본</Badge>}</span>
                  <span className={failure && !success ? "warning" : "muted small"}>{formatDate(success, "time") || (failure ? "수집 안 됨" : <Missing />)}</span>
                </div>;
              })}
            </section>
          </div>
        </>
      )}
    </>
  );
}
