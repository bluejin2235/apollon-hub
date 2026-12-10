"use client";

import Link from "next/link";
import { AdminData } from "@/components/online-pulse-ui/admin-data";
import { Badge, Channel, CHANNELS, Mark, Missing, Title, VALUE_KINDS } from "@/components/online-pulse-ui/base";

const descriptions = ["공식 검색 관심과 검색 결과", "공식 유튜브 영상과 반응", "공식 해시태그 집계", "사람이 확인한 상위 게시물", "사람이 확인한 상위 게시물"];

export default function ChannelsPage() {
  return <>
    <Title title="채널 연결" description="공식 연결과 직접 확인하는 주간 표본의 수집 경로를 봅니다." />
    <AdminData>{(data) => {
      const active = data?.projects.filter(({ status }) => status === "수집 중" || status === "곧 종료" || status === "준비");
      const instagram = active?.filter(({ channels }) => channels.includes("instagram"));
      return <>
        <div className="grid columns channel-cards">{CHANNELS.map(({ id }, index) => {
          const weekly = index >= 3;
          const used = active?.filter(({ channels }) => channels.some((channel) => channel === id));
          const failures = used?.filter(({ lastFailedAt, lastCollectedAt }) =>
            lastFailedAt && (!lastCollectedAt || Date.parse(lastFailedAt) > Date.parse(lastCollectedAt)));
          return <section className="card stack" key={id}>
            <div className="between"><Mark name={weekly ? "clock" : "logo"} />{weekly ? <Badge tone="weekly">{VALUE_KINDS[2]}</Badge> : <Missing />}</div>
            <h2><Channel id={id} /></h2><p>{descriptions[index]}</p>
            <dl className="facts"><div><dt>주기 <Badge tone="tint">견본</Badge></dt><dd>{weekly ? VALUE_KINDS[2] : index === 2 ? "매일 표본 집계" : "매일 수집"}</dd></div>
              <div><dt>최근 확인</dt><dd><Missing /></dd></div>
              {!weekly && <div><dt>쓰는 프로젝트</dt><dd>{used?.length ? used.map(({ name }) => name).join(", ") : data ? "없음" : <Missing />}</dd></div>}
            </dl>
            {!!failures?.length && <p><Badge tone="warn">최근 실패 프로젝트 {failures.length}개</Badge></p>}
            {(id === "youtube" || !!failures?.length) && <Link className="text-link" href="/online-pulse/admin/status">누락 기록 보기</Link>}
          </section>;
        })}</div>
        <div className="pulse-space notice"><Mark name="logo" /><div><strong>인스타그램은 표본 집계만 제공</strong>
          <p>인스타그램 표본 지수는 대표 배수 계산과 별도로 표시합니다.</p>
          <p>진행 프로젝트 {instagram ? `${instagram.length}개` : <Missing />} · 프로젝트별 태그 수 합계 {instagram && instagram.every((project) => project.tagCount !== null) ? `${instagram.reduce((total, project) => total + (project.tagCount ?? 0), 0)}개` : <Missing />}</p>
          <p>계정당 최근 7일 고유 태그는 30개까지입니다. 프로젝트별 사용량은 <Link className="text-link" href="/online-pulse/admin/project">프로젝트 설정</Link>에서 확인합니다.</p>
        </div></div>
      </>;
    }}</AdminData>
  </>;
}
