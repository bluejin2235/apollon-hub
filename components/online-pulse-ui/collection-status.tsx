import { Badge, Channel, formatDate, Missing } from "./base";
import type { PulseProjectSummary } from "@/lib/online-pulse/types";

export const collectionChannels = [
  ["naver", "네이버 검색 관심"], ["blog", "네이버 블로그"], ["news", "네이버 뉴스"],
  ["youtube", "유튜브"], ["instagram", "인스타그램"], ["facebook", "페이스북"], ["tiktok", "틱톡"],
] as const;

export function CollectionRows({ projects, channel }: { projects: PulseProjectSummary[]; channel: string }) {
  const records = projects.flatMap((project) => (project.collection ?? [])
    .filter((state) => state.channel === channel)
    .map((state) => ({ ...state, id: project.id, name: project.name })));
  if (!records.length) return <p><Missing /> {channel === "facebook" || channel === "tiktok" ? "주간 표본 기록이 아직 없습니다." : "해당 채널의 수집 기록이 들어오지 않았습니다."}</p>;
  return <>{records.map((record) => <div className="details stack" key={record.id}>
    <div className="between"><strong>{record.name}</strong>
      <Badge tone={record.latest === "failure" ? "warn" : "good"}>{record.latest === "failure" ? "최근 수집 실패" : "최근 수집 성공"}</Badge>
    </div>
    <p>마지막 성공 · {formatDate(record.lastSuccess, "time") || <><Missing /> 성공 기록 없음</>}</p>
    <p>마지막 실패 · {formatDate(record.lastFailure, "time") || <><Missing /> 실패 기록 없음</>}</p>
  </div>)}</>;
}

export function CollectionChannel({ channel, label }: { channel: (typeof collectionChannels)[number][0]; label: string }) {
  return channel === "naver" || channel === "blog" || channel === "news" ? <>{label}</> : <Channel id={channel} />;
}
