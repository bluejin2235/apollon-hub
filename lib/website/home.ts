import { workTitleText } from "@/lib/website/work-title";

export type HomeCardLayout = "big" | "small";
export type HomeTargetType = "work" | "insight";

export type HomeContent = {
  type: "work" | "insight";
  title: { ko?: string; en?: string };
  slug: string;
  thumbnail: string | null;
  kind: string;
  meta: string;
};

export type HomeItem = {
  type: HomeTargetType;
  id: string;
  pinned: boolean;
  pin_sort: number | null;
  layout: HomeCardLayout;
  published_at: string | null;
  /** 홈에서만 숨김. items 에는 숨긴 것이 들어오지 않고 hidden 에 따로 온다 */
  home_hidden?: boolean;
  content: HomeContent;
};

export type HomeList = {
  items: HomeItem[];
  /** 홈에서 숨긴 것 */
  hidden: HomeItem[];
  unpublished: boolean;
};

export type HomeWrite = {
  type: HomeTargetType;
  id: string;
  pinned: boolean;
  pin_sort: number | null;
  layout: HomeCardLayout;
  home_hidden?: boolean;
};

/**
 * 홈 편성 카드 이름. 자동 피드(HomeContent)는 홈페이지가 워크 국문 제목을 골라서 준다.
 * 후보(HomeCandidate)에 국문 제목 칸이 오면 그 값을 먼저 쓴다(인사이트에는 그 칸이 없다).
 */
export function homeTitle(item: {
  title?: { ko?: string; en?: string } | null;
  search_title_ko?: string | null;
  slug?: string | null;
}) {
  return workTitleText(item.title, item.search_title_ko, item.slug || "");
}

export type HomeRow<T extends { layout: HomeCardLayout } = HomeItem> =
  | { kind: "big"; item: T }
  | { kind: "small"; items: T[]; orphan: boolean };

export function groupHomeRows<T extends { layout: HomeCardLayout }>(items: T[]): HomeRow<T>[] {
  const rows: HomeRow<T>[] = [];
  let i = 0;
  while (i < items.length) {
    const cur = items[i];
    if (cur.layout === "big") {
      rows.push({ kind: "big", item: cur });
      i += 1;
      continue;
    }
    const next = items[i + 1];
    if (next && next.layout === "small") {
      rows.push({ kind: "small", items: [cur, next], orphan: false });
      i += 2;
    } else {
      rows.push({ kind: "small", items: [cur], orphan: true });
      i += 1;
    }
  }
  return rows;
}

export function homeItemKey(item: Pick<HomeItem, "type" | "id">) {
  return `${item.type}:${item.id}`;
}

/** 예전 칸 고르기. 자동 피드에서는 쓰지 않는다. */
export type HomeLayout = "wide" | "grid";
export type HomeTargetTypeLegacy = "work" | "insight" | "page" | "custom";

export type HomeCandidate = {
  target_type: "work" | "insight";
  work_id: string | null;
  insight_id: string | null;
  title: { ko?: string; en?: string } | null;
  /** 워크 국문 제목 칸. 후보 API 가 아직 안 주면 undefined */
  search_title_ko?: string | null;
  slug: string;
  thumbnail: string | null;
  published_at: string | null;
  kind: string;
  meta: string;
};

export type HomeCandidateList = {
  items: HomeCandidate[];
};

export type HomeSlot = {
  id: string;
  sort: number;
  layout: HomeLayout;
  target_type: HomeTargetTypeLegacy;
  work_id: string | null;
  insight_id: string | null;
  page_key: string | null;
  custom_title: string | null;
  custom_subtitle: string | null;
  custom_image: string | null;
  custom_video: string | null;
  custom_href: string | null;
  status: "draft" | "published";
  content: HomeContent | null;
};

