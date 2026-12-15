/** 허브 설정 화면 메뉴 — 상단 얼굴 펼침 메뉴와 설정 왼쪽 메뉴가 같은 목록을 쓴다. */

export type SettingsKey =
  | "profile"
  | "myluna"
  | "notifications"
  | "security"
  | "integrations"
  | "loans"
  | "members"
  | "company"
  | "org"
  | "services"
  | "permissions"
  | "stats-access"
  | "stats-usage"
  | "luna"
  | "changelog";

export type SettingsItem = { key: SettingsKey; label: string; hint?: string };

/** 내 설정 6개 — 모든 직원 */
export const MY_SETTINGS: SettingsItem[] = [
  { key: "profile", label: "내 정보", hint: "사진·이름·직책·휴대폰" },
  { key: "myluna", label: "나의 루나" },
  { key: "notifications", label: "알림 설정" },
  { key: "security", label: "보안", hint: "비밀번호" },
  { key: "integrations", label: "연동", hint: "Notion" },
  { key: "loans", label: "내 대출 현황" }
];

/** 관리 — 슈퍼관리자만. 「구성원 관리」가 첫 화면. */
export const ADMIN_FIRST: SettingsItem = { key: "members", label: "구성원 관리", hint: "처음 화면" };

/** 그 밖의 관리 8개 (펼침) */
export const ADMIN_OTHERS: SettingsItem[] = [
  { key: "company", label: "회사 정보" },
  { key: "org", label: "조직도 관리" },
  { key: "services", label: "서비스 관리" },
  { key: "permissions", label: "서비스 권한" },
  { key: "stats-access", label: "접속 통계" },
  { key: "stats-usage", label: "사용 통계" },
  { key: "luna", label: "LUNA 관리" },
  { key: "changelog", label: "관리자 변경 기록" }
];

export const ADMIN_ONLY_KEYS: SettingsKey[] = ["members", ...ADMIN_OTHERS.map((item) => item.key)];

const ALL_KEYS = new Set<string>([...MY_SETTINGS.map((i) => i.key), ...ADMIN_ONLY_KEYS]);

/** 예전 주소(?tab=password 등)를 새 이름으로 바꾼다. */
const LEGACY: Record<string, SettingsKey> = {
  password: "security",
  team: "members",
  stats: "stats-access"
};

export function resolveSettingsKey(raw: string | null, isSuper: boolean): SettingsKey {
  const mapped = raw && LEGACY[raw] ? LEGACY[raw] : raw;
  if (mapped && ALL_KEYS.has(mapped)) {
    const key = mapped as SettingsKey;
    if (ADMIN_ONLY_KEYS.includes(key) && !isSuper) return "profile";
    return key;
  }
  return isSuper ? "members" : "profile";
}

export function settingsHref(key: SettingsKey): string {
  if (key === "members") return "/settings";
  if (key === "luna") return "/settings?menu=dashboard";
  return `/settings?tab=${key}`;
}

export function settingsLabel(key: SettingsKey): string {
  const all = [...MY_SETTINGS, ADMIN_FIRST, ...ADMIN_OTHERS];
  return all.find((item) => item.key === key)?.label ?? "설정";
}
