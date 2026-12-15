"use client";

import Link from "next/link";
import { use, useState } from "react";
import { Badge, formatDate, Mark, Missing, SampleBadge, Title } from "@/components/online-pulse-ui/base";
import { ProjectData, useTagRequests, type Detail } from "@/components/online-pulse-ui/project-data";
import { methodVersion } from "@/lib/online-pulse/period";
import { usePulse } from "@/lib/online-pulse/client";
import { projectPath, projectTags, tagName, tagPath } from "@/lib/online-pulse/tags";

function Settings({ detail }: { detail: Detail }) {
  const { project, source } = detail;
  const root = projectPath(project.id);
  const editable = source === "live" && !project.readOnly && project.status !== "참고";
  const requests = useTagRequests(project.id, editable, true);
  const tags = [...new Set([...projectTags(project), ...(project.enabledTags ?? []), ...(requests?.tags.filter(({ phase }) => phase === "enabling" || phase === "enabled" || phase === "deleting").map(({ tag }) => tag) ?? [])])];
  return <>
    <Title title="프로젝트 설정" description={<>{project.name} 프로젝트의 수집 기간과 태그를 확인합니다. <SampleBadge source={source} /></>}
      action={<Link className="btn alt" href={root}>프로젝트 보기</Link>} />
    <div className="grid pulse-two">
      <section className="card stack"><h2>기본 정보</h2>
        <label className="stack"><strong>프로젝트 이름</strong><input className="field" value={project.name} readOnly /></label>
        <label className="stack"><strong>오픈일</strong><input className="field" value={formatDate(project.openDate)} readOnly />{!formatDate(project.openDate) && <span><Missing /></span>}</label>
        <label className="stack"><strong>수집 종료일</strong><input className="field" value={formatDate(project.collectEnd) || "종료일 없음"} readOnly /></label>
        <dl className="facts"><div><dt>측정 방법</dt><dd>{methodVersion(project.monthlyReport?.version) ?? <Missing />}</dd></div><div><dt>담당자</dt><dd>{project.admins.join(", ") || <Missing />}</dd></div></dl>
        {editable && <Link className="text-link" href={root + "?" + new URLSearchParams({ 설정: "1" }) + "#project-settings"}>종료일 변경 요청</Link>}
      </section>
      <section className="card stack"><div className="between"><h2>수집 태그</h2>{editable && <Link className="text-link" href={root + "/tags/new"}>태그 추가</Link>}</div>
        {requests?.tags.filter(({ phase }) => phase === "deleted").map(({ tag }) => <p role="status" key={tag}>#{tag} · 삭제 완료</p>)}
        {requests?.error && <p role="status">{requests.error}</p>}
        {tags.length ? tags.map((tag) => {
          const phase = requests?.tags.find((request) => request.tag === tag)?.phase;
          if (phase === "deleted") return null;
          const status = phase === "enabling" ? "켜는 중" : phase === "deleting" ? "삭제 대기" : phase === "enabled" || project.enabledTags?.includes(tag) || project.workTags?.some((name) => tagName(name) === tag) ? "켜짐" : "";
          return <div className="between rule" key={tag}><strong>#{tag}</strong>{status ? <Badge tone={status === "켜짐" ? "good" : "tint"}>{status}</Badge> : <Missing />}
            {editable && requests && !requests.error && (!phase || phase === "enabled" || phase === "enabling") && <Link className="btn danger-outline" href={tagPath(project.id, tag) + "/delete?" + new URLSearchParams({ 관리: "1" })}>삭제 확인</Link>}
          </div>;
        }) : <p><Missing /></p>}
        {project.channels.includes("instagram") && <dl className="facts"><div><dt>인스타그램 최근 7일 태그 사용량</dt>
          <dd>{project.instagramSlots && project.instagramSlots.used !== null && project.instagramSlots.left !== null ? `사용 ${project.instagramSlots.used}개 · 한도 ${project.instagramSlots.limit}개 · 남은 자리 ${project.instagramSlots.left}개` : <Missing />}</dd>
        </div></dl>}
        <div className="notice"><Mark name="logo" /><div><strong>태그 삭제 전 확인</strong><p>삭제를 확정하면 다음 수집부터 제외됩니다.</p></div></div>
        <Link className="text-link" href="/online-pulse/admin/people">프로젝트 배정 보기</Link>
      </section>
    </div>
  </>;
}

export default function ProjectSettingsPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const query = use(searchParams);
  const { file } = usePulse();
  const [selected, setSelected] = useState(query["프로젝트"] ?? "");
  const projects = file?.projects ?? [];
  const id = projects.find((project) => project.id === selected)?.id || projects.find(({ name }) => name === "노원달빛산책")?.id || projects[0]?.id;
  return <>
    {projects.length > 1 && <label className="row pulse-admin-picker">프로젝트 <select className="field" value={id} onChange={(event) => setSelected(event.target.value)}>
      {projects.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
    </select></label>}
    {id ? <ProjectData key={id} id={id} showLegend={false}>{(detail) => <Settings detail={detail} />}</ProjectData> : <><Title title="프로젝트 설정" /><Missing /></>}
  </>;
}
