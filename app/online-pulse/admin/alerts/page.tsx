"use client";

import Link from "next/link";
import { AdminData } from "@/components/online-pulse-ui/admin-data";
import { Badge, formatDate, Mark, Missing, Title } from "@/components/online-pulse-ui/base";
import { projectPath } from "@/lib/online-pulse/tags";

const kinds: Record<string, string> = { "end-warn": "종료 14일 전", closed: "종료 안내", surge: "급상승", create_project: "프로젝트 만들기", change_end: "종료일 변경" };
const statuses: Record<string, string> = { pending: "반영 대기", applied: "반영 완료", failed: "반영 실패" };

export default function AlertsPage() {
  return <>
    <Title title="알림" description="수집 누락과 프로젝트 종료 안내의 조건을 확인합니다." action={<button type="button" className="btn" disabled>알림 설정 저장 · 준비 중</button>} />
    <AdminData>{(data) => {
      const project = data?.projects.find(({ name }) => name === "노원달빛산책") ?? data?.projects[0];
      const names = new Map(data?.projects.map(({ id, name }) => [id, name]));
      return <>
        <div className="grid split"><div className="stack">
          <section className="card stack"><div className="row"><Mark name="warning" tone="warn" /><h2>수집 누락</h2><Badge tone="tint">견본</Badge></div>
            <dl className="facts"><div><dt>발송 조건</dt><dd>일별 수집 누락이 확인될 때</dd></div><div><dt>확인 시각</dt><dd>오전 8시 · 한국 시간</dd></div><div><dt>받는 사람</dt><dd>측정 운영 담당</dd></div></dl>
            <Link className="text-link" href="/online-pulse/admin/status">수집 상태 보기</Link>
          </section>
          <section className="card stack"><div className="row"><Mark name="calendar" /><h2>프로젝트 종료</h2></div>
            <dl className="facts">
              <div><dt>현재 프로젝트 종료일</dt><dd>{project ? <>{project.name} · {formatDate(project.collectEnd) || "종료일 없음"}</> : <Missing />}</dd></div>
              <div><dt>종료 임박</dt><dd>종료 14일 전</dd></div>
              <div><dt>종료 안내 <Badge tone="tint">견본</Badge></dt><dd>종료 다음 날</dd></div>
              <div><dt>받는 사람</dt><dd>{project?.admins.join(", ") || <Missing />}</dd></div>
            </dl><Link className="text-link" href="/online-pulse/admin/project">종료일 확인</Link>
          </section>
        </div><section className="card stack"><h2>최근 알림 기록</h2>
          {data?.outbox.length ? data.outbox.map((item) => <div className="details stack" key={item.key}>
            <strong>{kinds[item.kind] ?? "알림"} · {names.get(item.projectId) ?? <Missing />}</strong>
            <p className="muted">{formatDate(item.createdAt, "time") || <Missing />}</p>
            <p>{item.to.join(", ") || <Missing />}</p>
            <div><Badge tone={item.sent ? "good" : item.logStatus === "failed" ? "warn" : undefined}>{item.sent ? "발송 완료" : item.logStatus === "failed" ? "발송 실패" : "대기"}</Badge></div>
          </div>) : <p><Missing /></p>}
        </section></div>
        <section className="card stack pulse-space"><h2>변경 요청 기록</h2>
          {data?.requestsUnavailable || !data ? <p><Missing /></p> : data.requests.length ? data.requests.map((request) => <div className="between rule" key={request.id}>
            <div><strong>{kinds[request.kind] ?? "변경 요청"}</strong>
              <p>{formatDate(request.requested_at, "time")} · {names.has(request.project_id) ? <Link className="text-link" href={projectPath(request.project_id)}>{names.get(request.project_id)}</Link> : <Missing />}</p>
              <p>{request.requested_by_name || <Missing />}</p>
              {request.error && <p className="warning">{/[a-z]/i.test(request.error) ? "반영 실패 사유를 확인할 수 없습니다." : request.error}</p>}
            </div><Badge tone={request.status === "failed" ? "warn" : request.status === "applied" ? "good" : undefined}>{statuses[request.status] ?? "상태 확인 필요"}</Badge>
          </div>) : <p>기록이 없습니다.</p>}
        </section>
      </>;
    }}</AdminData>
  </>;
}
