import Link from "next/link";
import { Fragment } from "react";
import { MobileSubNav, type SubNavItem } from "@/components/portal/MobileSubNav";
import { AdminMobileSelect } from "@/components/online-pulse-ui/admin-mobile-select";
import type { ReactNode } from "react";
import type { PulseDataSource, PulseRole } from "@/lib/online-pulse/types";

const paths = {
  logo: "M3 18h18M4 15l5-6 4 3 7-8",
  home: "M4 10 12 4l8 6v10H4z M9 20v-6h6v6",
  projects: "M3 7h7l2 2h9v11H3z",
  compare: "M4 18h16M7 15V9m5 6V5m5 10v-4",
  admin: "M4 6h16M4 12h16M4 18h16M8 4v4m8 2v4m-6 2v4",
  calendar: "M4 6h16v14H4zM8 3v6m8-6v6M4 11h16",
  warning: "M12 4 3 20h18L12 4Zm0 6v4m0 3h.01",
  clock: "M12 7v5l3 2m5-2a8 8 0 1 1-16 0 8 8 0 1 1 16 0",
  check: "m5 12 4 4L19 6"
};

type IconName = keyof typeof paths;
export function Icon({ name }: { name: IconName }) {
  return (
    <svg className="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={paths[name]} />
    </svg>
  );
}

export function Mark({ name, tone }: { name: IconName; tone?: "good" | "warn" }) {
  return <span className={tone ? `mark ${tone}` : "mark"}><Icon name={name} /></span>;
}

export function Badge({ children, tone }: { children: ReactNode; tone?: "good" | "warn" | "tint" | "weekly" }) {
  return <span className={tone ? `badge ${tone}` : "badge"}>{children}</span>;
}

export function Missing() {
  return <Badge tone="warn">수집 안 됨</Badge>;
}

export function SampleBadge({ source }: { source: PulseDataSource }) {
  return source === "sample" ? <Badge tone="tint">견본</Badge> : null;
}

export const VALUE_KINDS = ["불러온 값", "매일 쌓은 값", "주간 표본"] as const;
export function ValueLegend() {
  return (
    <div className="pulse-legend" aria-label="값 범례">
      <Badge tone="tint">{VALUE_KINDS[0]}</Badge>
      <Badge>{VALUE_KINDS[1]}</Badge>
      <Badge tone="weekly">{VALUE_KINDS[2]}</Badge>
      <Missing />
      <span className="muted small">하루 기준 · 0시부터 다음 날 0시까지 · 한국 시간</span>
    </div>
  );
}

export const CHANNELS = [
  { id: "naver", label: "네이버" },
  { id: "youtube", label: "유튜브" },
  { id: "instagram", label: "인스타그램" },
  { id: "facebook", label: "페이스북" },
  { id: "tiktok", label: "틱톡" }
] as const;

export function Channel({ id }: { id: (typeof CHANNELS)[number]["id"] }) {
  const index = CHANNELS.findIndex((channel) => channel.id === id);
  return <span className="channel"><i className={`channel-dot channel-${index}`} aria-hidden="true" />{CHANNELS[index].label}</span>;
}

const calendarDate = new Intl.DateTimeFormat("ko-KR", { dateStyle: "full", timeZone: "Asia/Seoul" });
const day = new Intl.DateTimeFormat("ko-KR", { dateStyle: "long", timeZone: "Asia/Seoul" });
const time = new Intl.DateTimeFormat("ko-KR", { dateStyle: "long", timeStyle: "short", timeZone: "Asia/Seoul" });

export function formatDate(value: string | null | undefined, style: "day" | "time" | "calendar" = "day") {
  if (!value) return "";
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "";
  return (style === "calendar" ? calendarDate : style === "time" && !/^\d{4}-\d{2}-\d{2}$/.test(value) ? time : day).format(date);
}

export function Title({ title, description, action }: { title: string; description?: ReactNode; action?: ReactNode }) {
  return (
    <div className="title">
      <div><h1>{title}</h1>{description ? <p className="muted">{description}</p> : null}</div>
      {action}
    </div>
  );
}

export const PROJECT_METRIC_TABS = [
  ["summary", "요약"], ["interest", "관심"], ["reviews", "후기"], ["reactions", "반응"]
] as const;

export function ProjectTabs({ screen, href, gap }: {
  screen: (typeof PROJECT_METRIC_TABS)[number][0] | "empty" | "tags";
  href: (page: string, day?: string) => string;
  gap?: string;
}) {
  const mobileOnly = screen === "empty" || screen === "tags";
  return (
    <nav className={mobileOnly ? "history-tabs pulse-project-tabs pulse-mobile-tabs" : "history-tabs pulse-project-tabs"} aria-label="태그 지표">
      {PROJECT_METRIC_TABS.map(([id, label]) => <Link key={id} href={href(id)} aria-current={screen === id ? "page" : undefined}>{label}</Link>)}
      <Link className="pulse-mobile-tab" href={href("empty", gap)} aria-current={screen === "empty" ? "page" : undefined}>빈 값</Link>
      <Link className="pulse-mobile-tab" href={href("")} aria-current={screen === "tags" ? "page" : undefined}>태그</Link>
    </nav>
  );
}

const ROOT = "/online-pulse";
const PROJECT_TITLES: Record<string, string> = {
  new: "태그 추가",
  pending: "태그 수집 대기",
  clock: "M12 7v5l3 2m5-2a8 8 0 1 1-16 0 8 8 0 1 1 16 0",
  check: "태그 수집 확인",
  enable: "태그 켜기 확인",
  delete: "태그 삭제 확인",
  summary: "태그 요약",
  interest: "관심",
  reviews: "후기",
  reactions: "반응",
  empty: "빈 값"
};

const NAV = [
  { href: ROOT, label: "홈", icon: "home" },
  { href: `${ROOT}/projects`, label: "프로젝트", icon: "projects" },
  { href: `${ROOT}/compare`, label: "비교", icon: "compare" },
  { href: `${ROOT}/admin`, label: "관리", icon: "admin" }
] as const;

const ADMIN_NAV = [
  ["status", "수집 상태"], ["channels", "채널 연결"], ["project", "프로젝트 설정"],
  ["report", "리포트"], ["alerts", "알림"], ["people", "사람"], ["permissions", "권한"]
] as const;

export function Shell({ pathname, role, today, children }: { pathname: string; role: PulseRole; today?: string; children: ReactNode }) {
  const nav: { href: string; label: string; icon: (typeof NAV)[number]["icon"] }[] = NAV.filter((item) => item.icon !== "admin" || role === "admin");
  if (role !== "admin") nav.push({ href: "/online-pulse/admin/report", label: "리포트", icon: "projects" });
  const active = nav.find((item) => pathname === item.href || (item.href !== ROOT && pathname.startsWith(item.href + "/")));
  const mobileItems: SubNavItem[] = nav.map((item) => ({
    href: item.icon === "admin" ? item.href + "/status" : item.href,
    label: item.label,
    icon: <Icon name={item.icon} />,
    isActive: () => active === item
  }));
  const adminLinks = active?.icon === "admin" && role === "admin" ? ADMIN_NAV.map(([id, label]) => {
    const href = active.href + "/" + id;
    return <Link key={id} href={href} className={pathname === href ? "active" : undefined}
      aria-current={pathname === href ? "page" : undefined}>{label}</Link>;
  }) : null;
  const segments = pathname.split("/");
  const projectTitle = active?.icon === "projects" && segments.length > 4 ? PROJECT_TITLES[segments.at(-1) ?? ""] : undefined;
  const title = pathname === `${ROOT}/projects` ? "프로젝트 목록" : projectTitle ?? (active?.icon === "admin" ? ADMIN_NAV.find(([id]) => id === segments[3])?.[1] : undefined) ?? active?.label;
  return (
    <>
      <div className="pv">
        <div className="shell">
          <aside className="side">
            <Link className="brand" href={ROOT}><Mark name="logo" /><strong>아폴론이머시브웍스</strong></Link>
            <p className="navlabel small muted">측2</p>
            <nav className="nav" aria-label="측2 메뉴">
              {nav.map((item) => (
                <Fragment key={item.href}>
                  <Link href={item.icon === "admin" ? item.href + "/status" : item.href} className={item === active ? "active" : undefined}
                    aria-current={item === active && item.icon !== "admin" ? "page" : undefined}>
                    <Icon name={item.icon} />{item.label}
                  </Link>
                  {item === active && adminLinks && <div className="pulse-sub">{adminLinks}</div>}
                </Fragment>
              ))}
            </nav>
            <div className="profile"><strong>{role === "admin" ? "운영 담당" : "열람자"}</strong></div>
          </aside>
          <div>
            <header className="top">
              <div><span className="muted">측2</span><b>{title}</b></div>
              <div className="row"><span className="row muted small"><Icon name="calendar" />{today ? "자료 기준 " + formatDate(today, "calendar") : "자료 기준일 없음"}</span></div>
            </header>
            <main className="content">
              {adminLinks && active ? (
                <AdminMobileSelect
                  label={active.label}
                  current={ADMIN_NAV.map(([id]) => active.href + "/" + id).find((href) => href === pathname) ?? active.href + "/status"}
                  items={ADMIN_NAV.map(([id, text]) => [active.href + "/" + id, text] as [string, string])}
                />
              ) : null}
              {children}
            </main>
          </div>
        </div>
      </div>
      <MobileSubNav items={mobileItems} />
    </>
  );
}
