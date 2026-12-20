// 시각 시안 세 가지. 같은 HTML에 CSS 변수와 몇 가지 배치 규칙만 바꿔 입힌다.
// a 보고서형, b 신문 지면형, c 데이터 저널리즘형

export type ThemeId = 'a' | 'b' | 'c';

export const THEMES: Record<ThemeId, { name: string; vars: string; extra: string }> = {
  a: {
    name: '보고서형',
    vars: `
  --bg: #ffffff; --ink: #1a1d21; --ink-2: #3b434c; --muted: #636b74;
  --rule: #d5dadf; --rule-strong: #1a1d21; --accent: #1f4d8c;
  --line-muted: #b8bfc7; --bar-muted: #b8bfc7; --bar-prev: #e3e6e9; --head-bg: #eef1f4;
  --font-body: "Pretendard", "Apple SD Gothic Neo", "Malgun Gothic", "Noto Sans KR", system-ui, sans-serif;
  --font-head: var(--font-body);
  --measure: 760px;`,
    extra: `
@media (min-width: 760px) {
  .card { display: grid; grid-template-columns: minmax(0, 1fr) 300px; column-gap: 24px; }
  .card .mini { grid-column: 2; grid-row: 1 / span 4; align-self: start; margin-top: 4px; }
}`,
  },
  b: {
    name: '신문 1면형',
    vars: `
  --bg: #ffffff; --ink: #111111; --ink-2: #333333; --muted: #5f5f5f;
  --rule: #c9c9c9; --rule-strong: #111111; --accent: #a61e1b;
  --line-muted: #b5b5b5; --bar-muted: #9a9a9a; --bar-prev: #dddddd; --head-bg: #ececec;
  --font-body: "Pretendard", "Apple SD Gothic Neo", "Malgun Gothic", "Noto Sans KR", system-ui, sans-serif;
  --font-head: "Noto Serif KR", "Nanum Myeongjo", "AppleMyungjo", "Batang", serif;
  --measure: 1120px;`,
    extra: `
.site-head { border-bottom: 3px double var(--rule-strong); }
.site-title { font-size: 1.3rem; letter-spacing: -0.01em; }
h1 { font-size: 1.5rem; }
.front .card { border-top: 1px solid var(--rule); padding: 10px 0 12px; }
.front .lead { border-top: 2px solid var(--rule-strong); padding: 12px 0 18px; }
.front .lead h2 { font-size: 1.6rem; line-height: 1.25; margin: 0 0 0.35em; }
.front .lead .body { color: var(--ink); }
.lead-chart { margin: 8px 0 10px; }
.lead-chart svg { width: 100%; height: auto; display: block; }
.front .brief h2 { font-size: 1.02rem; line-height: 1.4; margin: 0 0 0.15em; }
.front .brief .dek { margin: 0; color: var(--ink-2); font-size: 0.9rem; display: -webkit-box; -webkit-line-clamp: 1; -webkit-box-orient: vertical; overflow: hidden; }
.front .brief .key { margin: 0.15em 0 0; font-size: 0.88rem; font-weight: 700; color: var(--ink); font-variant-numeric: tabular-nums; }
.front .brief .src { font-size: 0.78rem; }
@media (min-width: 900px) {
  .front { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); column-gap: 32px; }
  .front .lead { grid-column: 1 / -1; display: grid; grid-template-columns: minmax(0, 1fr) 520px; column-gap: 32px; }
  .front .lead .lead-chart { grid-column: 2; grid-row: 1 / span 4; margin-top: 0; }
  .front .lead h2 { font-size: 2rem; }
  .front .brief:not(:nth-child(3n+2)) { border-left: 1px solid var(--rule); padding-left: 16px; margin-left: -16px; }
}`,
  },
  c: {
    name: '데이터 저널리즘형',
    vars: `
  --bg: #ffffff; --ink: #1c2126; --ink-2: #3a424b; --muted: #5d6670;
  --rule: #dfe3e7; --rule-strong: #1c2126; --accent: #00708c;
  --line-muted: #c3c9cf; --bar-muted: #c3c9cf; --bar-prev: #e6e9ec; --head-bg: #edf1f3;
  --font-body: "Pretendard", "Apple SD Gothic Neo", "Malgun Gothic", "Noto Sans KR", system-ui, sans-serif;
  --font-head: var(--font-body);
  --measure: 1060px;`,
    extra: `
.shape-legend { font-size: 0.8rem; line-height: 1.5; color: var(--muted); margin: 6px 0 10px; }
.cards.grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 16px 12px; }
.cards.grid .card { border-top: 0; padding: 0; }
.tile-link { display: block; text-decoration: none; color: var(--ink); }
.thumb { display: block; border-top: 1px solid var(--rule-strong); padding-top: 6px; }
.thumb svg { width: 100%; height: auto; display: block; }
.thumb-svg { font-size: 11px; }
.tile h2 { font-size: 0.92rem; line-height: 1.35; margin: 6px 0 2px; }
.tile-link:hover h2 { text-decoration: underline; }
.tile .src { font-size: 0.74rem; line-height: 1.4; }
@media (min-width: 720px) { .cards.grid { grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 28px 24px; } }
@media (min-width: 1000px) { .cards.grid { grid-template-columns: repeat(4, minmax(0, 1fr)); } }
.detail-figure svg { max-width: 100%; }`,
  },
};

export function themeCss(id: ThemeId): string {
  const t = THEMES[id];
  return `/* 시안 ${id}: ${t.name} */
:root {${t.vars}
}
${BASE_CSS}
${t.extra}
`;
}

const BASE_CSS = `
*, *::before, *::after { box-sizing: border-box; }
html { -webkit-text-size-adjust: 100%; }
body { margin: 0; background: var(--bg); color: var(--ink); font-family: var(--font-body); font-size: 16px; line-height: 1.65; word-break: keep-all; overflow-wrap: anywhere; }
a { color: var(--accent); text-underline-offset: 2px; }
a:focus-visible, button:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
h1, h2, h3, .site-title { font-family: var(--font-head); line-height: 1.3; color: var(--ink); }
h2 { font-size: 1.2rem; margin: 1.6em 0 0.5em; }
h3 { font-size: 1rem; margin: 1.2em 0 0.3em; }
p { margin: 0.4em 0 0.8em; }
.wrap { max-width: var(--measure); margin: 0 auto; padding: 0 16px; }
.skip { position: absolute; left: -9999px; }
.skip:focus { left: 16px; top: 8px; background: var(--bg); padding: 4px 8px; }

.example-band { border-bottom: 1px solid var(--rule-strong); background: var(--head-bg); font-size: 0.82rem; }
.example-band p { margin: 0; padding: 4px 0; }

.site-head { border-bottom: 1px solid var(--rule-strong); }
.site-head .wrap { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 0 14px; padding-top: 4px; padding-bottom: 4px; }
.site-title { font-size: 1.05rem; font-weight: 700; margin: 0; }
.site-title a { color: inherit; text-decoration: none; }
.site-nav { display: flex; flex-wrap: wrap; gap: 0 12px; font-size: 0.88rem; }
.site-nav a { text-decoration: none; display: inline-block; min-height: 44px; line-height: 44px; }
.site-nav a[aria-current="page"] { color: var(--ink); font-weight: 700; text-decoration: underline; text-decoration-thickness: 2px; }

.status { border-top: 1px solid var(--rule); font-size: 0.86rem; color: var(--ink-2); line-height: 1.55; margin: 0; }
.status summary { color: var(--ink-2); padding: 8px 0; min-height: 0; }
.status p { margin: 0.2em 0 0.5em; }
.status .notice { color: var(--ink); font-weight: 600; }
h1 { font-size: 1.35rem; margin: 0.5em 0 0.2em; }
.intro { color: var(--ink-2); font-size: 0.92rem; line-height: 1.55; margin: 0 0 6px; }

.filters { display: flex; flex-wrap: wrap; gap: 0 16px; border-bottom: 1px solid var(--rule); margin: 0 0 4px; }
.filters[hidden] { display: none; }
.filters button { font: inherit; font-size: 0.95rem; background: none; border: 0; border-bottom: 2px solid transparent; color: var(--ink-2); padding: 10px 0; min-height: 44px; cursor: pointer; }
.filters button[aria-pressed="true"] { color: var(--ink); font-weight: 700; border-bottom-color: var(--accent); }
.filter-empty { color: var(--muted); padding: 16px 0; }

.cards { list-style: none; margin: 0; padding: 0; }
.card { border-top: 1px solid var(--rule); padding: 18px 0 16px; }
.card[hidden] { display: none !important; }
.filters + .filter-empty + .cards > .card:first-child { border-top: 0; }
.card h2 { margin: 0 0 0.35em; font-size: 1.1rem; }
.card h2 a { color: var(--ink); text-decoration: none; }
.card h2 a:hover { text-decoration: underline; }
.card .body { margin: 0 0 0.6em; color: var(--ink-2); }
.card .mini { margin: 8px 0; }
.card .mini svg { width: 100%; height: auto; max-width: 340px; display: block; }
.meta, .src { font-size: 0.85rem; color: var(--muted); margin: 0.2em 0; }

.chart { font-family: var(--font-body); font-size: 12px; }
.chart .ax { fill: var(--muted); }
.chart .grid { stroke: var(--rule); stroke-width: 1; }
.chart .brk { stroke: var(--muted); stroke-width: 1; stroke-dasharray: 3 3; }
.chart .ln { fill: none; stroke-width: 1.5; stroke-linejoin: round; stroke-linecap: round; }
.chart .ln-muted { stroke: var(--line-muted); }
.chart .ln-second { stroke: var(--ink-2); stroke-width: 2; }
.chart .ln-focus { stroke: var(--accent); stroke-width: 2.5; }
.chart .pt-muted { fill: var(--line-muted); }
.chart .pt-second { fill: var(--ink-2); }
.chart .pt-focus { fill: var(--accent); }
.chart .lab { fill: var(--ink-2); }
.chart .lab-focus { fill: var(--accent); font-weight: 700; }
.chart .bar-focus { fill: var(--accent); }
.chart .bar-muted { fill: var(--bar-muted); }
.chart .bar-prev { fill: var(--bar-prev); stroke: var(--muted); stroke-width: 0.5; }
.chart .val { fill: var(--ink); }

.crumb { font-size: 0.9rem; margin: 14px 0 0; }
.kind-line { font-size: 0.9rem; color: var(--muted); margin: 0.8em 0 0; }
.lead { font-size: 1.05rem; color: var(--ink); }
.quote { border-top: 1px solid var(--rule-strong); border-bottom: 1px solid var(--rule); padding: 12px 0; margin: 16px 0; }
.quote p { margin: 0 0 8px; }
.copy-btn { font: inherit; font-size: 0.95rem; background: var(--bg); color: var(--accent); border: 1px solid var(--accent); border-radius: 2px; padding: 8px 14px; min-height: 44px; cursor: pointer; }
.copy-btn:hover { background: var(--head-bg); }
.copy-status { margin-left: 10px; font-size: 0.9rem; color: var(--ink-2); }

table { border-collapse: collapse; width: 100%; font-size: 0.92rem; margin: 8px 0 12px; }
caption { text-align: left; font-size: 0.85rem; color: var(--muted); padding-bottom: 4px; }
th, td { border-bottom: 1px solid var(--rule); padding: 7px 8px; text-align: left; vertical-align: middle; }
thead th { background: var(--head-bg); border-top: 2px solid var(--rule-strong); border-bottom: 1px solid var(--rule-strong); font-weight: 700; }
td.num { text-align: center; font-variant-numeric: tabular-nums; }
.origin { font-size: 0.85rem; color: var(--muted); white-space: nowrap; }
.origin-calc, .origin-estimate { color: var(--ink); font-weight: 600; }
.table-scroll { overflow-x: auto; }

.detail-figure { margin: 20px 0 8px; }
.detail-figure h3 { margin: 0 0 6px; }
.detail-figure svg { width: 100%; height: auto; display: block; }
.chart-lg { display: none; }
@media (min-width: 600px) { .chart-sm { display: none; } .chart-lg { display: block; } }
.detail-figure figcaption { font-size: 0.85rem; color: var(--muted); margin-top: 6px; }
details { font-size: 0.9rem; margin: 4px 0 16px; }
summary { cursor: pointer; color: var(--accent); min-height: 32px; }

.answers { list-style: none; padding: 0; margin: 0; }
.answers li { border-top: 1px solid var(--rule); padding: 10px 0; }
.answers h3 { margin: 0 0 4px; font-size: 0.95rem; }
.answers .excerpt { margin: 0; color: var(--ink-2); }
.answers .excerpt strong { color: var(--ink); }
.js .answers .excerpt.clamp { display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
.expand-btn { font: inherit; font-size: 0.85rem; background: none; border: 0; color: var(--accent); padding: 6px 0; min-height: 36px; cursor: pointer; text-decoration: underline; text-underline-offset: 2px; }
.order-table { max-width: 520px; }
.answers .cites { font-size: 0.85rem; color: var(--muted); margin: 4px 0 0; }

.weeks { list-style: none; padding: 0; margin: 0; }
.weeks > li { border-top: 1px solid var(--rule); padding: 14px 0; }
.weeks h2 { margin: 0 0 4px; font-size: 1.1rem; }
.weeks ul { margin: 6px 0 0; padding-left: 1.1em; color: var(--ink-2); }

.prose h2 { border-top: 1px solid var(--rule); padding-top: 14px; }
.prose ul { padding-left: 1.2em; }
.prose li { margin: 0.3em 0; }

.site-foot { border-top: 1px solid var(--rule-strong); margin-top: 40px; padding: 16px 0 32px; font-size: 0.85rem; color: var(--muted); }
.site-foot p { margin: 0.2em 0; }
.state { padding: 24px 0; color: var(--ink-2); }
`;
