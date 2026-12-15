import type { LocalizedText } from "@/lib/website/types";

/**
 * 워크 화면 제목 — 홈페이지(apollon-website) workDisplayTitle 과 같은 규칙 (11-26).
 * 국문 = 국문 제목 칸(search_title_ko, 앞뒤 공백 뺌)이 있으면 그 값, 비면 title.ko. 영문 = title.en.
 * 편집 화면의 제목 입력 칸은 이 함수를 쓰지 않고 title.ko · title.en 을 그대로 읽고 쓴다.
 */
export function workDisplayTitle(
  title: LocalizedText | null | undefined,
  searchTitleKo: string | null | undefined
): { ko: string; en: string } {
  const ko = searchTitleKo?.trim();
  return { ko: ko || title?.ko || "", en: title?.en ?? "" };
}

/** 한 줄로 보일 워크 이름 — 국문, 없으면 영문, 둘 다 없으면 fallback */
export function workTitleText(
  title: LocalizedText | null | undefined,
  searchTitleKo: string | null | undefined,
  fallback = ""
): string {
  const shown = workDisplayTitle(title, searchTitleKo);
  return shown.ko.trim() || shown.en.trim() || fallback;
}
