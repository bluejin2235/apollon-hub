"use client";

import Link from "next/link";
import { AdminData } from "@/components/online-pulse-ui/admin-data";
import { Badge, Missing, Title } from "@/components/online-pulse-ui/base";
import { CollectionChannel, CollectionRows, collectionChannels } from "@/components/online-pulse-ui/collection-status";

export default function ChannelsPage() {
  return <>
    <Title title="채널 연결" description="채널별 수집 경로와 마지막 수집 결과를 확인합니다." action={<Link className="btn alt" href="/online-pulse/admin/status">수집 상태 보기</Link>} />
    <AdminData>{(data) => <div className="grid columns channel-cards">{collectionChannels.map(([channel, label]) => {
      const manual = channel === "facebook" || channel === "tiktok";
      const projects = data?.source === "live" ? data.projects : [];
      const configured = projects.filter((project) => project.channels.some((id) =>
        id === channel || (id === "naver" && (channel === "blog" || channel === "news"))));
      return <section className="card stack" key={channel}>
        <h2><CollectionChannel channel={channel} label={label} /></h2>
        <p>수집 주기 · {manual ? "주 1회" : channel === "instagram" ? "매일 표본 집계" : "매일 수집"}</p>
        <div><Badge tone={manual ? "weekly" : undefined}>{manual ? "사람이 확인하는 주간 표본" : "공식 수집 경로"}</Badge></div>
        {!manual && <p>설정된 프로젝트 · {configured.map(({ name }) => name).join(", ") || <><Missing /> 연결 설정 기록 없음</>}</p>}
        <CollectionRows projects={projects} channel={channel} />
        <Link className="text-link" href={"/online-pulse/admin/status?" + new URLSearchParams({ 채널: channel, 누락: "1" })}>누락 기록 보기</Link>
      </section>;
    })}</div>}</AdminData>
    <div className="notice pulse-space"><p>인스타그램은 표본을 집계하며, 표본 지수는 대표 배수 계산에서 제외합니다.</p></div>
  </>;
}
