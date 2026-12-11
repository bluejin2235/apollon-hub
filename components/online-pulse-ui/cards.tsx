import Link from "next/link";
import { addDays, interestExplanation, validDay } from "@/lib/online-pulse/period";
import type { ReactNode } from "react";
import type { PulseDataSource, PulseProjectsFile, PulseProjectSummary } from "@/lib/online-pulse/types";
import { Badge, Channel, formatDate, Mark, Missing, SampleBadge } from "./base";

export const projectHref = (id: string) => `/online-pulse/projects/${encodeURIComponent(id)}`;

export function SearchCard({ title, status, description, value, note, href, linkLabel, period, source }: {
  title: string;
  status: ReactNode;
  description: ReactNode;
  value?: string;
  note: string;
  href: string;
  linkLabel: string;
  period?: string;
  source: PulseDataSource;
}) {
  return (
    <section className="card stack project-card">
      <div className="between"><Mark name="projects" />{status}</div>
      <h2>{title}</h2>
      <p className="muted">{description}</p>
      <div className="stack metric">
        <span><Channel id="naver" /> {value === undefined ? <Missing /> : <Badge tone="tint">불러온 값</Badge>} <SampleBadge source={source} /></span>
        <strong className="big accent">{value}</strong>
        <p>{note}</p>
      </div>
      <div className="between rule">
        <span className="muted small">{period}</span>
        <Link className="text-link" href={href}>{linkLabel}</Link>
      </div>
    </section>
  );
}

export function ProjectCard({ project, source }: { project: PulseProjectSummary; source: PulseDataSource }) {
  const ratio = project.interestCalculation ?? { reason: "검색 관심 자료를 확인할 수 없습니다." };
  const saved = ratio.value === undefined && project.ratioToBaseline.value !== null;
  const representative = ratio.value ?? project.ratioToBaseline.value;
  const value = representative == null ? undefined : `${representative.toLocaleString("ko-KR", { maximumFractionDigits: 2 })}배`;
  const open = formatDate(project.openDate);
  const openWeek = validDay(project.openDate) ? addDays(project.openDate, -((new Date(project.openDate).getUTCDay() + 6) % 7)) : undefined;
  const weeks = project.ratioToBaseline.postWeeksUsed;
  const savedWindow = ratio.weeks === weeks && ratio.postStart && ratio.postEnd
    ? formatDate(ratio.postStart) + " ~ " + formatDate(ratio.postEnd)
    : openWeek && weeks && Number.isInteger(weeks) && weeks >= 1 && weeks <= 4
      ? formatDate(openWeek) + " ~ " + formatDate(addDays(openWeek, weeks * 7 - 1)) : undefined;
  const tone = project.status === "수집 중" ? "good" : ["곧 종료", "설정 오류"].includes(project.status) ? "warn" : undefined;
  return (
    <SearchCard
      title={project.name}
      status={<Badge tone={tone}>{project.status}</Badge>}
      description={open ? `오픈 ${open}` : <Missing />}
      value={value}
      note={saved ? "저장된 대표 배수 · 공개 후 " + (project.ratioToBaseline.postWeeksUsed ? project.ratioToBaseline.postWeeksUsed + "주 집계" : "집계 주수 미확인") : interestExplanation(ratio)}
      period={saved ? savedWindow ? "대표 배수 집계 기간 · " + savedWindow : "집계 날짜 미전달" : ratio.postStart && ratio.postEnd ? "공개 후 " + formatDate(ratio.postStart) + " ~ " + formatDate(ratio.postEnd) : undefined}
      href={projectHref(project.id)}
      linkLabel="프로젝트 보기"
      source={source}
    />
  );
}

export function BaselineCard({ name, source, data }: {
  name?: string; source: PulseDataSource; data?: NonNullable<PulseProjectsFile["baselineCards"]>[string];
}) {
  return <SearchCard title={name ?? "기준어"} status={<Badge>기준어</Badge>} description="네이버 검색 관심 비교"
    value={data?.value?.toLocaleString("ko-KR", { maximumFractionDigits: 2 })?.concat("점")}
    period={data && formatDate(data.dates[0]) + " ~ " + formatDate(data.dates.at(-1))}
    note="최근 7일 검색 관심 일평균"
    href={"/online-pulse/compare?" + new URLSearchParams({ 기준어: name ?? "", 프로젝트: data?.projectId ?? "" })}
    linkLabel="비교에서 보기" source={source} />;
}
