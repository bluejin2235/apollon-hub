// 허브 공통 디자인 토큰 · 사무실 움직임 줄이기 · 진단서 새 창 (12-22)
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path) => readFileSync(new URL("../../" + path, import.meta.url), "utf8");

test("토큰 파일에 글자 · 간격 · 색 · 모서리 · 그림자가 있고 앱 맨 앞에서 불러온다", () => {
  const tokens = read("app/hub-tokens.css");
  for (const name of ["--font-2xs", "--font-md", "--space-4", "--color-ink", "--color-accent", "--color-danger", "--radius-md", "--shadow-sm"]) {
    assert.match(tokens, new RegExp(name + ":"), name);
  }
  assert.match(tokens, /--font-2xs: 11px;/);
  const layout = read("app/layout.tsx");
  assert.ok(layout.indexOf('"./hub-tokens.css"') < layout.indexOf('"./globals.css"'));
  assert.match(layout, /components\/hub-ui\/hub-ui\.css/);
  assert.match(read("app/leave/annual/leave-ui.css"), /\.lv\{--bg:var\(--color-bg\);[^}]*--accent:var\(--color-accent\)/);
});

test("연차대장 휴대폰 CSS 에 12px 보다 작은 글자 · 토큰 밖 글자 크기가 없다", () => {
  const css = read("app/leave/annual/leave-mobile.css");
  assert.doesNotMatch(css, /font-size:\s*\d/);
  assert.match(css, /\.lv \.bar\{[^}]*font-size:var\(--font-xs\)/);
  assert.doesNotMatch(css, /--font-2xs/); // 휴대폰 최소 12px (2. UI 디자인 12-22)
  // 종류 글자는 화면에서만 숨기고 낭독기에는 읽힌다 (display:none 아님)
  assert.match(css, /\.lv \.overview \.bar-kind\{position:absolute;width:1px;height:1px;[^}]*clip:rect\(0 0 0 0\)/);
  assert.doesNotMatch(css, /bar-kind\{display:none/);
  assert.match(read("components/leave-annual/views.tsx"), /\{it\.name\}<span className="bar-kind"> \{EVENT_LABEL\[it\.cls\]\}<\/span>/);
});

test("사무실 움직임 줄이기는 실제로 움직이는 부품을 모두 멈추고, 그림 넘김 · 종이 날리기도 멈춘다", () => {
  const css = read("components/office/office.css");
  const reduce = css.match(/@media \(prefers-reduced-motion: reduce\) \{([^}]*)\{/)[1];
  // 움직이는 규칙의 대상(선택자 맨 끝 클래스)이 모두 움직임 줄이기 목록에 있어야 한다.
  for (const cls of [...new Set([...css.matchAll(/\.(of-[\w-]+)\s*\{[^}]*(?:animation|transition):/g)].map((m) => m[1]))]) {
    assert.match(reduce, new RegExp("\\." + cls + "\\b"), cls + " 가 빠짐");
  }
  assert.doesNotMatch(reduce, /of-body/);
  const stage = read("components/office/office-stage.tsx");
  assert.match(stage, /prefers-reduced-motion: reduce/);
  assert.match(stage, /if \(reduceMotion \|\| \(!anyWalking && !anyWorking\)\) return;/);
  assert.match(stage, /if \(!from \|\| !to \|\| reduceMotion\) continue;/);
});

test("진단서는 주소를 받기 전에 빈 창을 먼저 연다 (팝업 차단 방지), window.open(url) 직접 호출은 없다", () => {
  const helper = read("components/leave-annual/open-url.ts");
  assert.ok(helper.indexOf('window.open("", "_blank")') < helper.indexOf("await load()"));
  assert.match(helper, /window\.location\.assign\(url\)/);
  assert.match(helper, /tab\?\.close\(\)/);
  for (const file of ["components/leave-annual/ledger-tabs.tsx", "components/leave-annual/staff-drawer.tsx"]) {
    const source = read(file);
    assert.doesNotMatch(source, /window\.open\(url/);
    assert.match(source, /await openFetchedUrl\(/);
  }
});

test("숫자 덩어리는 중간에서 줄이 안 바뀌고, 새 부품은 합의 모서리 · 그림자 값 (2. UI 디자인 12-23)", () => {
  const ui = read("components/leave-annual/ledger-ui.tsx");
  assert.match(ui, /<span className="nowrap">사용 \{used\.toFixed\(2\)\}<\/span> · <span className="nowrap">남음 /);
  assert.match(read("app/leave/annual/leave-ui.css"), /\.lv \.nowrap\{white-space:nowrap\}/);
  const hub = read("components/hub-ui/hub-ui.css");
  assert.match(hub, /\.hub-section \{[^}]*border-radius: var\(--radius-sm\);[^}]*box-shadow: none;/);
  assert.match(hub, /\.hub-badge \{[^}]*border-radius: var\(--radius-xs\);/);
  assert.match(read("app/hub-tokens.css"), /--radius-xs: 4px;/);
});
test("2단계: 하단 탭 5개 · 12px, 「오늘」 12px, PC 표 음수 빨강, 종류 모양, 카드 그림자, 사무실 잘림 (2. UI 디자인 12-23)", () => {
  const nav = read("components/portal/MobileSubNav.tsx");
  assert.match(nav, /const MAX_TABS = 5;/);
  assert.match(nav, /fontSize: 12/);
  assert.doesNotMatch(nav, /fontSize: 10/);
  assert.match(nav, /aria-expanded=\{moreOpen\}/);
  assert.match(nav, /boxShadow: "var\(--shadow-float\)"/);
  // 공휴일 이름: 휴대폰은 칸 안 글자를 낭독기용으로만, 달력 아래 한 줄 · 팝업 맨 위 (§6). PC 는 그대로
  const mobile = read("app/leave/annual/leave-mobile.css");
  assert.match(mobile, /\.lv \.day \.holiday-name\{position:absolute;width:1px/);
  assert.match(mobile, /\.lv \.holiday-month\{display:block/);
  assert.match(read("app/leave/annual/leave-ui.css"), /\.lv \.holiday-month,\.lv \.calendar-holiday-note\{display:none\}/);
  const base = read("components/leave-annual/base.tsx");
  assert.match(base, /className="small holiday-name"/);
  assert.match(base, /이 달 공휴일 · /);
  assert.match(read("app/leave/annual/leave-mobile.css"), /\.lv \.overview \.bar\.first:not\(\.last\) \.bar-label\{display:block;overflow:visible;white-space:nowrap/);
  const ui = read("app/leave/annual/leave-ui.css");
  assert.match(ui, /\.lv \.today-tag\{font-size:var\(--font-xs\)/);
  assert.match(ui, /--radius:var\(--radius-sm\);--shadow:none\}/);
  for (const kind of ["sick", "congrats", "birthday_half", "birthday", "off", "other", "afternoon"]) {
    assert.match(ui, new RegExp("\\.lv :is\\(\\.bar,\\.event\\)\\." + kind + " \\.dot\\{"), kind);
  }
  assert.match(read("components/leave-annual/views.tsx"), /key === "remaining" \? <Num value=\{row\.remaining\}>/);
  assert.match(read("app/hub-tokens.css"), /--shadow-float:/);
  const office = read("components/office/office.css");
  assert.doesNotMatch(office, /width: 100vw/);
});
