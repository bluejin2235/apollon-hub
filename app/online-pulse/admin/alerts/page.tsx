"use client";

import Link from "next/link";
import { AdminSettings } from "@/components/online-pulse-ui/admin-settings";
import { AdminData } from "@/components/online-pulse-ui/admin-data";
import { Badge, formatDate, Missing, Title } from "@/components/online-pulse-ui/base";
import { projectPath } from "@/lib/online-pulse/tags";

const kinds: Record<string, string> = { "end-warn": "종료 14일 전", closed: "종료 안내", surge: "급상승", create_project: "프로젝트 만들기", change_end: "종료일 변경" };
const statuses: Record<string, string> = { pending: "반영 대기", applied: "반영 완료", failed: "반영 실패" };

export default function AlertsPage() {
  return <>
    <Title title="알림" description="1차 회사 메일 설정과 발송 기록, 다음 단계의 알림 조건을 확인합니다." />
    <AdminData>{(data) => {
      const names = new Map(data?.projects.map(({ id, name }) => [id, name]));
      return <>
        <div className="stack"><AdminSettings mode="alerts" />
          <section className="card stack"><h2>최근 알림 기록</h2>
            {data?.outbox.length ? <table className="table">
              <thead><tr><th>알림 · 프로젝트</th><th>시각</th><th>받는 사람</th><th>상태</th></tr></thead>
              <tbody>{data.outbox.map((item) => <tr key={item.key}>
                <td><strong>{kinds[item.kind] ?? "알림"}</strong> <span className="muted small">· {names.get(item.projectId) ?? <Missing />}</span></td>
                <td><span className="muted small">{formatDate(item.createdAt, "time") || <Missing />}</span></td>
                <td>{item.to.join(", ") || <Missing />}</td>
                <td><Badge tone={item.sent ? "good" : item.logStatus === "failed" ? "warn" : undefined}>{item.sent ? "발송 완료" : item.logStatus === "failed" ? "발송 실패" : "대기"}</Badge></td>
              </tr>)}</tbody>
            </table> : <p className="muted">보낸 알림이 없습니다. 종료일이 가까워지면 여기에 기록됩니다.</p>}
          </section>
          <section className="card stack"><h2>변경 요청 기록</h2>
            {data?.requestsUnavailable || !data ? <p className="muted">변경 요청 기록을 확인할 수 없습니다.</p> : data.requests.length ? <table className="table">
              <thead><tr><th>요청</th><th>일시 · 프로젝트</th><th>요청한 사람</th><th>상태</th></tr></thead>
              <tbody>{data.requests.map((request) => <tr key={request.id}>
                <td><strong>{kinds[request.kind] ?? "변경 요청"}</strong>
                  {request.error && <p className="warning small">{/[a-z]/i.test(request.error) ? "반영 실패 사유를 확인할 수 없습니다." : request.error}</p>}</td>
                <td><span className="muted small">{formatDate(request.requested_at, "time")} · </span>{names.has(request.project_id) ? <Link className="text-link" href={projectPath(request.project_id)}>{names.get(request.project_id)}</Link> : <Missing />}</td>
                <td>{request.requested_by_name || <Missing />}</td>
                <td><Badge tone={request.status === "failed" ? "warn" : request.status === "applied" ? "good" : undefined}>{statuses[request.status] ?? "상태 확인 필요"}</Badge></td>
              </tr>)}</tbody>
            </table> : <p className="muted">기록이 없습니다.</p>}
          </section></div>
      </>;
    }}</AdminData>
  </>;
}