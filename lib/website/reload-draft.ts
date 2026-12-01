/**
 * 저장 뒤 다시 불러온 값(fresh)과 화면에 있는 값(prev)을 합친다 (12-01 자동 저장이 쓰는 글을 덮던 문제).
 * - 불러오기를 시작한 뒤에 고친 칸 → 화면 값을 둔다
 * - 화면에서 고쳤는데 서버 값은 그대로인 칸(아직 저장이 안 나간 칸) → 화면 값을 둔다
 * - 그 밖 → 서버 값
 * base 는 지난번에 서버에서 받은 값이다. 처음 불러올 때(prev·base 없음)는 서버 값 그대로.
 */
export function mergeReloadedDraft<T extends object>(
  prev: T | null,
  fresh: T,
  base: T | null,
  editedAt: ReadonlyMap<string, number>,
  startSeq: number
): T {
  if (!prev || !base) return fresh;
  const p = prev as Record<string, unknown>;
  const b = base as Record<string, unknown>;
  const f = fresh as Record<string, unknown>;
  const out: Record<string, unknown> = { ...f };
  for (const key of Object.keys(p)) {
    if (!(key in f)) continue;
    const seq = editedAt.get(key);
    if (seq != null && seq > startSeq) {
      out[key] = p[key];
      continue;
    }
    if (!same(p[key], b[key]) && same(f[key], b[key])) out[key] = p[key];
  }
  return out as T;
}

function same(a: unknown, b: unknown): boolean {
  return a === b || JSON.stringify(a) === JSON.stringify(b);
}
