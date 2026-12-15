import type { PulseChannel } from "./types";

const ID_RE = /^[A-Za-z0-9가-힣_-]{1,40}$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const CHANNELS: PulseChannel[] = ["instagram", "naver", "youtube"];

export function isIsoDate(s: unknown): s is string {
  if (typeof s !== "string" || !DATE_RE.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

export type CreateProjectInput = {
  id: string;
  name: string;
  openDate: string;
  collectStart: string;
  collectEnd: string;
  baselineTags: string[];
  workTags: string[];
  keywords: string[];
  channels: PulseChannel[];
  adminEmails: string[];
  notify: { endWarnDays: number };
};

function cleanTags(v: unknown): string[] {
  if (!Array.isArray(v)) return [];
  const out: string[] = [];
  for (const t of v) {
    const s = String(t ?? "").trim().replace(/^#+/, "");
    if (s && s.length <= 40 && !out.includes(s)) out.push(s);
  }
  return out.slice(0, 30);
}

export function parseCreateProject(
  body: Record<string, unknown>,
  fallbackEmail: string | null,
  takenIds: Set<string>
): { ok: true; value: CreateProjectInput } | { ok: false; error: string } {
  const name = String(body.name ?? "").trim();
  if (!name || name.length > 60) return { ok: false, error: "프로젝트 이름이 필요합니다 (60자 이내)." };
  let id = String(body.id ?? "").trim();
  if (!id) id = name.replace(/\s+/g, "");
  if (!ID_RE.test(id)) return { ok: false, error: "프로젝트 식별자에는 글자, 숫자, 밑줄, 붙임표만 쓸 수 있습니다." };
  if (takenIds.has(id)) return { ok: false, error: "같은 식별자의 프로젝트가 이미 있습니다." };
  const { openDate, collectStart, collectEnd } = body;
  if (!isIsoDate(openDate) || !isIsoDate(collectStart) || !isIsoDate(collectEnd)) {
    return { ok: false, error: "오픈일 · 수집 시작 · 수집 끝을 모두 정해야 합니다 (기본값 없음)." };
  }
  if (collectEnd <= collectStart) return { ok: false, error: "수집 끝은 수집 시작보다 뒤여야 합니다." };
  const channels = (Array.isArray(body.channels) ? body.channels : []).filter((c): c is PulseChannel =>
    CHANNELS.includes(c as PulseChannel)
  );
  if (channels.length === 0) return { ok: false, error: "채널을 하나 이상 고르세요 (인스타·네이버·유튜브)." };
  const baselineTags = cleanTags(body.baselineTags);
  const workTags = cleanTags(body.workTags);
  if (channels.includes("instagram") && baselineTags.length + workTags.length === 0) {
    return { ok: false, error: "인스타를 고르면 태그가 하나는 있어야 합니다." };
  }
  const adminEmails = (Array.isArray(body.adminEmails) ? body.adminEmails : [])
    .map((e) => String(e ?? "").trim().toLowerCase())
    .filter((e) => EMAIL_RE.test(e));
  if (adminEmails.length === 0 && fallbackEmail) adminEmails.push(fallbackEmail.toLowerCase());
  if (adminEmails.length === 0) return { ok: false, error: "관리자 회사 메일이 하나 이상 필요합니다." };
  const keywords = cleanTags(body.keywords);
  return {
    ok: true,
    value: {
      id,
      name,
      openDate,
      collectStart,
      collectEnd,
      baselineTags,
      workTags,
      keywords,
      channels,
      adminEmails: adminEmails.slice(0, 10),
      notify: { endWarnDays: 14 }
    }
  };
}
