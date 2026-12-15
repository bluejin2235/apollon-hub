import type { PulseProjectDetail } from "./types";

export const TRIAL_CHANNELS = ["naver", "youtube", "instagram"] as const;
export type TrialCounts = Partial<Record<(typeof TRIAL_CHANNELS)[number], number>>;
export type TagRequest = {
  tag: string;
  phase: "pending" | "checked" | "failed" | "enabling" | "enabled" | "deleting" | "deleted";
  requestedAt: string;
  checkedAt?: string;
  counts?: TrialCounts;
  revision: string;
};

export const tagName = (value: string) => value.trim().replace(/^#+/, "").normalize("NFC");
export const projectPath = (id: string) => "/online-pulse/projects/" + encodeURIComponent(id);
export const tagPath = (id: string, tag: string) => projectPath(id) + "/tags/@" + encodeURIComponent(tag);

export function projectTags(project: PulseProjectDetail) {
  return [...new Set([...(project.baselineTags ?? []), ...(project.workTags ?? [])].map(tagName).filter(Boolean))];
}

/** 앱 라우터가 클라이언트에 넘긴 경로 세그먼트는 인코딩되어 있을 수 있다. */
export function decodePathSegment(value: string) {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}
