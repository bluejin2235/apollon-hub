"use client";

import Link from "next/link";
import { AdminData } from "@/components/online-pulse-ui/admin-data";
import { Badge, formatDate, Missing, Title } from "@/components/online-pulse-ui/base";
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
    <AdminData>{(data) => {
      const projects = data?.source === "live" ? data.projects : [];
      const rows = collectionChannels.map(([channel, label]) => {
        const manual = channel === "facebook" || channel === "tiktok";
        const configured = projects.filter((project) => project.channels.some((id) =>
          id === channel || (id === "naver" && (channel === "blog" || channel === "news"))));
        const latest = projects.flatMap(({ collection }) => (collection ?? []).filter((row) => row.channel === channel))
          .sort((a, b) => Date.parse(b[b.latest === "success" ? "lastSuccess" : "lastFailure"] ?? "") -
            Date.parse(a[a.latest === "success" ? "lastSuccess" : "lastFailure"] ?? ""))[0];
        const lastSuccess = projects.flatMap(({ collection }) => (collection ?? []).filter((row) => row.channel === channel).map((row) => row.lastSuccess))
          .filter((value): value is string => !!value && Number.isFinite(Date.parse(value))).sort((a, b) => Date.parse(b) - Date.parse(a))[0];
        return { channel, label, manual, configured, latest, lastSuccess };
      });
      const empty = rows.filter(({ manual, latest }) => !manual && !latest);
      return <>
        {empty.length > 0 && <div className="upcoming between"><span className="row"><Badge tone="warn">수집 안 됨</Badge> <span>{empty.map(({ label }) => label).join(" · ")} · 수집 기록이 들어오지 않았습니다.</span></span>
          <Link className="text-link" href="/online-pulse/admin/status?누락=1">누락 기록 보기</Link></div>}
        <section className="card stack">
          <table className="table">
            <thead><tr><th>채널</th><th>수집 주기</th><th>마지막 성공</th><th>상태</th></tr></thead>
            <tbody>{rows.map(({ channel, label, manual, configured, latest, lastSuccess }) => <tr key={channel}>
              <td><strong><CollectionChannel channel={channel} label={label} /></strong></td>
              <td><span className="muted small">{manual ? "주 1회 · 사람 확인" : channel === "instagram" ? "매일 · 표본 집계" : "매일 수집"}</span></td>
              <td>{formatDate(lastSuccess) || <span className="muted small">—</span>}</td>
              <td><Badge tone={manual ? "weekly" : latest?.latest === "success" ? "good" : latest ? "warn" : undefined}>
                {manual ? "주간 직접 확인" : latest?.latest === "success" ? "연결 확인됨" : latest ? "연결 확인 필요" : configured.length ? "설정됨 · 연결 미확인" : "연결 설정 없음"}
              </Badge></td>
            </tr>)}</tbody>
          </table>
        </section>
        <div className="stack pulse-space"><h2>채널별 자세히 보기</h2>
          {rows.map(({ channel, label, manual, configured }) => <details className="card stack" key={channel}>
            <summary><strong><CollectionChannel channel={channel} label={label} /></strong> <span className="muted small">· {paths[channel]}</span></summary>
            <div className="stack pulse-space">
              {!manual && <p>설정된 프로젝트 · {configured.map(({ name }) => name).join(", ") || <><Missing /> 연결 설정 기록 없음</>}</p>}
              <CollectionRows projects={projects} channel={channel} />
              <Link className="text-link" href={"/online-pulse/admin/status?" + new URLSearchParams({ 채널: channel, 누락: "1" })}>누락 기록 보기</Link>
            </div>
          </details>)}
        </div>
      </>;
    }}</AdminData>
    <p className="muted small pulse-space">인스타그램은 표본을 집계하며, 표본 지수는 대표 배수 계산에서 제외합니다.</p>
  </>;
}