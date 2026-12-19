export async function fetchWithTimeout<T>(
  url: string,
  init: RequestInit,
  consume: (response: Response) => Promise<T>
): Promise<T> {
  const method = (init.method ?? "GET").toUpperCase();
  if (method !== "GET" && method !== "HEAD") return consume(await fetch(url, init));

  const controller = new AbortController();
  const callerSignal = init.signal;
  const abort = () => controller.abort();
  if (callerSignal?.aborted) abort();
  else callerSignal?.addEventListener("abort", abort, { once: true });

  let timedOut = false;
  const timer = setTimeout(() => {
    if (controller.signal.aborted) return;
    timedOut = true;
    abort();
  }, 15_000);

  try {
    const result = await consume(await fetch(url, { ...init, signal: controller.signal }));
    if (controller.signal.aborted) throw new DOMException("요청이 취소되었습니다.", "AbortError");
    return result;
  } catch (error) {
    if (timedOut) throw new Error("응답 시간이 초과되었습니다. 다시 시도해 주세요.");
    throw error;
  } finally {
    clearTimeout(timer);
    callerSignal?.removeEventListener("abort", abort);
  }
}

export function fetchReadJson<T>(url: string, init: RequestInit): Promise<T> {
  return fetchWithTimeout(url, init, async (response) => {
    if (!response.ok) throw new Error();
    return await response.json() as T;
  });
}
