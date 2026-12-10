import Link from "next/link";
import { Badge, Icon, Mark, Title } from "@/components/online-pulse-ui/base";

const roles = [
  { name: "관리자", description: "사람과 측정 설정을 관리합니다.", actions: ["전체 프로젝트 열람", "프로젝트 설정과 태그 관리", "채널 연결과 알림 관리", "사람과 역할 관리"] },
  { name: "편집자", description: "배정받은 프로젝트를 운영합니다.", actions: ["배정 프로젝트 열람", "배정 프로젝트 설정과 태그 관리", "배정 프로젝트 리포트 열람"] },
  { name: "열람자", description: "배정받은 프로젝트의 값을 봅니다.", actions: ["배정 프로젝트 열람", "배정 프로젝트 리포트 열람"] }
];

export default function PermissionsPage() {
  return <>
    <Title title="권한" description="역할에 따라 할 수 있는 작업을 확인합니다." action={<Link className="btn alt" href="/online-pulse/admin/people">사람 보기</Link>} />
    <div className="grid columns">{roles.map(({ name, description, actions }, index) => <section className="card stack" key={name}>
      <div className="between"><Mark name="admin" tone={index === 0 ? "good" : undefined} /><Badge tone="tint">견본</Badge></div>
      <h2>{name}</h2><p className="muted">{description}</p>
      <ul className="pulse-rights">{actions.map((action) => <li key={action}><Icon name="check" />{action}</li>)}</ul>
    </section>)}</div>
    <div className="pulse-space notice"><Mark name="logo" /><div><strong>프로젝트 배정 · 준비 중</strong>
      <p>현재는 허브 슈퍼관리자가 관리 메뉴와 프로젝트 변경 요청을 사용할 수 있습니다. 중간관리자와 멤버는 프로젝트를 열람할 수 있습니다.</p>
    </div></div>
    <div className="actions pulse-space"><button type="button" className="btn" disabled>권한 저장 · 준비 중</button></div>
  </>;
}
