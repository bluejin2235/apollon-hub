export type LocalizedText = { ko?: string; en?: string };

/** 칸 글(text-split · text-triple) body. 전폭 글은 { ko, en } 을 유지한다. */
export type BodyColumn = { ko?: string; en?: string };
export type ColumnsBody = { columns: BodyColumn[] };
export type BlockBodyJson = LocalizedText | ColumnsBody;

export type WorkSiteVisibility = "draft" | "live" | "hidden";

export type CheckWorks = {
  id: string;
  slug: string;
  title_ko: string | null;
  status: "draft" | "published";
  missing_summary_en: boolean;
  missing_key_alt: boolean;
  no_sections: boolean;
  missing_image_alt: boolean;
  ai_unconfirmed: boolean;
  no_key_image: boolean;
  key_image_size_unknown: boolean;
  key_image_not_16_9: boolean;
  not_16_9: boolean;
  key_image_too_small: boolean;
  /** check_works 뷰에 없으면 에디터에서 card_image 로 계산한다 */
  no_card_image?: boolean;
  body_image_too_small: boolean;
  empty_blocks: boolean;
  no_small_loop: boolean;
  faq_on_but_empty: boolean;
  too_many_anchors: boolean;
  no_tags: boolean;
  no_related: boolean;
  no_internal_folder: boolean;
  duplicate_captions: boolean;
  duplicate_alts: boolean;
  image_count: number;
  caption_count: number;
  duplicate_caption_count?: number;
  duplicate_alt_count?: number;
  empty_block_count?: number;
  body_image_too_small_count?: number;
  not_16_9_count?: number;
};

export type WorkListItem = {
  id: string;
  slug: string;
  title: LocalizedText | null;
  /** 국문 제목 칸. 화면 이름은 workDisplayTitle 로 고른다. 목록 API 가 아직 안 주면 undefined */
  search_title_ko?: string | null;
  status: "draft" | "published";
  category_id: string;
  work_categories_map?: Array<{ category_id: string; sort: number }> | null;
  year: string | null;
  open_month: number;
  view_count: number;
  published_at: string | null;
  key_image: string | null;
  is_featured: boolean;
  show_faq: boolean;
  updated_at: string;
  updated_by_id?: string | null;
  updated_by_name?: string | null;
  counts: {
    sections: number;
    images: number;
    faqs: number;
    tags: number;
    related: number;
  };
  check: CheckWorks | null;
  /** content_published 기준. works.status 와 다를 수 있습니다 */
  site_visibility: WorkSiteVisibility;
  published_version: number | null;
  is_hidden: boolean;
  /** 편성 순서. 작을수록 앞 */
  sort?: number | null;
  layout?: "big" | "small";
  pinned?: boolean;
  home_hidden?: boolean;
};

export type WorkListData = {
  items: WorkListItem[];
  total: number;
  page: number;
  limit: number;
};

export type CheckInsights = {
  id: string;
  slug: string;
  title_ko: string | null;
  status: "draft" | "published";
  missing_summary_en: boolean;
  missing_key_alt: boolean;
  no_key_image: boolean;
  key_image_size_unknown: boolean;
  key_image_too_small: boolean;
  no_blocks: boolean;
  missing_body_en: boolean;
  missing_qa_en: boolean;
  empty_blocks: number | boolean;
  missing_image_alt: boolean;
  ai_unconfirmed: boolean;
  body_image_too_small: boolean;
  faq_on_but_empty: boolean;
  no_tags: boolean;
  no_related: boolean;
  stale_draft: boolean;
  image_count: number;
};

export type InsightListItem = {
  id: string;
  slug: string;
  title: LocalizedText | null;
  status: "draft" | "published";
  category_id: string;
  year: string | null;
  view_count: number;
  published_at: string | null;
  key_image: string | null;
  key_image_width: number | null;
  key_image_height: number | null;
  key_image_ratio?: string | null;
  show_faq: boolean;
  updated_at: string;
  updated_by_id?: string | null;
  updated_by_name?: string | null;
  counts: {
    blocks: number;
    images: number;
    tags: number;
    related: number;
  };
  check: CheckInsights | null;
  site_visibility?: WorkSiteVisibility;
  published_version?: number | null;
  is_hidden?: boolean;
  /** 편성 순서. 작을수록 앞 */
  sort?: number | null;
  pinned?: boolean;
  home_hidden?: boolean;
};

export type InsightListData = {
  items: InsightListItem[];
  total: number;
  page: number;
  limit: number;
};

export type WebsiteCategory = {
  id: string;
  label: LocalizedText;
  sort?: number;
};

export type WebsiteTag = {
  id: string;
  label: LocalizedText;
};

export type WebsiteMeta = {
  workCategories: WebsiteCategory[];
  insightCategories: WebsiteCategory[];
  tags: WebsiteTag[];
};

export type UploadNotice = {
  kind: string;
  severity: "high" | "info" | string;
  title: string;
  lines: string[];
  how: string[];
};

export type ApiOk<T> = { ok: true; data: T; status: number; notice?: UploadNotice };
export type ApiErr = { ok: false; error: string; details?: unknown; status: number };
export type ApiResult<T> = ApiOk<T> | ApiErr;
