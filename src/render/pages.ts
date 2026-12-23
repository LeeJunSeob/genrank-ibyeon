import type { AnswerQuote, Card, ChartSpec, Fact } from '../cards/build.ts';
import type { Run } from '../api/types.ts';
import type { Config } from '../config.ts';
import type { WeekData } from '../data/load.ts';
import type { LeaderBoard } from '../detect/leaders.ts';
import { KIND_LABEL, KIND_ORDER, KIND_SHORT } from '../detect/types.ts';
import type { Status } from '../store/store.ts';
import { esc, fillTemplate } from '../util/html.ts';
import { withModel } from '../util/surface.ts';
import { formatInt, formatPct, formatPctRange, josa } from '../util/korean.ts';
import { formatKst, formatWeekLong, formatWeekShort } from '../util/week.ts';
import { barsSvg, rankLineSvg } from './svg.ts';
import { TYPE_HINT, TYPE_LABEL } from '../cards/templates.ts';

export type WeekBuild = {
  week: string;
  data: WeekData;
  cards: Card[];
  candidates: number;
  // 답변 원문이 있어 카드로 고를 수 있는 후보 수
  eligible: number;
  // 이번 주와 지난주의 1위 대조 결과
  leaders: LeaderBoard;
};

export type Site = {
  cfg: Config;
  example: boolean;
  status: Status | null;
  weeks: WeekBuild[]; // 오래된 주부터
  latest: WeekBuild | null;
};

const ORIGIN_LABEL: Record<Fact['origin'], string> = {
  genrank: 'GenRank 원값',
  calc: '자체 계산값',
  estimate: '자체 계산값(추정)',
};

type Nav = 'index' | 'archive' | 'about' | 'none';

function layout(site: Site, o: { title: string; root: string; nav: Nav; week: string | null; body: string; description: string }): string {
  const t = site.cfg.site.title;
  const navLink = (href: string, label: string, key: Nav) =>
    `<a href="${o.root}${href}"${o.nav === key ? ' aria-current="page"' : ''}>${label}</a>`;
  const band = site.example
    ? `<div class="example-band"><div class="wrap"><p>예시 데이터로 만든 화면입니다. 브랜드와 숫자는 모두 가상입니다.</p></div></div>`
    : '';
  const weekLine = o.week ? `출처: GenRank.com. 측정 주 ${esc(o.week)}.` : '출처: GenRank.com.';
  return `<!doctype html>
<html lang="ko">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(o.title === t ? t : `${o.title} | ${t}`)}</title>
<meta name="description" content="${esc(o.description)}">
<script>document.documentElement.classList.add('js')</script>
<link rel="icon" href="data:,">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Black+Han+Sans&family=IBM+Plex+Sans+KR:wght@400;500;700&display=swap">
<link rel="stylesheet" href="${o.root}assets/style.css">
</head>
<body>
<a class="skip" href="#main">본문으로 건너뛰기</a>
${band}
<header class="site-head"><div class="wrap">
<p class="site-title"><a href="${o.root}index.html">${esc(t)}</a></p>
<nav class="site-nav" aria-label="주요 화면">${navLink('index.html', '이번 주', 'index')}${navLink('archive.html', '지난 리포트', 'archive')}${navLink('about.html', '기준과 한계', 'about')}</nav>
</div></header>
<main id="main">
${o.body}
</main>
<footer class="site-foot"><div class="wrap">
<p>${weekLine} ${esc(t)}는 GenRank.com API로 받은 자료로 매주 만듭니다.</p>
<p>비율, 합계, 중요도, 이름 대조는 자체 계산값이며 GenRank.com의 결과가 아닙니다. AI 추천 빈도는 품질이나 판매 순위가 아니고, GenRank.com은 특정 브랜드를 보증하지 않습니다.</p>
</div></footer>
<script src="${o.root}assets/app.js" defer></script>
</body>
</html>
`;
}

// 최근 수집 실행이 키 없음이나 오류로 끝났을 때의 안내
function problemLine(status: Status | null, hasData: boolean): { flag: string; line: string } | null {
  const p = status?.problem;
  if (!p || !status) return null;
  const at = formatKst(status.checkedAt);
  const tail = hasData ? ' 화면은 마지막으로 받은 자료로 만들었습니다.' : '';
  if (p.code === 'missing-key') {
    return { flag: '수집 키 없음', line: `${at} 수집 확인에서 GenRank API 키가 설정되지 않아 새 자료를 받지 못했습니다.${tail}` };
  }
  return { flag: '수집 오류', line: `${at} 수집 중 GenRank API 오류로 새 자료를 받지 못했습니다(${p.message}). 다음 실행에서 다시 시도합니다.${tail}` };
}

export function latestRun(status: Status | null): Run | null {
  const runs = (status?.runs?.runs ?? []).filter((r) => r.scope === 'national' && (r.language === 'ko' || r.language === null));
  return runs.sort((a, b) => b.week_start.localeCompare(a.week_start))[0] ?? null;
}

// 측정 주와 갱신 상태. 한 줄 요약만 보이고 자세한 내용은 펼쳐 본다.
function statusBlock(site: Site, wb: WeekBuild, isIndex: boolean): string {
  const m = wb.data.manifest;
  const runOfWeek = (wb.data.runs?.runs ?? site.status?.runs?.runs ?? []).find((r) => r.week_start === wb.week && r.scope === 'national');
  const confirmed = runOfWeek ? runOfWeek.status === 'completed' : true;
  const flags: string[] = [];
  const lines: string[] = [];
  lines.push(
    `<p>측정 주 ${esc(wb.week)}(${formatWeekLong(wb.week)} 일요일 시작)의 숫자이며, ${confirmed ? 'GenRank 측정 완료로 확정되었습니다' : '아직 GenRank 측정 완료 전입니다'}.` +
      (m?.finishedAt ?? m?.updatedAt ? ` 마지막 수집 ${esc(formatKst((m?.finishedAt ?? m?.updatedAt)!))}.` : '') +
      ` 화면은 수집한 응답으로 미리 만들어 두므로 열 때마다 API를 호출하지 않습니다.</p>`,
  );
  lines.push(
    `<p>${wb.leaders.checked.size ? `1위가 바뀐 카테고리 ${wb.leaders.changes.length}곳, ` : ''}기준을 넘은 변화 ${wb.candidates}건 가운데 AI 답변 원문이 있는 ${wb.eligible}건에서 중요도가 높은 ${wb.cards.length}건을 카드로 올렸습니다. 고른 기준은 <a href="${isIndex ? '' : '../../'}about.html">기준과 한계</a>에 있습니다.</p>`,
  );

  if (isIndex) {
    const run = latestRun(site.status);
    if (run && run.week_start > wb.week && run.status !== 'completed') {
      const progress = run.questions_total > 0 ? `(질문 ${formatInt(run.questions_completed)}/${formatInt(run.questions_total)} 완료)` : '';
      flags.push(run.status === 'running' ? `${run.week_start} 주 측정 중` : `${run.week_start} 주 측정 실패`);
      lines.push(
        run.status === 'running'
          ? `<p>${esc(run.week_start)} 주 측정이 진행 중입니다${progress}. 확정된 ${esc(wb.week)} 주 리포트를 보여 드립니다.</p>`
          : `<p>${esc(run.week_start)} 주 측정이 실패로 기록되었습니다. 확정된 ${esc(wb.week)} 주 리포트를 보여 드립니다.</p>`,
      );
    }
    const problem = problemLine(site.status, true);
    if (problem) {
      flags.push(problem.flag);
      lines.push(`<p>${esc(problem.line)}</p>`);
    }
    if (site.status?.runsStale) {
      flags.push('측정 상태 재확인 필요');
      lines.push(`<p>측정 상태를 확인할 때 GenRank가 이전 응답을 보냈습니다(${esc(formatKst(site.status.runsStale))} 계산). 다음 확인에서 다시 판정합니다.</p>`);
    }
  } else if (site.latest && site.latest.week !== wb.week) {
    flags.push('지난 리포트');
    lines.push(`<p>지난 리포트입니다. 최신 리포트는 <a href="../../index.html">첫 화면</a>에 있습니다.</p>`);
  }
  if (m?.status === 'partial' || m?.status === 'collecting') {
    const done = m.targets.filter((k) => wb.data.category(k).rankings !== null).length;
    flags.push(`일부만 수집(${done}/${m.targets.length})`);
    lines.push(
      `<p>이번 주 수집이 일부만 끝났습니다(세부 대상 ${done}/${m.targets.length}개 카테고리). 남은 카테고리는 다음 실행에서 이어 받고, 그때 카드가 늘어날 수 있습니다.</p>`,
    );
  }
  if (wb.data.stale.length > 0) {
    flags.push(`지연 응답 ${wb.data.stale.length}건`);
    lines.push(
      `<p>GenRank가 제때 응답하지 못해 이전에 계산해 둔 값을 보낸 경우가 ${wb.data.stale.length}건 있습니다. 해당 숫자는 다음 수집에서 다시 확인합니다.</p>`,
    );
  }
  const summary =
    `측정 주 <strong>${esc(wb.week)}</strong> ${confirmed ? '확정' : '확정 전'}` +
    (flags.length ? `, <span class="notice">${flags.map(esc).join(', ')}</span>` : '');
  return `<details class="status"><summary>${summary}</summary>${lines.join('\n')}</details>`;
}

function chartSvg(spec: ChartSpec, cfg: Config, id: string, compact: boolean, narrow = false, size?: { w: number; h: number }): string {
  const o = { compact, narrow, size, continuity: cfg.detect.methodologyContinuity, id };
  return spec.type === 'rankLine' ? rankLineSvg(spec, o) : barsSvg(spec, o);
}

const cardHref = (card: Card, root: string) => `${root}weeks/${card.week}/cards/${card.id}.html`;
// 좁은 폭에서 날짜가 하이픈에서 끊기지 않게 묶는다. 이미 이스케이프한 글에만 쓴다.
const keepDates = (safe: string) => safe.replace(/\d{4}-\d{2}-\d{2}/g, '<span class="nb">$&</span>');

const srcLine = (card: Card) => `<p class="src">${esc(card.kindLabel)}. 출처: GenRank.com, 측정 주 ${esc(card.week)}</p>`;

// 본문에서 오른 쪽과 내린 쪽의 이름에 그래프와 같은 색을 입힌다.
function toneNames(card: Card): string {
  const text = card.body;
  // 인용 출처 카드의 본문은 도메인을 말하므로 출처 유형 이름에는 색을 입히지 않는다.
  const sides = card.kind === 'citation' ? [] : card.versus;
  const names = sides.filter((s) => s.name).sort((a, b) => b.name.length - a.name.length);
  const re = names.length ? new RegExp(names.map((s) => s.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|'), 'g') : null;
  if (!re) return esc(text);
  let out = '';
  let at = 0;
  for (const m of text.matchAll(re)) {
    out += esc(text.slice(at, m.index)) + `<b class="${names.find((s) => s.name === m[0])!.tone}">${esc(m[0])}</b>`;
    at = m.index + m[0].length;
  }
  return out + esc(text.slice(at));
}

function versusBlock(card: Card): string {
  return `<dl class="versus">${card.versus
    .map((s) => `<div class="${s.tone}"><dt>${esc(s.name)}</dt><dd><strong>${esc(s.now)}</strong> <span>${esc(s.before)}</span></dd></div>`)
    .join('')}</dl>`;
}

// 카드 목록의 한 장. 첫 카드는 크게 두고 핵심 대비 숫자를 함께 보인다.
function reportCard(card: Card, root: string, cfg: Config, lead: boolean): string {
  // 목록에서는 강조한 선만 그리고, 휴대폰과 넓은 화면에 맞춘 크기로 따로 그린다.
  const wide = lead ? { w: 580, h: 300 } : { w: 470, h: 170 };
  const mini = card.primary
    ? `<div class="mini"><div class="chart-sm">${chartSvg(card.primary, cfg, `s-${card.id}`, true)}</div><div class="chart-lg">${chartSvg(card.primary, cfg, `m-${card.id}`, true, false, wide)}</div></div>`
    : '';
  return `<li class="card" data-kind="${card.kind}"${lead ? ' data-lead' : ''}>
<div class="card-text">
<h2><a href="${cardHref(card, root)}">${esc(card.title)}</a></h2>
<p class="body">${toneNames(card)}</p>
${lead ? versusBlock(card) : ''}
</div>
${mini}
${srcLine(card)}
</li>`;
}

// 카테고리 최상위 분류. parent_key를 따라 올라간다.
function groupOf(wb: WeekBuild, key: string): string {
  let c = wb.data.byKey.get(key);
  for (let i = 0; c?.parent_key && i < 6; i++) c = wb.data.byKey.get(c.parent_key) ?? undefined;
  return c?.key ?? key;
}

// 카테고리 하나를 칸 하나로 그린 판. 1위가 바뀐 칸만 칠하고, 카드로 올린 칸은 카드로 잇는다.
// 1위를 비교하지 못한 카테고리를 까닭별로 적는다(질문이 없는 곳, 지난주 순위를 모르는 곳).
function notChecked(wb: WeekBuild): string {
  const all = wb.data.categories?.categories ?? [];
  const noRank = all.filter((c) => c.leaders.length === 0).length;
  const unknown = all.length - noRank - wb.leaders.checked.size;
  return [
    noRank ? ` 질문이 없어 순위가 나오지 않는 카테고리 ${formatInt(noRank)}개는 비교하지 않습니다.` : '',
    unknown > 0 ? ` ${formatInt(unknown)}개는 지난주 순위가 없거나 아직 받지 못해 비교하지 못했습니다.` : '',
  ].join('');
}

function leaderWall(wb: WeekBuild, root: string, cfg: Config): string {
  const { checked, changes } = wb.leaders;
  if (checked.size === 0) return '';
  const changed = new Map(changes.map((c) => [c.key, c]));
  const cardOf = new Map([...wb.cards].reverse().map((c) => [c.categoryKey, c]));
  const nameOf = (key: string) => wb.data.byKey.get(key)?.name_ko ?? key;
  const groups = new Map<string, string[]>();
  for (const key of checked) {
    const g = groupOf(wb, key);
    groups.set(g, [...(groups.get(g) ?? []), key]);
  }
  const sorted = [...groups.entries()].sort((a, b) => b[1].length - a[1].length);
  // 칸이 몇 개뿐인 분류가 줄을 길게 차지하지 않게, 큰 분류 다섯 개 뒤는 한 줄로 묶는다.
  const small = sorted.slice(5);
  const ordered: [string, string[]][] = small.length > 1 ? [...sorted.slice(0, 5), ['', small.flatMap(([, keys]) => keys)]] : sorted;
  const rows = ordered.map(([g, keys]) => {
    const n = keys.filter((k) => changed.has(k)).length;
    const cells = keys
      .map((k) => {
        const ch = changed.get(k);
        const card = cardOf.get(k);
        const data = `data-n="${esc(nameOf(k))}"${ch ? ` data-now="${esc(ch.now)}" data-prev="${esc(ch.prev ?? '')}"` : ''}`;
        const cls = [ch ? 'on' : '', card ? 'pick' : ''].filter(Boolean).join(' ');
        if (card) return `<a class="${cls}" ${data} href="${cardHref(card, root)}" tabindex="-1"></a>`;
        return ch ? `<i class="on" ${data}></i>` : '<i></i>';
      })
      .join('');
    return `<div class="wall-row"><span class="wall-name">${g ? esc(nameOf(g).split(' 및 ')[0]) : '그 밖'} <b${n ? '' : ' class="zero"'}>${n}</b></span><div class="wall-cells">${cells}</div></div>`;
  });
  const list = ordered
    .flatMap(([, keys]) => keys)
    .filter((k) => changed.has(k))
    .map((k) => {
      const ch = changed.get(k)!;
      return `<tr><th scope="row"><a href="${esc(fillTemplate(cfg.site.categoryPageUrl, { key: k }))}" rel="noopener">${esc(nameOf(k))}</a></th><td>${esc(ch.prev ?? '순위표 아래로 밀려남')}</td><td>${esc(ch.now)}</td></tr>`;
    })
    .join('');
  return `<section class="wall" aria-label="분류별 1위 교체">
<div class="wall-map" aria-hidden="true">${rows.join('')}</div>
<p class="wall-read" aria-live="polite">칸 하나가 카테고리 하나입니다. 붉은 칸은 1위가 바뀐 곳이고, 테두리를 두른 칸은 카드로 올린 곳입니다.</p>
<details class="wall-list"><summary>1위가 바뀐 ${changes.length}곳 표로 보기</summary><div class="table-scroll"><table>
<caption>이번 주와 지난주 1위(GenRank 원값). 출처: GenRank.com, 측정 주 ${esc(wb.week)}</caption>
<thead><tr><th scope="col">카테고리</th><th scope="col">지난주 1위</th><th scope="col">이번 주 1위</th></tr></thead>
<tbody>${list}</tbody></table></div></details>
</section>`;
}

function scopeSentence(wb: WeekBuild): string {
  const targets = wb.data.manifest?.targets.length ?? wb.data.byKey.size;
  const checked = wb.leaders.checked.size;
  const sweep = checked ? `카테고리 ${formatInt(checked)}곳의 1위를 지난주와 대조하고, ` : '';
  return `기자와 마케터를 위한 주간 리포트입니다. ${sweep}세부 대상 ${formatInt(targets)}곳에서 크게 움직인 변화를 카드로 올렸습니다.`;
}

function headline(wb: WeekBuild): string {
  const { checked, changes } = wb.leaders;
  if (checked.size === 0) return `${esc(wb.week)} 주 AI 추천 이변`;
  return `AI 추천 1위, <br>${formatInt(checked.size)}곳 중 <span class="nb">${formatInt(changes.length)}곳 교체</span>`;
}

export function reportPage(site: Site, wb: WeekBuild | null, o: { root: string; isIndex: boolean }): string {
  const title = site.cfg.site.title;
  if (!wb) {
    const run = latestRun(site.status);
    const problem = problemLine(site.status, false);
    const runLine = run
      ? `<p>GenRank 측정 상태: ${esc(run.week_start)} 주 ${run.status === 'running' ? '측정 진행 중' : run.status === 'completed' ? '측정 완료, 수집 대기' : '측정 실패'}.</p>`
      : '';
    return layout(site, {
      title,
      root: o.root,
      nav: 'index',
      week: null,
      description: 'GenRank.com 주간 지수에서 AI 추천이 크게 움직인 곳을 골라 근거와 함께 보여 줍니다.',
      body: `<div class="hero"><div class="wrap"><h1>이번 주 AI 추천 이변</h1></div></div>
<section class="state wrap" aria-live="polite"><p>아직 확정된 측정 주의 자료가 없습니다. 첫 수집이 끝나면 이 화면에 카드가 나타납니다.</p>${runLine}${problem ? `<p class="notice">${esc(problem.line)}</p>` : ''}</section>`,
    });
  }

  const counts = new Map(KIND_ORDER.map((k) => [k, wb.cards.filter((c) => c.kind === k).length]));
  const filters = `<div class="filters" role="group" aria-label="카드 종류" hidden>
<button type="button" data-kind="all" aria-pressed="true" aria-label="전체 ${wb.cards.length}장">전체 ${wb.cards.length}</button>
${KIND_ORDER.map((k) => `<button type="button" data-kind="${k}" aria-pressed="false" aria-label="${KIND_LABEL[k]} ${counts.get(k)}장">${KIND_SHORT[k]} ${counts.get(k)}</button>`).join('\n')}
</div>`;
  const list =
    wb.cards.length === 0
      ? `<section class="state"><p>이번 주에는 기준을 넘은 이변이 없습니다. 기준값은 <a href="${o.root}about.html">기준과 한계</a>에 있습니다.</p></section>`
      : `${filters}
<p class="filter-empty" hidden>이 종류의 카드는 이번 주에 없습니다.</p>
<ol class="cards">
${wb.cards.map((c, i) => reportCard(c, o.root, site.cfg, i === 0)).join('\n')}
</ol>`;

  return layout(site, {
    title: o.isIndex ? title : `${wb.week} 주 리포트`,
    root: o.root,
    nav: o.isIndex ? 'index' : 'archive',
    week: wb.week,
    description: `측정 주 ${wb.week}의 AI 추천 이변 ${wb.cards.length}건. 출처: GenRank.com`,
    body: `<div class="hero"><div class="wrap hero-grid">
<div class="hero-text"><h1>${headline(wb)}</h1>
<p class="intro">${esc(scopeSentence(wb))}</p>
${statusBlock(site, wb, o.isIndex)}</div>
${leaderWall(wb, o.root, site.cfg)}
</div></div>
<div class="wrap">
${list}
</div>`,
  });
}

function chartTable(spec: ChartSpec): string {
  if (spec.type === 'rankLine') {
    const n = spec.weeks.length;
    const from = Math.max(0, n - 8);
    const weeks = spec.weeks.slice(from);
    return `<div class="table-scroll"><table><caption>최근 ${weeks.length}주 순위(GenRank 원값, 빈칸은 순위 기록이 없는 주)</caption>
<thead><tr><th scope="col">브랜드</th>${weeks.map((w) => `<th scope="col">${formatWeekShort(w)}</th>`).join('')}</tr></thead>
<tbody>${spec.series
      .map((s) => `<tr><th scope="row">${esc(s.name)}</th>${s.ranks.slice(from).map((r) => `<td class="num">${r ?? ''}</td>`).join('')}</tr>`)
      .join('')}</tbody></table></div>`;
  }
  const hasPrev = spec.rows.some((r) => r.prev !== null);
  const hasCi = spec.rows.some((r) => r.ci !== null);
  const fmt = (v: number) => (spec.unit === 'pct' ? formatPct(v) : formatInt(v));
  return `<div class="table-scroll"><table><caption>${esc(spec.title)}</caption>
<thead><tr><th scope="col">항목</th><th scope="col">${spec.valueName ?? (spec.unit === 'pct' ? '비율' : '합계')}(자체 계산값)</th>${hasCi ? '<th scope="col">95% 신뢰구간</th>' : ''}${hasPrev ? '<th scope="col">지난주(자체 계산값)</th>' : ''}<th scope="col">원값</th></tr></thead>
<tbody>${spec.rows
    .map(
      (r) =>
        `<tr><th scope="row">${esc(r.label)}</th><td class="num">${fmt(r.value)}</td>${hasCi ? `<td class="num">${r.ci ? formatPctRange(r.ci[0], r.ci[1]) : ''}</td>` : ''}${hasPrev ? `<td class="num">${r.prev === null ? '' : fmt(r.prev)}</td>` : ''}<td>${esc(r.note)}</td></tr>`,
    )
    .join('')}</tbody></table></div>`;
}

function figure(spec: ChartSpec, cfg: Config, id: string, week: string): string {
  return `<figure class="detail-figure">
<h3>${esc(spec.title)}</h3>
<div class="chart-sm">${chartSvg(spec, cfg, `${id}-s`, false, true)}</div>
<div class="chart-lg">${chartSvg(spec, cfg, id, false)}</div>
<figcaption>${keepDates(`${esc(spec.caption)} 출처: GenRank.com, 측정 주 ${esc(week)}.`)}</figcaption>
</figure>
<details><summary>그래프 수치를 표로 보기</summary>${chartTable(spec)}</details>`;
}

const COUNT_WORD = ['', '한', '두', '세', '네', '다섯', '여섯', '일곱', '여덟', '아홉', '열'];
const countWord = (n: number) => COUNT_WORD[n] ?? String(n);

// 서비스마다 카드 브랜드가 답의 몇 번째로 나왔는지 보이는 표(출처 카드는 처음 인용한 도메인).
// 답이 있는 서비스의 값이 모두 같으면 한 줄로 합치고, 다르면 가장 흔한 값에서 많이 벗어난 서비스부터 적는다.
export function orderRows(card: Card): { label: string | null; value: string }[] {
  const focus = card.focus;
  const ok = card.answers.filter((a) => a.status === 'ok');
  const others = card.answers.filter((a) => a.status !== 'ok');
  const valueOf = (a: AnswerQuote) => (focus ? (a.focusRank === null ? '나오지 않음' : `${a.focusRank}번째`) : (a.citations[0] ?? '인용 없음'));
  const rows: { label: string | null; value: string }[] = [];
  const values = ok.map(valueOf);
  if (ok.length > 1 && new Set(values).size === 1) {
    const who = `${others.length ? '답변이 있는 ' : ''}${countWord(ok.length)} 서비스`;
    rows.push({ label: null, value: values[0] === '나오지 않음' ? `${who} 답변 모두에 나오지 않음` : `${who} 답변에서 모두 ${values[0]}` });
  } else {
    const counts = new Map<string, number>();
    for (const v of values) counts.set(v, (counts.get(v) ?? 0) + 1);
    const mode = [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
    const absent = Math.max(0, ...ok.map((a) => a.entityCount)) + 1;
    const pos = (a: AnswerQuote) => a.focusRank ?? absent;
    const modeAnswer = ok.find((a) => valueOf(a) === mode);
    const distance = (a: AnswerQuote) => (focus && modeAnswer ? Math.abs(pos(a) - pos(modeAnswer)) : valueOf(a) === mode ? 0 : 1);
    const sorted = ok.map((a, i) => ({ a, i })).sort((x, y) => distance(y.a) - distance(x.a) || x.i - y.i);
    for (const { a } of sorted) {
      rows.push({ label: withModel(a.model, a.modelName), value: focus && a.focusRank !== null ? `${valueOf(a)}(${a.entityCount}곳 가운데)` : valueOf(a) });
    }
  }
  for (const a of others) rows.push({ label: withModel(a.model, a.modelName), value: a.status === 'empty' ? 'AI 답변 없음' : '수집 실패' });
  return rows;
}

function answerOrderTable(card: Card): string {
  const head = card.focus ? `${esc(card.focus)} 언급 순서` : '처음 인용한 도메인';
  const list = orderRows(card);
  const merged = list[0]?.label === null;
  const rows = list
    .map((r) => (r.label === null ? `<tr><td colspan="2">${esc(r.value)}</td></tr>` : `<tr><th scope="row">${esc(r.label)}</th><td>${esc(r.value)}</td></tr>`))
    .join('');
  return `<div class="table-scroll"><table class="order-table">
<caption>${card.focus ? `답변 안에서 브랜드가 나온 순서(GenRank 원값)${merged ? '' : ', 가장 흔한 순서와 다른 서비스부터'}` : '답변이 인용한 첫 도메인(GenRank 원값)'}</caption>
<thead><tr><th scope="col">서비스</th><th scope="col">${head}</th></tr></thead>
<tbody>${rows}</tbody>
</table></div>`;
}

function markFocus(text: string, focus: string | null): string {
  const safe = esc(text);
  if (!focus) return safe;
  const name = esc(focus);
  return safe.split(name).join(`<strong>${name}</strong>`);
}

// 발췌는 처음 두 줄만 보이고 펼치기 버튼으로 연다. 스크립트가 없으면 전부 보인다.
function answerItem(card: Card, a: AnswerQuote, i: number): string {
  let body: string;
  if (a.status === 'empty') body = esc('이 서비스는 이번 주 이 질문에 AI 답변을 보이지 않았습니다.');
  else if (a.status === 'failed') body = esc('이번 주 이 서비스의 답변 수집이 실패로 기록되었습니다.');
  else body = markFocus(a.text, card.focus);
  const id = `ex-${i}`;
  const toggle =
    a.status === 'ok'
      ? `<button type="button" class="expand-btn" aria-expanded="false" aria-controls="${id}" hidden>발췌 펼치기</button>`
      : '';
  const cites = a.citations.length ? `<p class="cites">인용 도메인: ${a.citations.map(esc).join(', ')}</p>` : '';
  return `<li><h3>${esc(withModel(a.model, a.modelName))}</h3><p class="excerpt${a.status === 'ok' ? ' clamp' : ''}" id="${id}">${body}</p>${toggle}${cites}</li>`;
}

export function cardPage(site: Site, card: Card): string {
  const root = '../../../';
  const facts = `<div class="table-scroll"><table>
<caption>GenRank 원값과 자체 계산값을 구분해 적었습니다.</caption>
<thead><tr><th scope="col">항목</th><th scope="col">값</th><th scope="col">구분</th></tr></thead>
<tbody>${card.facts
    .map((f) => `<tr><th scope="row">${esc(f.label)}</th><td>${esc(f.value)}</td><td class="origin origin-${f.origin}">${ORIGIN_LABEL[f.origin]}</td></tr>`)
    .join('\n')}</tbody></table></div>`;

  const charts = [card.primary, ...card.related].filter((c): c is ChartSpec => c !== null);
  const chartHtml =
    charts.length === 0
      ? '<p class="state">이 카드의 근거 그래프를 그릴 자료가 이번 주 수집분에 없습니다.</p>'
      : charts.map((c, i) => figure(c, site.cfg, `f${i}-${card.id}`, card.week)).join('\n');

  let answers: string;
  if (!card.question) {
    answers = '<p class="state">이 카테고리의 질문 답변 원문은 이번 주 수집 대상에 들지 않았습니다.</p>';
  } else {
    answers = `<p>질문: <strong>${esc(card.question.text)}</strong>${card.question.regional ? ' (지역 질문)' : ''}</p>
${answerOrderTable(card)}
<ul class="answers">${card.answers.map((a, i) => answerItem(card, a, i)).join('\n')}</ul>
<p>답변은 짧게 발췌했습니다. 질문과 답변 전체는 <a href="${esc(card.categoryUrl)}" rel="noopener">GenRank.com의 ${esc(card.categoryName)} 페이지</a>에서 볼 수 있습니다.</p>`;
  }

  const quoteId = `quote-${card.id}`;
  return layout(site, {
    title: card.title,
    root,
    nav: 'none',
    week: card.week,
    description: `${card.body} 출처: GenRank.com`,
    body: `<div class="hero"><div class="wrap">
<p class="crumb"><a href="${root}weeks/${card.week}/index.html">${esc(card.week)} 주 리포트로 돌아가기</a></p>
<p class="kind-line">${esc(card.kindLabel)}, ${esc(card.categoryName)}, 측정 주 ${esc(card.week)}</p>
<h1>${esc(card.title)}</h1>
<p class="lead">${toneNames(card)}</p>
${versusBlock(card)}
</div></div>
<div class="wrap detail">
<section class="quote" aria-labelledby="${quoteId}-h">
<p class="meta" id="${quoteId}-h">기사에 옮겨 쓸 인용 문구(출처 포함)</p>
<p id="${quoteId}">${esc(card.quote)}</p>
<button type="button" class="copy-btn" data-target="${quoteId}" data-status="${quoteId}-s" hidden>인용 문구 복사</button><span class="copy-status" id="${quoteId}-s" aria-live="polite"></span>
</section>
<div class="detail-main">
<h2>근거 숫자</h2>
${facts}
<h2>근거 그래프</h2>
${chartHtml}
<h2>AI 서비스별 답변 발췌</h2>
${answers}
<h2>더 보기</h2>
<p><a href="${esc(card.categoryUrl)}" rel="noopener">GenRank.com의 ${esc(card.categoryName)} 순위 페이지</a>, <a href="${root}about.html">이 카드를 고른 기준</a></p>
<p class="src">출처: GenRank.com, 측정 주 ${esc(card.week)}</p>
</div></div>`,
  });
}

export function archivePage(site: Site): string {
  const weeks = [...site.weeks].reverse();
  const body =
    weeks.length === 0
      ? '<section class="state"><p>아직 만든 리포트가 없습니다.</p></section>'
      : `<ol class="weeks">${weeks
          .map((wb) => {
            const counts = KIND_ORDER.map((k) => `${KIND_LABEL[k]} ${wb.cards.filter((c) => c.kind === k).length}`).join(', ');
            const latest = site.latest?.week === wb.week ? ' (최신)' : '';
            const partial = wb.data.manifest?.status === 'partial' ? ' 수집이 일부만 끝난 주입니다.' : '';
            return `<li><h2><a href="weeks/${wb.week}/index.html">${esc(wb.week)} 주 리포트${latest}</a></h2>
<p class="meta">카드 ${wb.cards.length}장. ${counts}.${partial}</p>
${wb.cards.length ? `<ul>${wb.cards.slice(0, 3).map((c) => `<li><a href="weeks/${wb.week}/cards/${c.id}.html">${esc(c.title)}</a></li>`).join('')}</ul>` : '<p>기준을 넘은 이변이 없었던 주입니다.</p>'}
</li>`;
          })
          .join('\n')}</ol>`;
  return layout(site, {
    title: '지난 리포트',
    root: '',
    nav: 'archive',
    week: site.latest?.week ?? null,
    description: '주별 AI 추천 이변 리포트 목록. 출처: GenRank.com',
    body: `<div class="hero"><div class="wrap"><h1>지난 리포트</h1>
<p class="intro">측정 주마다 만든 리포트입니다. 각 리포트의 숫자는 그 주 GenRank.com 응답 기준이며 이후 정정은 반영하지 않습니다.</p></div></div>
<div class="wrap">${body}</div>`,
  });
}

export function aboutPage(site: Site): string {
  const c = site.cfg;
  const d = c.detect;
  const wb = site.latest;
  const total = wb?.data.categories?.total ?? 0;
  const targets = wb?.data.manifest?.targets.length ?? 0;
  const pct = (v: number) => `${Math.round(v * 100)}%`;
  const typeRows = Object.keys(TYPE_LABEL)
    .map((t) => `<tr><th scope="row">${TYPE_LABEL[t]}</th><td>${esc(t)}</td><td>${TYPE_HINT[t]}</td></tr>`)
    .join('');
  return layout(site, {
    title: '기준과 한계',
    root: '',
    nav: 'about',
    week: wb?.week ?? null,
    description: '이변을 고르는 기준, 자체 계산값 구분, 데이터 한계. 출처: GenRank.com',
    body: `<div class="hero"><div class="wrap"><h1>기준과 한계</h1>
<p class="intro">이 화면에서는 카드를 어떤 기준으로 고르는지, 어떤 숫자가 GenRank.com 원값이고 어떤 숫자가 자체 계산값인지, 무엇을 알 수 없는지를 설명합니다.</p></div></div>
<div class="wrap prose">

<h2>수집 범위</h2>
<p>GenRank.com은 매주 같은 질문을 AI 서비스 여러 곳에 묻고 답변에 나온 브랜드를 세어 카테고리별 순위를 산출합니다. 이 서비스는 GenRank의 측정 상태가 완료로 바뀐 뒤 그 주 응답을 받아 저장하고 화면을 미리 만듭니다.</p>
<ul>
<li>카테고리 전체(${wb ? `이번 주 ${formatInt(total)}개` : '전체'})의 1위를 카테고리 목록 응답으로 받아 지난주 저장분과 대조합니다. 지난주 저장분이 없는 첫 주에는 카테고리마다 순위표를 받아 거기에 적힌 지난주 순위로 대조합니다.${wb && wb.leaders.checked.size ? ` 이번 주는 ${formatInt(wb.leaders.checked.size)}개를 비교해 ${formatInt(wb.leaders.changes.length)}개에서 1위가 바뀌었습니다.${notChecked(wb)}` : ''}</li>
<li>1위가 바뀐 카테고리를 먼저 넣고, 나머지는 최상위 분류(제품, 서비스, 장소, 콘텐츠, 소프트웨어 등)마다 돌아가며 질문 수가 많은 순으로 채워 최대 ${c.collect.targetCount}개(예시 초기값, 조정 가능)를 세부 대상으로 고릅니다. 세부 대상마다 순위표, 순위 추이, AI 서비스별 언급 수, 이번 주와 지난주 인용 출처를 받습니다.${wb ? ` 이번 주 세부 대상은 ${formatInt(targets)}개입니다.` : ''}</li>
<li>지역 질문은 최대 ${c.collect.regionalLeafLimit}개 카테고리, ${c.collect.regionalQuestionLimit}개까지 받으며, 한 카테고리에 몰리지 않도록 카테고리마다 나눠 받습니다.</li>
<li>답변 원문은 카드 후보를 정한 뒤 받습니다. 대상은 최대 ${formatInt(c.cards.max * c.collect.cardQuestionsPerCard)}개(카드 최대 장수의 ${c.collect.cardQuestionsPerCard}배, 예시 초기값, 조정 가능) 카테고리이며, 답변 유무를 따지지 않고 고른 카드의 카테고리를 먼저 넣고 나머지 후보 카테고리를 중요도 순으로 채웁니다. 카테고리마다 대표 질문의 답변을 받고, 대표 질문의 답변이 모두 비었으면 다음 질문을 받습니다(카테고리마다 질문 ${c.collect.cardQuestionTries}개까지).</li>
<li>세부 대상에 들지 않은 카테고리는 1위 대조만 하므로 그 밖의 변화는 카드에 나오지 않습니다.</li>
</ul>

<h2>이변을 고르는 기준</h2>
<div class="table-scroll"><table>
<thead><tr><th scope="col">종류</th><th scope="col">기준(예시 초기값, 조정 가능)</th><th scope="col">사용 자료</th></tr></thead>
<tbody>
<tr><th scope="row">${KIND_LABEL.rank}</th><td>1위가 바뀐 경우, 상위 ${d.rank.topN}위 안에서 ${d.rank.bigMoveMin}계단 이상 움직인 경우, 지난주 순위가 없던 브랜드가 ${d.rank.newEntryMaxRank}위 안에 든 경우. 방법론 메이저 버전이 바뀐 주는 지난주와 비교하지 않으며, 4.x부터 7.x까지는 이어진 것으로 봅니다(API 문서 2.9.4).</td><td>순위표, 순위 추이</td></tr>
<tr><th scope="row">${KIND_LABEL.split}</th><td>상위 ${d.split.topN}위 브랜드의 서비스별 언급 비율 차이가 ${Math.round(d.split.minGap * 100)}%p 이상인 경우, 또는 한 서비스에서 ${pct(d.split.onlyHighMin)} 이상이고 나머지 서비스에서는 모두 ${pct(d.split.onlyLowMax)} 이하인 경우. 답변이 ${d.split.minTrials}건 미만인 서비스는 비율을 계산하지 않고, 두 서비스의 95% 신뢰구간이 겹치면 고르지 않습니다.</td><td>AI 서비스별 언급 수(최근 4주)</td></tr>
<tr><th scope="row">${KIND_LABEL.regional}</th><td>지역 질문에서 4주 언급 수 합이 가장 많은 지역 브랜드가 전국 ${d.regional.minNationalRank}위 이하(이름이 같은 전국 브랜드 기준)이거나 전국 순위표에 없는 경우. 같은 카테고리 지역 질문이 ${d.regional.minRegionsForPeerCompare}개 이상이면 다른 지역과 최다 언급이 다른 곳도 고릅니다. 4주 언급 수 합이 ${d.regional.minMentions}회 미만이면 제외합니다.</td><td>지역 목록, 지역 질문 결과, 전국 순위표</td></tr>
<tr><th scope="row">${KIND_LABEL.citation}</th><td>출처 유형 비중이 지난주보다 ${d.citation.minTypeShiftPt}%p 이상 움직인 경우, 가장 많이 인용된 도메인이 바뀐 경우. 비중 변화는 두 주의 95% 신뢰구간이 겹치지 않을 때만 봅니다. 답변이 ${d.citation.minAnswers}건 미만이면 제외합니다.</td><td>이번 주와 지난주 인용 출처</td></tr>
</tbody></table></div>

<h2>작은 표본의 비율 비교</h2>
<p>AI 서비스별 언급 수는 서비스마다 4주 동안 수십 회 질문하는 정도여서 표본이 작습니다. 예를 들어 32회 가운데 13회 언급된 비율 40.6%는 실제로는 25%에서 58% 사이일 수 있습니다. 그래서 비율마다 95% 신뢰구간(Wilson 점수 구간)을 계산하고, 비율 차이가 기준을 넘더라도 두 서비스의 구간이 겹치면 분열로 보지 않습니다. 출처 이동도 같은 방식으로, 출처 유형 비중의 이번 주와 지난주 구간이 겹치지 않을 때만 이동으로 봅니다. 카드 상세의 막대 위 가는 선이 이 구간이고, 옆에 "32회 중 13회" 같은 원값을 함께 적습니다.</p>

<h2>중요도와 카드 순서</h2>
<p>중요도 = 변동 크기 x 카테고리 관심도 x 순위 높이</p>
<ul>
<li>변동 크기: 1위 교체는 ${c.score.leaderChangeBase}에 직전 1위의 연속 1위 기간 1주마다 ${josa(String(c.score.leaderTenureStep), '을/를')} 더합니다(최대 ${c.score.leaderTenureCap}주). 순위 변동은 움직인 계단 수를 ${josa(String(c.score.moveDivisor), '으로/로')} 나눕니다. 분열은 비율 차이, 지역 이변은 전국 순위 차이, 출처 이동은 비중 변화(%p)를 ${josa(String(c.score.citationShiftDivisor), '으로/로')} 나눈 값입니다.</li>
<li>카테고리 관심도: GenRank가 주는 카테고리 질문 수(전국과 지역)에 로그를 적용해 ${c.score.interestFloor}에서 1 사이로 조정한 값입니다.</li>
<li>순위 높이: 1을 해당 브랜드 순위의 제곱근으로 나눈 값입니다. 특정 브랜드가 없는 카드는 ${c.score.rankHeightFallback}을 씁니다.</li>
<li>카드 수는 한 주에 ${c.cards.min}~${c.cards.max}장을 목표로 합니다. 후보가 있는 종류는 중요도가 높은 카드를 ${c.cards.minPerKind}장까지 먼저 넣고 나머지를 중요도 순으로 채우며, 종류별 상한(${KIND_ORDER.map((k) => `${KIND_LABEL[k]} ${c.cards.maxPerKind[k]}장`).join(', ')})과 한 카테고리 ${c.cards.maxPerCategory}장 상한을 지킵니다. 기준을 넘은 변화가 적은 주에는 카드가 그보다 적습니다.</li>
<li>답변 원문은 숫자 변화의 근거이므로, 발췌할 AI 답변이 없는 후보는 카드로 고르지 않습니다. 이 조건이 종류별 최소 장수보다 앞서므로, 답변을 받지 못한 종류는 카드가 최소 장수보다 적거나 없을 수 있습니다.</li>
</ul>

<h2>GenRank 원값과 자체 계산값</h2>
<ul>
<li>GenRank 원값: 순위, 지난주 순위, GenRank 점수, 언급 수, 답변 수, 인용한 답변 수, 질문 수, 답변 원문. API 응답의 숫자를 바꾸지 않고 그대로 적습니다.</li>
<li>자체 계산값: GenRank.com이 준 숫자를 바탕으로 이 서비스가 직접 계산한 값으로, GenRank.com의 결과가 아닙니다. 서비스별 언급 비율(언급 수 / 답변 수), 출처 유형 비중, 지역 질문의 4주 언급 합계, 연속 1위 기간, 중요도가 이에 해당합니다. GenRank API는 개수만 제공하고 비율을 제공하지 않으므로 화면의 비율은 모두 자체 계산값입니다.</li>
<li>추정: 지역 브랜드와 전국 브랜드는 GenRank에서 서로 다른 개체입니다. 둘을 같은 브랜드로 묶는 것은 지역 브랜드 이름에서 지역명을 뗀 뒤 전국 브랜드 이름과 대조한 결과이며 틀릴 수 있습니다.</li>
<li>카드 문장은 언어 모델로 만들지 않고 종류별 문장 틀에 API 숫자를 넣어 만듭니다. 따라서 화면의 GenRank 원값은 같은 주 API 응답과 같습니다.</li>
</ul>

<h2>읽을 때 주의할 점</h2>
<ul>
<li>AI 추천 빈도는 품질이나 판매 순위가 아닙니다. AI 서비스가 답변에서 어떤 브랜드를 얼마나 자주 언급했는지를 센 값입니다.</li>
<li>GenRank.com은 특정 브랜드를 보증하지 않으며, 이 서비스의 카드도 특정 브랜드를 추천하지 않습니다.</li>
<li>카드는 상위 일부 변화만 골라 보여 줍니다. 카테고리 전체 순위는 GenRank.com에서 확인할 수 있습니다.</li>
</ul>

<h2>데이터 한계</h2>
<ul>
<li>AI 서비스별 언급 수는 최근 4주를 합친 값이라 한 주의 변화가 늦게 드러날 수 있습니다.</li>
<li>순위표, 순위 추이, 서비스별 언급 수는 전국 기준만 있습니다. 지역은 질문 단위로만 볼 수 있습니다.</li>
<li>순위 추이는 API가 보관한 주(최대 ${c.collect.historyWeeks}주) 가운데 한 번이라도 상위 ${c.collect.historyTop}위에 든 브랜드만 받습니다. 그 브랜드가 ${c.collect.historyTop}위 밖으로 내려간 주의 순위도 함께 받으므로 그래프 세로축이 ${c.collect.historyTop}위보다 깊어질 수 있고, 순위 기록이 없는 주는 비워 둡니다.</li>
<li>2026-10-18 이전 주는 인용 출처의 서비스별 집계가 없어 출처 이동을 비교하지 않습니다.</li>
<li>지난주 순위가 없다는 것은 새로 들어왔거나 지난주와 비교할 수 없다는 뜻입니다(API 문서의 지난주 순위 항목 설명).</li>
<li>GenRank가 제때 응답하지 못해 이전에 계산해 둔 값을 보낸 경우(X-GenRank-Stale)는 화면 위쪽에 따로 알립니다.</li>
<li>하루 호출 한도 때문에 한 주의 수집이 하루에 끝나지 않을 수 있습니다. 이때는 받은 만큼으로 화면을 만들고 남은 카테고리를 다음 실행에 이어 받습니다.</li>
</ul>

<h2>출처 유형</h2>
<div class="table-scroll"><table>
<thead><tr><th scope="col">화면 표기</th><th scope="col">API 값</th><th scope="col">예</th></tr></thead>
<tbody>${typeRows}</tbody></table></div>

<h2>출처와 이용 조건</h2>
<ul>
<li>모든 숫자와 답변 원문의 출처는 GenRank.com입니다. 데이터 화면과 카드마다 "출처: GenRank.com"과 측정 주를 적습니다.</li>
<li>GenRank.com 데이터 이용 조건(<a href="${esc(c.site.termsUrl)}" rel="noopener">이용약관 3조</a>)에 따라 바꾼 값이나 일부만 발췌한 값이 GenRank.com의 결과처럼 보이지 않도록 자체 계산값을 구분해 적습니다. 답변 원문은 짧게 발췌한 뒤 GenRank.com 카테고리 페이지로 연결합니다.</li>
<li>답변 발췌는 굵게 표시, 링크 문법, 표 기호, 각주 번호, "[강조 표시 시작]" 같은 서식 기호와 주소 뒤의 추적용 꼬리표만 걷어 내고 표의 행은 칸을 쉼표로 이은 평문으로 바꾸며, 낱말은 바꾸지 않습니다.</li>
<li>GenRank.com의 측정 방법은 <a href="${esc(c.site.methodologyUrl)}" rel="noopener">방법론 페이지</a>에 있습니다.</li>
</ul>
</div>`,
  });
}
