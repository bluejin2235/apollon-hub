"use client";

import Link from "next/link";
import { Badge, Missing, Title } from "@/components/online-pulse-ui/base";
import { usePulse } from "@/lib/online-pulse/client";

export default function PeoplePage() {
  const { file, source } = usePulse();
  return <>
    <Title title="사람" description="역할과 프로젝트 배정을 확인합니다." action={<Link className="btn alt" href="/online-pulse/admin/permissions">역할별 권한 보기</Link>} />
    <div className="grid pulse-two">
      <section className="card stack"><h2>역할</h2>
        <dl className="facts"><div><dt>허브 슈퍼관리자</dt><dd>관리자</dd></div><div><dt>허브 중간관리자와 멤버</dt><dd>열람자</dd></div></dl>
        <div className="details"><h3>초대 예정</h3><p><Missing /></p></div>
        <div><button type="button" className="btn" disabled>사람 초대 · 준비 중</button></div>
      </section>
      <section className="card stack"><div className="between"><h2>프로젝트와 기준어</h2>{source === "sample" && <Badge tone="tint">견본</Badge>}</div>
        {file?.projects.map(({ id, name }) => <div className="between rule" key={id}><strong>{name}</strong><Missing /></div>)}
        {!file?.projects.length && <p><Missing /></p>}
        {file?.baselineWords?.length ? file.baselineWords.map((word) => <div className="between rule" key={word}><strong>{word}</strong><Badge>비교 기준어</Badge></div>) : <div className="between rule"><strong>비교 기준어</strong><Missing /></div>}
        <Link className="text-link" href="/online-pulse/admin/project">프로젝트 설정 보기</Link>
        <div><button type="button" className="btn" disabled>프로젝트 배정 저장 · 준비 중</button></div>
      </section>
    </div>
  </>;
}
