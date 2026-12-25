// 조직도 패널 · 프로필 메뉴는 <header> 안에서 열린다. 화면별 CSS 가 「header 안의 모든 button」을 고치면
// 조직도 줄이 가운데로 몰린다 (12-25 실서버 /projects). 그런 규칙은 패널을 빼야 한다.
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { test } from "node:test";

const root = dirname(dirname(dirname(fileURLToPath(import.meta.url))));
const walk = (dir) => readdirSync(join(root, dir), { withFileTypes: true }).flatMap((entry) =>
  entry.isDirectory() ? (entry.name === "node_modules" || entry.name.startsWith(".") ? [] : walk(join(dir, entry.name)))
    : entry.name.endsWith(".css") ? [join(dir, entry.name)] : []);

test("header 안의 버튼 · 링크를 통째로 바꾸는 CSS 규칙은 조직도 패널(aside) · 메뉴 · 팝업을 뺀다", () => {
  const offenders = [];
  for (const file of ["app", "components"].flatMap(walk)) {
    const css = readFileSync(join(root, file), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
    for (const [, selectors] of css.matchAll(/([^{}]+)\{[^{}]*\}/g)) {
      const selector = selectors.trim();
      if (!/(^|[\s>])header\s+:is\([^)]*\bbutton\b[^)]*\)|(^|[\s>])header\s+button\b/.test(selector)) continue;
      if (!selector.includes(":not(aside *")) offenders.push(file + " :: " + selector);
    }
  }
  assert.deepEqual(offenders, []);
});

test("조직도 줄 버튼은 왼쪽 정렬 · 가로 꽉 참 클래스를 유지한다", () => {
  const source = readFileSync(join(root, "components", "org", "org-panel.tsx"), "utf8");
  const rows = source.split("\n").filter((line) => line.includes("flex w-full items-center"));
  assert.ok(rows.length >= 3);
  for (const row of rows) assert.ok(row.includes("text-left"), row);
});
