// 화면 스타일. 색은 뜻으로만 쓴다: 붉은색은 오르거나 많은 쪽, 푸른색은 내리거나 적은 쪽(국내 시세표 관례).
// 그래프, 숫자, 본문의 브랜드 이름, 1위 교체 칸이 같은 두 색을 쓰고 나머지는 먹색과 회청색 단계로 둔다.
// 색과 서체는 :root 변수에 모았다.

export function siteCss(): string {
  return `:root {
  --bg: #ffffff; --field: #dfe8f1; --panel: #f0f4f8;
  --ink: #17202b; --ink-2: #3c4a5a; --muted: #566474;
  --rule: #cfd8e2; --cell: #b3c3d4; --line-muted: #a9b6c4;
  --up: #bd1822; --down: #1b56c2; --accent: var(--ink);
  --font-body: "IBM Plex Sans KR", "Apple SD Gothic Neo", "Malgun Gothic", sans-serif;
  --font-head: "Black Han Sans", "Apple SD Gothic Neo", "Malgun Gothic", sans-serif;
  --page: 1120px;
}
${CSS}`;
}

const CSS = `
*, *::before, *::after { box-sizing: border-box; }
html { -webkit-text-size-adjust: 100%; scroll-padding-top: 72px; }
body { margin: 0; background: var(--bg); color: var(--ink); font-family: var(--font-body); font-size: 16px; line-height: 1.65; word-break: keep-all; overflow-wrap: anywhere; }
a { color: inherit; text-decoration-color: var(--line-muted); text-underline-offset: 3px; }
a:hover { text-decoration-color: currentColor; }
a:focus-visible, button:focus-visible, summary:focus-visible { outline: 3px solid var(--down); outline-offset: 2px; }
h1, h2, h3 { color: var(--ink); text-wrap: balance; }
h1 { font-family: var(--font-head); font-weight: 400; font-size: clamp(2rem, 1.35rem + 2.9vw, 3.5rem); line-height: 1.14; letter-spacing: -0.015em; margin: 0; }
h2 { font-size: 1.45rem; line-height: 1.35; margin: 2.2em 0 0.6em; }
h3 { font-size: 1.05rem; line-height: 1.4; margin: 1.2em 0 0.3em; }
p { margin: 0.4em 0 0.8em; }
.up { color: var(--up); }
.down { color: var(--down); }
.nb { white-space: nowrap; }
.wrap { max-width: calc(var(--page) + 40px); margin: 0 auto; padding: 0 20px; }
.skip { position: absolute; left: -9999px; }
.skip:focus { left: 16px; top: 8px; background: var(--bg); padding: 4px 8px; z-index: 9; }

.example-band { background: var(--ink); color: #fff; font-size: 0.85rem; }
.example-band p { margin: 0; padding: 6px 0; }

.site-head { background: var(--field); }
.site-head .wrap { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 0 20px; padding-top: 8px; }
.site-title { font-family: var(--font-head); font-size: 1.2rem; margin: 0; }
.site-title a { text-decoration: none; }
.site-nav { display: flex; gap: 0 18px; font-size: 0.95rem; }
.site-nav a { text-decoration: none; display: inline-block; min-height: 44px; line-height: 44px; color: var(--ink-2); }
.site-nav a:hover { color: var(--ink); text-decoration: underline; }
.site-nav a[aria-current="page"] { color: var(--ink); font-weight: 700; }

.hero { background: var(--field); padding: 28px 0 36px; }
.intro { color: var(--ink-2); font-size: 1.05rem; line-height: 1.6; margin: 16px 0 0; max-width: 34em; }
.status { font-size: 0.92rem; color: var(--ink-2); margin: 14px 0 0; }
.status p { margin: 0.3em 0 0.6em; }
.status .notice { color: var(--ink); font-weight: 700; }

.wall { margin-top: 24px; min-width: 0; }
.wall-row { display: grid; grid-template-columns: 82px minmax(0, 1fr); column-gap: 10px; padding: 3px 0; }
.wall-name { font-size: 0.8rem; line-height: 1.2; color: var(--ink-2); display: flex; justify-content: space-between; gap: 6px; white-space: nowrap; }
.wall-name b { color: var(--up); }
.wall-name .zero { color: var(--muted); font-weight: 400; }
.wall-cells { display: flex; flex-wrap: wrap; gap: 2px; align-content: flex-start; padding-top: 2px; }
.wall-cells > * { width: 7px; height: 7px; background: var(--cell); }
.wall-cells .on { background: var(--up); }
.wall-cells .pick { outline: 2px solid var(--ink); outline-offset: 0; z-index: 1; }
.wall-cells .at { background: var(--ink); }
.wall-read { font-size: 0.92rem; line-height: 1.5; min-height: 3em; margin: 12px 0 0; color: var(--ink-2); }
.wall-read b { color: var(--ink); }
.wall-list table { font-size: 0.92rem; }
.wall-list .table-scroll { max-height: 420px; overflow: auto; background: var(--bg); padding: 0 12px; }

.block { margin-top: 64px; }
.block > h2 { font-family: var(--font-head); font-weight: 400; font-size: clamp(1.6rem, 1.3rem + 1.2vw, 2.1rem); line-height: 1.2; margin: 0 0 0.5em; }
.block-lead { font-size: 1.05rem; line-height: 1.6; color: var(--ink-2); max-width: 44em; margin: 0 0 20px; }

.cards { list-style: none; margin: 0; padding: 0; display: grid; gap: 44px 40px; }
.card { min-width: 0; display: flex; flex-direction: column; }
.card h3 { margin: 0 0 0.35em; font-size: 1.3rem; line-height: 1.35; }
.card h3 a, .row-card h3 a { text-decoration: none; }
.card h3 a:hover, .row-card h3 a:hover { text-decoration: underline; text-decoration-thickness: 2px; }
.card .body { margin: 0; color: var(--ink-2); }
.card .mini { background: var(--panel); padding: 16px; margin: 14px 0 8px; border-radius: 4px; }
.card .mini svg { width: 100%; height: auto; display: block; }
.card[data-lead] h3 { font-family: var(--font-head); font-weight: 400; font-size: clamp(1.7rem, 1.3rem + 1.6vw, 2.5rem); line-height: 1.2; }
.card[data-lead] .body { font-size: 1.05rem; }

.votes { margin: 14px 0 0; }
.votes-bar { display: flex; gap: 3px; margin: 0 0 8px; max-width: 320px; }
.votes-bar i { flex: 1; height: 14px; background: var(--cell); }
.votes-bar .v-now { background: var(--up); }
.votes-bar .v-prev { background: var(--down); }
.votes ul { list-style: none; margin: 0; padding: 0; font-size: 0.92rem; line-height: 1.55; color: var(--ink-2); }
.votes .up b { color: var(--up); }
.votes .down b { color: var(--down); }
.votes .up, .votes .down, .votes .even { color: var(--ink-2); }

.backing { display: grid; gap: 32px 56px; align-items: start; }
.back-table { margin: 0; table-layout: fixed; }
.back-table th:first-child { width: 5.2em; white-space: nowrap; }
.back-table td, .back-table tbody th { border-bottom: 0; padding: 4px 12px 4px 0; vertical-align: middle; }
.back-table .bar { display: inline-block; vertical-align: middle; height: 18px; max-width: calc(100% - 3.4em); background: var(--cell); }
.back-table .b-new .bar { background: var(--up); }
.back-table .n { margin-left: 8px; font-size: 0.9rem; font-variant-numeric: tabular-nums; white-space: nowrap; }
.verdicts { display: grid; gap: 28px; align-content: start; }
.verdicts h3 { margin: 0; font-size: 1.15rem; }
.verdicts p { margin: 2px 0 6px; font-size: 0.92rem; color: var(--muted); }
.pairs { list-style: none; margin: 0; padding: 0; }
.pairs li { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 0 16px; padding: 9px 0; border-top: 1px solid var(--rule); }
.pairs a { font-weight: 700; text-decoration: none; }
.pairs a:hover { text-decoration: underline; }
.pairs span { grid-column: 1; font-size: 0.92rem; color: var(--ink-2); }
.pairs b { grid-column: 2; grid-row: 1 / span 2; align-self: center; white-space: nowrap; font-variant-numeric: tabular-nums; }
.watch { max-width: 760px; }

.rows { list-style: none; margin: 0; padding: 0; }
.row-card { padding: 16px 0; border-top: 1px solid var(--rule); }
.row-card .kind { margin: 0; font-size: 0.88rem; color: var(--muted); }
.row-card h3 { margin: 0; font-size: 1.12rem; }
.row-card div > p { margin: 4px 0 0; color: var(--ink-2); max-width: 46em; }

.asked { font-size: 1.15rem; font-weight: 700; margin: 0 0 4px; }
.answers h3 span { display: block; font-weight: 400; font-size: 0.88rem; color: var(--muted); }
.backing-table .win-up { color: var(--up); font-weight: 700; }
.backing-table .win-down { color: var(--down); font-weight: 700; }
.more { margin-top: 40px; }

.meta, .src { font-size: 0.85rem; color: var(--muted); margin: 0.2em 0; }

.versus { margin: 20px 0 0; display: grid; gap: 14px; }
.versus div { display: grid; }
.versus dt { font-weight: 700; line-height: 1.3; }
.versus dd { margin: 0; display: flex; flex-wrap: wrap; align-items: baseline; gap: 0 12px; }
.versus strong { font-family: var(--font-head); font-weight: 400; font-size: 2.6rem; line-height: 1.15; }
.versus span { font-size: 0.92rem; color: var(--ink-2); }
.versus .up dt, .versus .up strong { color: var(--up); }
.versus .down dt, .versus .down strong { color: var(--down); }

.chart { font-family: var(--font-body); font-size: 12px; }
.chart .ax { fill: var(--muted); }
.chart .grid { stroke: var(--rule); stroke-width: 1; }
.chart .brk { stroke: var(--muted); stroke-width: 1; stroke-dasharray: 3 3; }
.chart .ln { fill: none; stroke-width: 1.5; stroke-linejoin: round; stroke-linecap: round; }
.chart .ln-muted { stroke: var(--line-muted); }
.chart .ln-second { stroke: var(--down); stroke-width: 3; }
.chart .ln-focus { stroke: var(--up); stroke-width: 3.5; }
.chart .pt-muted { fill: var(--line-muted); }
.chart .pt-second { fill: var(--down); }
.chart .pt-focus { fill: var(--up); }
.chart .lab { fill: var(--ink-2); }
.chart .lab-focus { fill: var(--up); font-weight: 700; }
.chart .lab-second, .chart .lab-low { fill: var(--down); font-weight: 700; }
.chart .bar-focus { fill: var(--up); }
.chart .bar-low { fill: var(--down); }
.chart .bar-muted, .chart .bar-now { fill: #8b9bad; }
.chart .bar-prev { fill: var(--rule); }
.chart .val { fill: var(--ink); font-weight: 500; }
.chart .ci { fill: none; stroke: var(--ink); stroke-width: 1; }

.crumb { font-size: 0.95rem; margin: 0 0 18px; }
.kind-line { font-size: 0.95rem; color: var(--ink-2); margin: 0 0 6px; }
.lead { font-size: 1.15rem; line-height: 1.6; margin: 14px 0 0; max-width: 34em; }
.quote { background: var(--ink); color: #fff; padding: 20px; margin: 28px 0 0; border-radius: 4px; }
.quote .meta { color: #c3cedb; margin: 0 0 8px; }
.quote p { margin: 0 0 16px; }
.detail h2 + .table-scroll caption { padding-top: 0; }
.copy-btn { font: inherit; font-weight: 700; background: #fff; color: var(--ink); border: 0; border-radius: 4px; padding: 0 18px; min-height: 48px; cursor: pointer; }
.copy-btn:hover { background: var(--field); }
.copy-btn:active { transform: translateY(1px); }
.quote .copy-btn:focus-visible { outline-color: #fff; }
.copy-status { margin-left: 12px; font-size: 0.92rem; }

table { border-collapse: collapse; width: 100%; font-size: 0.95rem; margin: 8px 0 12px; }
caption { text-align: left; font-size: 0.88rem; color: var(--muted); padding: 8px 0; }
th, td { border-bottom: 1px solid var(--rule); padding: 10px 12px 10px 0; text-align: left; vertical-align: top; font-weight: 400; }
tbody th { font-weight: 500; }
thead th { border-bottom: 2px solid var(--ink); font-weight: 700; }
td.num { font-variant-numeric: tabular-nums; }
.origin { font-size: 0.88rem; color: var(--muted); white-space: nowrap; }
.origin-calc, .origin-estimate { color: var(--ink); font-weight: 700; }
.table-scroll { overflow-x: auto; }

.detail-figure { background: var(--panel); border-radius: 4px; padding: 18px; margin: 20px 0 8px; }
.detail-figure h3 { margin: 0 0 12px; }
.detail-figure svg { width: 100%; height: auto; display: block; }
.detail-figure figcaption { font-size: 0.88rem; line-height: 1.55; color: var(--muted); margin-top: 12px; }
.chart-lg { display: none; }
details { font-size: 0.95rem; margin: 4px 0 16px; }
summary { cursor: pointer; padding: 8px 0; min-height: 44px; text-decoration: underline; text-decoration-color: var(--line-muted); text-underline-offset: 3px; }
summary:hover { text-decoration-color: currentColor; }

.answers { list-style: none; padding: 0; margin: 20px 0; }
.answers li { border-top: 1px solid var(--rule); padding: 16px 0; }
.answers h3 { margin: 0 0 4px; font-size: 1rem; }
.answers .excerpt { margin: 0; color: var(--ink-2); }
.answers .excerpt strong { color: var(--up); }
.js .answers .excerpt.clamp { display: -webkit-box; -webkit-line-clamp: 3; -webkit-box-orient: vertical; overflow: hidden; }
.expand-btn { font: inherit; font-size: 0.92rem; background: none; border: 0; color: var(--ink); padding: 0; min-height: 44px; cursor: pointer; text-decoration: underline; text-underline-offset: 3px; }
.answers .cites { font-size: 0.88rem; color: var(--muted); margin: 4px 0 0; }

.weeks { list-style: none; padding: 0; margin: 0; }
.weeks > li { border-bottom: 1px solid var(--rule); padding: 28px 0; }
.weeks h2 { margin: 0 0 4px; }
.weeks ul { margin: 10px 0 0; padding-left: 1.1em; color: var(--ink-2); }

.prose > * { max-width: 46em; }
.prose ul { padding-left: 1.2em; }
.prose li { margin: 0.4em 0; }

.site-foot { background: var(--panel); margin-top: 72px; padding: 28px 0 40px; font-size: 0.88rem; color: var(--muted); }
.site-foot p { margin: 0.2em 0; max-width: 60em; }
.state { padding-top: 24px; padding-bottom: 24px; color: var(--ink-2); }

@media (min-width: 600px) {
  .chart-sm { display: none; }
  .chart-lg { display: block; }
  .versus { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .card[data-lead] .versus { grid-template-columns: 1fr; }
}
@media (min-width: 760px) {
  .cards { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 48px; }
  .row-card { display: grid; grid-template-columns: 150px minmax(0, 1fr); column-gap: 24px; }
  .row-card .kind { padding-top: 3px; }
  .answers li { display: grid; grid-template-columns: 190px minmax(0, 1fr); column-gap: 24px; }
  .answers li > * { grid-column: 2; justify-self: start; }
  .answers h3 { grid-column: 1; grid-row: 1 / span 3; }
}
@media (min-width: 1000px) {
  .hero { padding: 40px 0 48px; }
  .hero-grid { display: grid; grid-template-columns: minmax(0, 5fr) minmax(0, 7fr); column-gap: 56px; align-items: start; }
  .wall { margin-top: 6px; }
  .wall-cells { gap: 3px; }
  .wall-cells > * { width: 10px; height: 10px; }
  .wall-row { grid-template-columns: 92px minmax(0, 1fr); column-gap: 14px; }
  .wall-name { font-size: 0.88rem; }
  .card[data-lead] { grid-column: 1 / -1; display: grid; grid-template-columns: minmax(0, 5fr) minmax(0, 7fr); column-gap: 56px; }
  .backing { grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); }
  .card[data-lead] .mini { margin: 0; padding: 24px; align-self: start; }
  .detail { display: grid; grid-template-columns: minmax(0, 1fr) 340px; column-gap: 56px; align-items: start; }
  .detail .quote { grid-column: 2; grid-row: 1; position: sticky; top: 24px; margin-top: 40px; }
  .detail-main { grid-column: 1; grid-row: 1; }
  .detail-main > .detail-figure:first-child { margin-top: 40px; }
  .versus { max-width: 760px; }
}
@media (prefers-reduced-motion: no-preference) {
  .js .wall-cells .on { animation: found 0.5s both; animation-delay: var(--d, 0s); }
  @keyframes found { from { background: var(--cell); } }
}
`;
