"use client";

import Link from "next/link";
import { use } from "react";
import { AdminData } from "@/components/online-pulse-ui/admin-data";
import { Badge, formatDate, Title } from "@/components/online-pulse-ui/base";
import { CollectionChannel, collectionChannels, missingCollectionHref, weeklyChannel } from "@/components/online-pulse-ui/collection-status";
import type { PulseProjectDetail } from "@/lib/online-pulse/types";

function history(projects: PulseProjectDetail[], filter?: string) {
  return projects.flatMap((project) => {
    const events = new Map<string, { date: string; channel: string; failed: boolean; reason?: string; dataDate?: string; inferred?: boolean }>();
    function record(date: string | null | undefined, channel: string, failed: boolean, reason?: string, dataDate?: string, inferred?: boolean) {
      if (!date || !Number.isFinite(Date.parse(date)) || (filter && filter !== channel)) return;
      const key = JSON.stringify([channel, Date.parse(date), failed]);
      const previous = events.get(key);
      events.set(key, { date, channel, failed, reason: reason ?? previous?.reason,
        dataDate: dataDate && (!inferred || !previous?.dataDate) ? dataDate : previous?.dataDate,
        inferred: dataDate && (!inferred || !previous?.dataDate) ? inferred : previous?.inferred });
    }
    for (const row of project.collection ?? []) {
      record(row.lastSuccess, row.channel, false);
      record(row.lastFailure, row.channel, true, undefined, row.lastFailureDataDate, row.inferred);
    }
    for (const failure of project.recentFailures ?? []) record(failure.date ?? project.lastFailedAt, failure.channel, true, failure.status, failure.dataDate, failure.inferred);
    return [...events.values()].map((event) => ({ ...event, project }));
  }).sort((a, b) => Date.parse(b.date) - Date.parse(a.date));
}

export default function StatusPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const query = use(searchParams);
  const channel = collectionChannels.find(([id]) => id === query["채널"]);
  return <>
    <Title title="수집 상태" description="날짜별 수집 기록과 채널 수집 주기를 확인합니다." action={<Link className="btn alt" href="/online-pulse/admin/channels">채널 연결</Link>} />
    <AdminData>{(data) => {
      const projects = data?.source === "live" ? data.projects : [];
      const events = history(projects, channel?.[0])
        .filter(({ failed }) => query["누락"] !== "1" || failed);
      const stopped = collectionChannels.filter(([id]) => projects.some((project) => (project.collection ?? []).some((row) => row.channel === id && row.latest === "failure")));
      return <>
        {stopped.length > 0 && <div className="upcoming between"><span className="row"><Badge tone="warn">수집 안 됨</Badge> <span>{stopped.map(([, label]) => label).join(" · ")}</span></span>
          <Link className="text-link" href="/online-pulse/admin/status?누락=1">누락 기록만 보기</Link></div>}
        <p className="muted pulse-space">자료 갱신 · {formatDate(data?.uploadedAt, "time") || "확인할 수 없음"}</p>
        <p className="muted">다음 정기 수집: 시간 미정 · 회사 수집기의 예약 시각이 전달되지 않았습니다.</p>
        <div className="grid split pulse-space"><section className="card stack"><div className="between"><h2>{query["누락"] === "1" ? "수집 누락 기록" : "최근 수집 기록"}{channel && " · " + channel[1]}</h2>
          {(channel || query["누락"] === "1") && <Link className="text-link" href="/online-pulse/admin/status">전체 기록 보기</Link>}</div>
          {events.length ? <table className="table">
            <thead><tr><th>날짜</th><th>프로젝트 · 채널</th><th>내용</th><th>결과</th></tr></thead>
            <tbody>{events.map(({ date, channel, failed, reason, project, dataDate, inferred }) => <tr key={JSON.stringify([project.id, date, channel, failed])}>
              <td><strong>{formatDate(date)}</strong></td>
              <td>{project.name} · {collectionChannels.find(([id]) => id === channel)?.[1] ?? "채널"}</td>
              <td><span className="muted small">{formatDate(date, "time")} · {failed ? reason && !/[a-z]/i.test(reason) ? reason : "상세 실패 사유 없음" : weeklyChannel(channel) ? "주간 표본 확인" : "자료 갱신"}</span>
                {failed && <p className="small">자료일{inferred && dataDate ? " 추정" : ""} · {dataDate ? <Link className="text-link" href={missingCollectionHref(project.id, channel, dataDate)}>{formatDate(dataDate)} 자료 보기</Link> : "확인할 수 없습니다."}</p>}</td>
              <td><Badge tone={failed ? "warn" : "good"}>{failed ? "누락" : "완료"}</Badge></td>
            </tr>)}</tbody>
          </table> : <p className="muted">수집 기록이 없습니다.</p>}
        </section><section className="card stack"><h2>채널별 수집 주기</h2>
          <table className="table"><thead><tr><th>채널</th><th>주기</th></tr></thead>
            <tbody>{collectionChannels.map(([id, label]) => <tr key={id}><td><CollectionChannel channel={id} label={label} /></td>
              <td><Badge>{weeklyChannel(id) ? "주간 표본" : id === "instagram" ? "매일 표본 집계" : "매일 수집"}</Badge></td></tr>)}</tbody></table>
        </section></div>
      </>;
    }}</AdminData>
  </>;
}