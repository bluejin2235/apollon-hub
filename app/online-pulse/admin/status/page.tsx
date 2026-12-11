"use client";

import Link from "next/link";
import { AdminData } from "@/components/online-pulse-ui/admin-data";
import { formatDate, Missing, Title } from "@/components/online-pulse-ui/base";
import { CollectionChannel, CollectionRows, collectionChannels } from "@/components/online-pulse-ui/collection-status";

export default function StatusPage() {
  return <>
    <Title title="수집 상태" description="프로젝트와 채널별 마지막 성공·실패를 확인합니다." action={<Link className="btn alt" href="/online-pulse/admin/channels">채널 연결</Link>} />
    <AdminData>{(data) => <>
      <p className="muted pulse-space">자료 갱신 · {formatDate(data?.uploadedAt, "time") || <><Missing /> 업로드 기록 없음</>}</p>
      <p className="muted">다음 정기 수집 · <Missing /> 회사 수집기의 예약 시각이 전달되지 않았습니다.</p>
      <div className="grid columns pulse-space">{collectionChannels.map(([channel, label]) => <section className="card stack" key={channel}>
        <h2><CollectionChannel channel={channel} label={label} /></h2>
        <CollectionRows projects={data?.source === "live" ? data.projects : []} channel={channel} />
      </section>)}</div>
    </>}</AdminData>
  </>;
}
