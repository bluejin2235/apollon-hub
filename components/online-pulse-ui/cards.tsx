import Link from "next/link";
import type { ReactNode } from "react";
import type { PulseDataSource, PulseProjectSummary } from "@/lib/online-pulse/types";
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
  const ratio = project.ratioToBaseline;
  const value = ratio.value == null ? undefined : `${ratio.value}배`;
  const provisional = value !== undefined && project.status !== "참고" && ratio.postWeeksUsed != null && ratio.postWeeksUsed < 4;
  const open = formatDate(project.openDate);
  const tone = project.status === "수집 중" ? "good" : ["곧 종료", "설정 오류"].includes(project.status) ? "warn" : undefined;
  return (
    <SearchCard
      title={project.name}
      status={<Badge tone={tone}>{project.status}</Badge>}
      description={open ? `오픈 ${open}` : <Missing />}
      value={value}
      note="현재 검색 관심 · 오픈 전 12주 평균 대비"
      period={provisional ? `오픈 뒤 ${ratio.postWeeksUsed}주 반영 · 잠정` : undefined}
      href={projectHref(project.id)}
      linkLabel="프로젝트 보기"
      source={source}
    />
  );
}

export function BaselineCard({ name, source }: { name?: string; source: PulseDataSource }) {
  return (
    <SearchCard title={name ?? "기준어"} status={<Badge>기준어</Badge>} description="네이버 검색 관심 비교"
      note="최근 7일 검색 관심 일평균" href="/online-pulse/compare" linkLabel="비교에서 보기" source={source} />
  );
}
