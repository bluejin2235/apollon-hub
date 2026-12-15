"use client";

import Link from "next/link";
import { AdminData } from "@/components/online-pulse-ui/admin-data";
import { Badge, Missing, Title } from "@/components/online-pulse-ui/base";
import { CollectionChannel, CollectionRows, collectionChannels } from "@/components/online-pulse-ui/collection-status";

const paths = {
  naver: "네이버 데이터랩 · 검색 관심 지수",
  blog: "네이버 공식 블로그 검색 · 후기 검색 결과",
  news: "네이버 공식 뉴스 검색 · 기사 검색 결과",
  youtube: "유튜브 공식 데이터 · 영상 표본과 반응",
  instagram: "인스타그램 공식 해시태그 검색 · 게시물 표본",
  facebook: "사람이 확인한 상위 게시물 표본",
  tiktok: "사람이 확인한 상위 게시물 표본",
};

export default function ChannelsPage() {
  return <>
    <Title title="채널 연결" description="채널별 수집 경로와 마지막 수집 결과를 확인합니다." action={<Link className="btn alt" href="/online-pulse/admin/status">수집 상태 보기</Link>} />
    <AdminData>{(data) => <div className="grid columns channel-cards">{collectionChannels.map(([channel, label]) => {
      const manual = channel === "facebook" || channel === "tiktok";
      const projects = data?.source === "live" ? data.projects : [];
      const configured = projects.filter((project) => project.channels.some((id) =>
        id === channel || (id === "naver" && (channel === "blog" || channel === "news"))));
      const latest = projects.flatMap(({ collection }) => (collection ?? []).filter((row) => row.channel === channel))
        .sort((a, b) => Date.parse(b[b.latest === "success" ? "lastSuccess" : "lastFailure"] ?? "") -
          Date.parse(a[a.latest === "success" ? "lastSuccess" : "lastFailure"] ?? ""))[0];
      return <section className="card stack" key={channel}>
        <h2><CollectionChannel channel={channel} label={label} /></h2>
        <p>수집 주기 · {manual ? "주 1회" : channel === "instagram" ? "매일 표본 집계" : "매일 수집"}</p>
        <div><Badge tone={manual ? "weekly" : latest?.latest === "success" ? "good" : latest ? "warn" : undefined}>
          {manual ? "주간 직접 확인" : latest?.latest === "success" ? "연결 확인됨" : latest ? "연결 확인 필요" : configured.length ? "설정됨 · 연결 미확인" : "연결 설정 없음"}
        </Badge></div>
        <p>{paths[channel]}</p>
        {!manual && <p>설정된 프로젝트 · {configured.map(({ name }) => name).join(", ") || <><Missing /> 연결 설정 기록 없음</>}</p>}
        <CollectionRows projects={projects} channel={channel} />
        <Link className="text-link" href={"/online-pulse/admin/status?" + new URLSearchParams({ 채널: channel, 누락: "1" })}>누락 기록 보기</Link>
      </section>;
    })}</div>}</AdminData>
    <div className="notice pulse-space"><p>인스타그램은 표본을 집계하며, 표본 지수는 대표 배수 계산에서 제외합니다.</p></div>
  </>;
}
