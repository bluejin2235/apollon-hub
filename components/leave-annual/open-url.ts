/**
 * 서버에서 받은 주소(진단서 등)를 새 창으로 연다 — 팝업 차단에 걸리지 않게.
 * 브라우저는 클릭 순간에 연 창만 허용하므로, 주소를 받기(await) 전에 빈 창을 먼저 열고 받은 뒤 그 창으로 보낸다.
 * 빈 창을 못 열면(차단 · 카톡/인스타 앱 안 브라우저) 지금 창에서 연다. 주소를 못 받으면 빈 창을 닫고 오류를 그대로 던진다.
 * 반드시 클릭 처리 함수 안에서, 다른 await 보다 먼저 부른다.
 */
export async function openFetchedUrl(load: () => Promise<string>): Promise<void> {
  const tab = typeof window === "undefined" ? null : window.open("", "_blank");
  if (tab) tab.opener = null;
  try {
    const url = await load();
    if (tab && !tab.closed) tab.location.href = url;
    else window.location.assign(url);
  } catch (error) {
    tab?.close();
    throw error;
  }
}
