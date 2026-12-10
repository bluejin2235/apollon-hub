"use client";

import Link from "next/link";
import { AdminData, type AdminSnapshot } from "@/components/online-pulse-ui/admin-data";
import { Badge, Channel, CHANNELS, formatDate, Mark, Missing, Title, VALUE_KINDS } from "@/components/online-pulse-ui/base";
import { projectPath } from "@/lib/online-pulse/tags";

function CollectionStatus({ data }: { data?: AdminSnapshot }) {
  const projects = data?.projects ?? [];
  const success = projects.filter(({ lastCollectedAt }) => formatDate(lastCollectedAt))
    .sort((a, b) => Date.parse(b.lastCollectedAt!) - Date.parse(a.lastCollectedAt!))[0];
  const failures = projects.filter(({ lastFailedAt }) => formatDate(lastFailedAt))
    .sort((a, b) => Date.parse(b.lastFailedAt!) - Date.parse(a.lastFailedAt!));
  return <>
    <div className={success ? "request-status" : "request-status warn"}>
      <Mark name={success ? "check" : "warning"} tone={success ? "good" : "warn"} />
      <div className="stack"><h2>마지막 수집 성공</h2>
        <p>{success ? <>{formatDate(success.lastCollectedAt, "time")} · {success.name}</> : <Missing />}</p>
      </div>
    </div>
    <div className="grid split"><div className="stack"><h2>수집 기록</h2>
      {success || failures.length ? <ol className="history-list">
        {success && <li className="history-entry"><div className="history-date"><strong>{formatDate(success.lastCollectedAt)}</strong></div>
          <div className="history-event"><div><h3>{success.name}</h3><p>{formatDate(success.lastCollectedAt, "time")}</p></div><Badge tone="good">완료</Badge></div>
        </li>}
        {failures.map((project) => <li className="history-entry" key={project.id}>
          <div className="history-date"><strong>{formatDate(project.lastFailedAt)}</strong></div>
          <div className="history-event"><div><h3>{project.name}</h3>
            <p>마지막 실패 · {formatDate(project.lastFailedAt, "time")}</p>
            <p>마지막 성공 · {formatDate(project.lastCollectedAt, "time") || <Missing />}</p>
            <Link className="text-link" href={projectPath(project.id)}>프로젝트 자료 보기</Link>
          </div><Missing /></div>
        </li>)}
      </ol> : <p><Missing /></p>}
      <p className="muted">화면 자료 갱신 · {formatDate(data?.uploadedAt, "time") || <Missing />}</p>
    </div><section className="card stack"><div className="between"><h2>채널별 수집 주기</h2><Badge tone="tint">견본</Badge></div>
      {CHANNELS.map(({ id }, index) => <div className="between rule" key={id}><Channel id={id} />
        <Badge tone={index < 3 ? "good" : "weekly"}>{index < 2 ? "매일 수집" : index === 2 ? "매일 표본 집계" : VALUE_KINDS[2]}</Badge>
      </div>)}
    </section></div>
  </>;
}

export default function StatusPage() {
  return <>
    <Title title="수집 상태" description={<>정기 수집은 매일 오전 6시 20분에 진행합니다. <Badge tone="tint">견본</Badge></>} action={<Link className="btn alt" href="/online-pulse/admin/channels">채널 연결</Link>} />
    <AdminData>{(data) => <CollectionStatus data={data} />}</AdminData>
  </>;
}
