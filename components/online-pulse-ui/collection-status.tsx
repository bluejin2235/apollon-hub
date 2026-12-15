import Link from "next/link";
import { projectPath } from "@/lib/online-pulse/tags";
import { Badge, Channel, formatDate, Missing } from "./base";
import type { PulseProjectDetail } from "@/lib/online-pulse/types";

export const collectionChannels = [
  ["naver", "네이버 검색 관심"], ["blog", "네이버 블로그"], ["news", "네이버 뉴스"],
  ["youtube", "유튜브"], ["instagram", "인스타그램"], ["facebook", "페이스북"], ["tiktok", "틱톡"],
] as const;

export const weeklyChannel = (channel: string) => channel === "facebook" || channel === "tiktok";

export function missingCollectionHref(id: string, channel: string, dataDate: string) {
  return projectPath(id) + "/empty?" + new URLSearchParams({ 채널: channel, 누락: dataDate, 끝: dataDate });
}

export function CollectionRows({ projects, channel }: { projects: PulseProjectDetail[]; channel: string }) {
  const records = projects.flatMap((project) => (project.collection ?? [])
    .filter((state) => state.channel === channel)
    .map((state) => {
      const failure = project.recentFailures?.find((item) => item.channel === channel &&
        Date.parse(item.date ?? project.lastFailedAt ?? "") === Date.parse(state.lastFailure ?? ""));
      const dataDate = failure?.dataDate && !failure.inferred ? failure.dataDate : state.lastFailureDataDate ?? failure?.dataDate;
      return { ...state, id: project.id, name: project.name, dataDate };
    }));
  if (!records.length) return <p><Missing /> {channel === "facebook" || channel === "tiktok" ? "주간 표본 기록이 아직 없습니다." : "해당 채널의 수집 기록이 들어오지 않았습니다."}</p>;
  return <>{records.map((record) => <div className="details stack" key={record.id}>
    <div className="between"><strong>{record.name}</strong>
      <Badge tone={record.latest === "failure" ? "warn" : "good"}>{record.latest === "failure" ? "최근 수집 실패" : "최근 수집 성공"}</Badge>
    </div>
    <p>마지막 성공 · {formatDate(record.lastSuccess, "time") || <><Missing /> 성공 기록 없음</>}</p>
    <p>마지막 실패 · {formatDate(record.lastFailure, "time") || <><Missing /> 실패 기록 없음</>}</p>
    {record.dataDate && <Link className="text-link" href={missingCollectionHref(record.id, channel, record.dataDate)}>{formatDate(record.dataDate)} 자료 보기</Link>}
  </div>)}</>;
}

export function CollectionChannel({ channel, label }: { channel: (typeof collectionChannels)[number][0]; label: string }) {
  return channel === "naver" || channel === "blog" || channel === "news" ? <>{label}</> : <Channel id={channel} />;
}
