import type { AnswerQuote, Card, ChartSpec, Fact } from '../cards/build.ts';
import type { Run } from '../api/types.ts';
import type { Config } from '../config.ts';
import type { WeekData } from '../data/load.ts';
import { isFirm, type BackedChange, type BackingReport, type CloseRace } from '../detect/backing.ts';
import type { LeaderBoard } from '../detect/leaders.ts';
import { KIND_LABEL, KIND_ORDER } from '../detect/types.ts';
import type { Status } from '../store/store.ts';
import { esc, fillTemplate } from '../util/html.ts';
import { withModel } from '../util/surface.ts';
import { formatInt, formatPct, formatPctRange, josa } from '../util/korean.ts';
import { addWeeks, formatKst, formatWeekLong, formatWeekShort } from '../util/week.ts';
import { barsSvg, rankLineSvg } from './svg.ts';

export type WeekBuild = {
  week: string;
  data: WeekData;
  cards: Card[];
  candidates: number;
  // 답변 원문이 있어 카드로 고를 수 있는 후보 수
  eligible: number;
  // 이번 주와 지난주의 1위 대조 결과
  leaders: LeaderBoard;
  // 새 1위를 AI 서비스 몇 곳이 뒷받침하는지
  backing: BackingReport;
  // 다음 주에 볼 접전
  watch: CloseRace[];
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

const sourceLine = (week: string) => `<p class="src">출처: GenRank.com, 측정 주 ${esc(week)}</p>`;

// 본문에서 오른 쪽과 내린 쪽의 이름에 그래프와 같은 색을 입힌다.
function toneNames(card: Card, text: string): string {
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

const COUNT_WORD = ['', '한', '두', '세', '네', '다섯', '여섯', '일곱', '여덟', '아홉', '열'];
const countWord = (n: number) => COUNT_WORD[n] ?? String(n);

// 새 1위와 지난주 1위 가운데 어느 AI가 어느 쪽을 더 많이 언급했는지 보이는 칸과 이름
function votes(card: Card): string {
  const b = card.backing;
  if (!b) return '';
  const line = (side: 'now' | 'prev' | 'tie', label: string, tone: string) => {
    const who = b.views.filter((v) => v.side === side);
    return who.length ? `<li class="${tone}"><b>${esc(label)} <span class="nb">${who.length}곳</span></b> ${who.map((v) => esc(v.name)).join(', ')}</li>` : '';
  };
  const order = { now: 0, tie: 1, prev: 2 };
  const cells = [...b.views].sort((x, y) => order[x.side] - order[y.side]).map((v) => `<i class="v-${v.side}"></i>`);
  return `<div class="votes"><p class="votes-bar" aria-hidden="true">${cells.join('')}</p>
<ul>${line('now', `${b.now} 우세`, 'up')}${line('prev', `${b.prev} 우세`, 'down')}${line('tie', '언급 수 같음', 'even')}</ul></div>`;
}

// 먼저 볼 변화 한 장. 첫 장은 넓은 화면에서 두 단을 모두 쓴다.
function leadCard(card: Card, root: string, cfg: Config, first: boolean): string {
  const wide = first ? { w: 580, h: 280 } : { w: 470, h: 190 };
  const mini = card.primary
    ? `<div class="mini"><div class="chart-sm">${chartSvg(card.primary, cfg, `s-${card.id}`, true)}</div><div class="chart-lg">${chartSvg(card.primary, cfg, `m-${card.id}`, true, false, wide)}</div></div>`
    : '';
  return `<li class="card" data-kind="${card.kind}"${first ? ' data-lead' : ''}>
<div class="card-text">
<h3><a href="${cardHref(card, root)}">${esc(card.title)}</a></h3>
<p class="body">${toneNames(card, card.summary)}</p>
${votes(card)}
</div>
${mini}
</li>`;
}

// 나머지 카드는 제목과 한 문장만 보인다.
function rowCard(card: Card, root: string): string {
  return `<li class="row-card" data-kind="${card.kind}"><p class="kind">${esc(card.kindLabel)}</p><div><h3><a href="${cardHref(card, root)}">${esc(card.title)}</a></h3><p>${esc(card.summary)}</p></div></li>`;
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
<p class="wall-read" aria-live="polite">칸 하나가 카테고리 하나이고, 붉은 칸은 1위가 바뀐 곳입니다. 칸을 가리키면 이름이 나옵니다.</p>
<details class="wall-list"><summary>1위가 바뀐 ${changes.length}곳 표로 보기</summary><div class="table-scroll"><table>
<caption>이번 주와 지난주 1위(GenRank 원값). 출처: GenRank.com, 측정 주 ${esc(wb.week)}</caption>
<thead><tr><th scope="col">카테고리</th><th scope="col">지난주 1위</th><th scope="col">이번 주 1위</th></tr></thead>
<tbody>${list}</tbody></table></div></details>
</section>`;
}

// 새 1위를 모든 AI 서비스가 더 많이 언급한 카테고리 수. 바뀐 곳의 대부분을 견줬을 때만 머리말에 쓴다.
function agreedCount(wb: WeekBuild): number | null {
  const { changed, services } = wb.backing;
  if (services < 2 || changed.length < wb.leaders.changes.length * 0.8) return null;
  return changed.filter((c) => c.backing.ahead === services).length;
}

function headline(wb: WeekBuild): string {
  const { checked, changes } = wb.leaders;
  if (checked.size === 0) return `${esc(wb.week)} 주 AI 추천 이변`;
  const agreed = changes.length ? agreedCount(wb) : null;
  if (agreed === null) return `AI 추천 1위, <br>${formatInt(checked.size)}곳 중 <span class="nb">${formatInt(changes.length)}곳 교체</span>`;
  return `AI 추천 1위 <span class="nb">${formatInt(changes.length)}곳 교체,</span> <br>${countWord(wb.backing.services)} AI가 모두 동의한 곳은 <span class="nb">${agreed === 0 ? '없음' : `${formatInt(agreed)}곳`}</span>`;
}

const INTRO = 'AI 추천 동향을 다루는 기자와 마케터를 위한 주간 리포트입니다. 이번 주 1위가 바뀐 곳을 찾고, 그 변화를 AI 몇 곳이 뒷받침하는지 확인합니다.';

// 새 1위의 근거: 바뀐 곳과 지킨 곳의 분포를 견주고, 근거가 넓은 교체와 엇갈린 교체를 나눠 보인다.
function backingSection(wb: WeekBuild, root: string, cfg: Config): string {
  const { changed, kept, services: n } = wb.backing;
  if (changed.length < 5 || n < 2) return '';
  const at = (list: number[], k: number) => list.filter((x) => x === k).length;
  const ahead = changed.map((c) => c.backing.ahead);
  const share = (list: number[], k: number) => (list.length ? at(list, k) / list.length : 0);
  const peak = Math.max(...Array.from({ length: n + 1 }, (_, k) => Math.max(share(ahead, k), share(kept, k))));
  const cell = (list: number[], k: number, cls: string) =>
    `<td class="${cls}"><span class="bar" style="width:${Math.round((share(list, k) / peak) * 100)}%"></span><span class="n">${at(list, k)}곳</span></td>`;
  const withKept = kept.length >= 20;
  const rows = Array.from({ length: n + 1 }, (_, i) => n - i)
    .map((k) => `<tr><th scope="row">${k === n ? `${n}곳 모두` : k === 0 ? '없음' : `${k}곳`}</th>${cell(ahead, k, 'b-new')}${withKept ? cell(kept, k, 'b-kept') : ''}</tr>`)
    .join('');
  const allNew = at(ahead, n);
  const allKept = at(kept, n);
  const compare = withKept
    ? ` 1위를 지킨 ${formatInt(kept.length)}곳에서는 ${formatInt(allKept)}곳(${formatPct(allKept / kept.length, 0)})에서 모든 AI가 1위를 2위보다 더 많이 언급했습니다.`
    : '';

  const byMargin = [...changed].sort((a, b) => b.backing.ahead - b.backing.behind - (a.backing.ahead - a.backing.behind) || b.backing.ahead - a.backing.ahead);
  const firm = byMargin.filter((c) => isFirm(c.backing)).slice(0, 5);
  const mixed = byMargin.filter((c) => c.backing.behind >= c.backing.ahead).reverse().slice(0, 5);
  const cardOf = new Map(wb.cards.filter((c) => c.backing).map((c) => [c.categoryKey, c]));
  const item = (c: BackedChange) => {
    const card = cardOf.get(c.key);
    const href = card ? cardHref(card, root) : esc(fillTemplate(cfg.site.categoryPageUrl, { key: c.key }));
    return `<li><a href="${href}"${card ? '' : ' rel="noopener"'}>${esc(wb.data.byKey.get(c.key)?.name_ko ?? c.key)}</a><span>${esc(c.prev)}에서 ${esc(josa(c.now, '으로/로'))}</span><b>${c.backing.ahead} 대 ${c.backing.behind}</b></li>`;
  };
  const list = (title: string, note: string, items: BackedChange[]) =>
    items.length ? `<div><h3>${title}</h3><p>${note}</p><ul class="pairs">${items.map(item).join('')}</ul></div>` : '';
  return `<section class="block" aria-labelledby="h-backing">
<h2 id="h-backing">새 1위를 뒷받침하는 AI</h2>
<p class="block-lead">새 1위를 지난주 1위보다 ${countWord(n)} AI가 모두 더 많이 언급한 곳은 ${formatInt(changed.length)}곳 중 ${allNew ? `${formatInt(allNew)}곳` : '한 곳도 없습'}${allNew ? '입' : ''}니다.${compare}</p>
<div class="backing">
<table class="back-table">
<caption>1위를 더 많이 언급한 AI 수별 카테고리 수(최근 4주, 한 번 차이도 셈, 자체 계산값). ${withKept ? '바뀐 곳은 지난주 1위와, 지킨 곳은 2위와 비교했습니다. 지킨 곳은 세부 자료를 받은 카테고리만 셌습니다.' : '지난주 1위와 비교했습니다.'}</caption>
<thead><tr><th scope="col">AI 수</th><th scope="col">1위가 바뀐 ${formatInt(changed.length)}곳</th>${withKept ? `<th scope="col">1위를 지킨 ${formatInt(kept.length)}곳</th>` : ''}</tr></thead>
<tbody>${rows}</tbody></table>
<div class="verdicts">
${list('기사로 쓸 만한 교체', '새 1위 쪽 AI가 절반을 넘고, 지난주 1위 쪽보다 두 곳 이상 많습니다.', firm)}
${list('한 주 더 볼 교체', '지난주 1위를 더 많이 언급한 AI가 여전히 더 많거나 같습니다.', mixed)}
</div>
</div>
${sourceLine(wb.week)}
</section>`;
}

// 먼저 볼 카드: 근거가 넓은 1위 교체를 분류마다 하나씩 고르고, 모자라면 중요도 순으로 채운다.
function leadCards(wb: WeekBuild, limit: number): Card[] {
  const groups = new Set<string>();
  const firm = wb.cards.filter((c) => {
    const g = groupOf(wb, c.categoryKey);
    if (!c.backing || !isFirm(c.backing) || groups.has(g)) return false;
    groups.add(g);
    return true;
  });
  return [...firm, ...wb.cards.filter((c) => !firm.includes(c))].slice(0, limit);
}

function watchSection(wb: WeekBuild, cfg: Config): string {
  if (wb.watch.length === 0) return '';
  return `<section class="block" aria-labelledby="h-watch">
<h2 id="h-watch">다음 주에 볼 접전</h2>
<p class="block-lead">1위와 2위의 점수 차가 가장 작은 ${wb.watch.length}곳입니다. ${esc(addWeeks(wb.week, 1))} 주 측정에서 1위가 바뀔 수 있습니다.</p>
<ul class="pairs watch">${wb.watch
    .map((r) => `<li><a href="${esc(fillTemplate(cfg.site.categoryPageUrl, { key: r.key }))}" rel="noopener">${esc(wb.data.byKey.get(r.key)?.name_ko ?? r.key)}</a><span>1위 ${esc(r.first)}, 2위 ${esc(r.second)}</span><b>차이 ${formatPct(r.gap)}</b></li>`)
    .join('')}</ul>
<p class="src">차이는 1위 점수 대비 비율(자체 계산값). 출처: GenRank.com, 측정 주 ${esc(wb.week)}</p>
</section>`;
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

  const leads = leadCards(wb, site.cfg.cards.lead);
  const rowOrder = (c: Card) => ['split', 'regional', 'citation', 'rank'].indexOf(c.kind);
  const rest = wb.cards.filter((c) => !leads.includes(c)).sort((a, b) => rowOrder(a) - rowOrder(b));
  const list =
    wb.cards.length === 0
      ? `<section class="state"><p>이번 주에는 기준을 넘은 이변이 없습니다. 기준값은 <a href="${o.root}about.html">기준과 한계</a>에 있습니다.</p></section>`
      : `<section class="block" aria-labelledby="h-lead">
<h2 id="h-lead">먼저 볼 변화</h2>
<ol class="cards">
${leads.map((c, i) => leadCard(c, o.root, site.cfg, i === 0)).join('\n')}
</ol>
${sourceLine(wb.week)}
</section>`;
  const more = rest.length
    ? `<section class="block" aria-labelledby="h-more">
<h2 id="h-more">그 밖의 변화</h2>
<ul class="rows">
${rest.map((c) => rowCard(c, o.root)).join('\n')}
</ul>
${sourceLine(wb.week)}
</section>`
    : '';

  return layout(site, {
    title: o.isIndex ? title : `${wb.week} 주 리포트`,
    root: o.root,
    nav: o.isIndex ? 'index' : 'archive',
    week: wb.week,
    description: `측정 주 ${wb.week}의 AI 추천 이변 ${wb.cards.length}건. 출처: GenRank.com`,
    body: `<div class="hero"><div class="wrap hero-grid">
<div class="hero-text"><h1>${headline(wb)}</h1>
<p class="intro">${INTRO}</p>
${statusBlock(site, wb, o.isIndex)}</div>
${leaderWall(wb, o.root, site.cfg)}
</div></div>
<div class="wrap">
${list}
${backingSection(wb, o.root, site.cfg)}
${more}
${o.isIndex ? watchSection(wb, site.cfg) : ''}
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

// 답변 두 개를 먼저 보인다: 카드 브랜드를 가장 앞에서 언급한 답과, 언급하지 않았거나 가장 뒤에서 언급한 답.
export function contrastAnswers(card: Card): { shown: AnswerQuote[]; rest: AnswerQuote[] } {
  const ok = card.answers.filter((a) => a.status === 'ok');
  const pos = (a: AnswerQuote) => a.focusRank ?? Infinity;
  const sorted = card.focus ? [...ok].sort((a, b) => pos(a) - pos(b)) : ok;
  const shown = sorted.length > 2 ? [sorted[0], sorted[sorted.length - 1]] : sorted;
  return { shown, rest: card.answers.filter((a) => !shown.includes(a)) };
}

const positionNote = (card: Card, a: AnswerQuote) =>
  a.status !== 'ok' || !card.focus ? '' : a.focusRank === null ? `${card.focus} 언급 없음` : `${card.focus} ${a.focusRank}번째 언급`;

// AI 서비스마다 새 1위와 지난주 1위의 언급 수를 나란히 적는다. 더 많은 쪽에 색을 입힌다.
function backingTable(card: Card): string {
  const b = card.backing;
  if (!b) return '';
  const rows = b.views
    .map((v) => `<tr><th scope="row">${esc(v.name)}</th><td class="num${v.side === 'now' ? ' win-up' : ''}">${v.now}회</td><td class="num${v.side === 'prev' ? ' win-down' : ''}">${v.prev}회</td></tr>`)
    .join('');
  return `<h2>AI별 언급 수</h2>
<div class="table-scroll"><table class="backing-table"><caption>최근 4주 답변에서 언급한 횟수(GenRank 원값, AI마다 답변 ${Math.max(...b.views.map((v) => v.trials))}건). 많은 쪽을 굵게 적었습니다.</caption>
<thead><tr><th scope="col">AI 서비스</th><th scope="col">${esc(b.now)}</th><th scope="col">${esc(b.prev)}</th></tr></thead>
<tbody>${rows}</tbody></table></div>`;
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
  const cites = a.citations.length ? `<p class="cites">인용한 사이트: ${a.citations.map(esc).join(', ')}</p>` : '';
  return `<li><h3>${esc(withModel(a.model, a.modelName))}${positionNote(card, a) ? ` <span>${esc(positionNote(card, a))}</span>` : ''}</h3><p class="excerpt${a.status === 'ok' ? ' clamp' : ''}" id="${id}">${body}</p>${toggle}${cites}</li>`;
}

export function cardPage(site: Site, card: Card): string {
  const root = '../../../';
  const facts = `<div class="table-scroll"><table>
<caption>GenRank 원값과 자체 계산값을 구분해 적었습니다.</caption>
<thead><tr><th scope="col">항목</th><th scope="col">값</th><th scope="col">구분</th></tr></thead>
<tbody>${card.facts
    .map((f) => `<tr><th scope="row">${esc(f.label)}</th><td>${esc(f.value)}</td><td class="origin origin-${f.origin}">${ORIGIN_LABEL[f.origin]}</td></tr>`)
    .join('\n')}</tbody></table></div>`;

  const primary = card.primary
    ? figure(card.primary, site.cfg, `f0-${card.id}`, card.week)
    : '<p class="state">이 카드의 근거 그래프를 그릴 자료가 이번 주 수집분에 없습니다.</p>';
  const related = card.related.map((c, i) => figure(c, site.cfg, `f${i + 1}-${card.id}`, card.week)).join('\n');

  let answers: string;
  if (!card.question) {
    answers = '<p class="state">이 카테고리의 질문 답변 원문은 이번 주 수집 대상에 들지 않았습니다.</p>';
  } else {
    const { shown, rest } = contrastAnswers(card);
    answers = `<p class="asked">"${esc(card.question.text)}"</p>
<ul class="answers">${shown.map((a, i) => answerItem(card, a, i)).join('\n')}</ul>
${rest.length ? `<details><summary>나머지 ${countWord(rest.length)} 곳의 답변 보기</summary><ul class="answers">${rest.map((a, i) => answerItem(card, a, i + shown.length)).join('\n')}</ul></details>` : ''}
<p class="src">답변은 짧게 발췌했습니다. 전체 답변과 순위는 <a href="${esc(card.categoryUrl)}" rel="noopener">GenRank.com의 ${esc(card.categoryName)} 페이지</a>에 있습니다.</p>`;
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
<p class="lead">${toneNames(card, card.body)}</p>
${versusBlock(card)}
</div></div>
<div class="wrap detail">
<section class="quote" aria-labelledby="${quoteId}-h">
<p class="meta" id="${quoteId}-h">기사에 옮겨 쓸 문구</p>
<p id="${quoteId}">${esc(card.quote)}</p>
<button type="button" class="copy-btn" data-target="${quoteId}" data-status="${quoteId}-s" hidden>인용 문구 복사</button><span class="copy-status" id="${quoteId}-s" aria-live="polite"></span>
</section>
<div class="detail-main">
${primary}
${backingTable(card)}
<h2>실제 답변</h2>
${answers}
<details class="more"><summary>계산에 쓴 숫자와 다른 그래프 보기</summary>
${facts}
${related}
<p><a href="${root}about.html">이 카드를 고른 기준</a></p>
</details>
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
  const targets = wb?.data.manifest?.targets.length ?? 0;
  const pct = (v: number) => `${Math.round(v * 100)}%`;
  const checkedLine =
    wb && wb.leaders.checked.size
      ? ` 이번 주에는 ${formatInt(wb.leaders.checked.size)}곳을 비교해 ${formatInt(wb.leaders.changes.length)}곳에서 1위가 바뀌었습니다.${notChecked(wb)}`
      : '';
  return layout(site, {
    title: '기준과 한계',
    root: '',
    nav: 'about',
    week: wb?.week ?? null,
    description: '이변을 고르는 기준, 자체 계산값 구분, 데이터 한계. 출처: GenRank.com',
    body: `<div class="hero"><div class="wrap"><h1>기준과 한계</h1>
<p class="intro">기사에 쓰기 전에 알아야 할 네 가지를 먼저 적고, 세부 기준은 아래에 접어 두었습니다.</p></div></div>
<div class="wrap prose">

<h2>AI 추천 1위는 품질 1위가 아닙니다</h2>
<p>GenRank.com은 매주 같은 질문을 AI 서비스 여러 곳에 묻고, 답변에 나온 브랜드를 세어 카테고리별 순위를 냅니다. 순위는 AI가 얼마나 자주 추천했는지를 나타낼 뿐 품질이나 판매량을 나타내지 않습니다. GenRank.com과 이 서비스는 특정 브랜드를 보증하지 않습니다.</p>

<h2>1위가 바뀌어도 AI들의 의견은 다를 수 있습니다</h2>
<p>1위가 바뀐 카테고리마다 새 1위와 지난주 1위의 최근 4주 언급 수를 AI 서비스별로 비교합니다. 새 1위가 한 번이라도 더 많이 언급된 AI를 '새 1위를 뒷받침하는 AI'로 셉니다. 순위는 언급 수에 서비스별 가중치 등을 반영한 점수로 정해지므로, 새 1위를 더 많이 언급한 AI가 절반이 안 되는 경우도 있습니다. 새 1위 쪽 AI가 절반을 넘고 지난주 1위 쪽보다 두 곳 이상 많으면 '기사로 쓸 만한 교체', 지난주 1위 쪽이 더 많거나 같으면 '한 주 더 볼 교체'로 나눕니다. 한 번 차이도 세므로 카드의 AI별 언급 수를 함께 확인해 주세요.</p>

<h2>작은 차이는 우연일 수 있습니다</h2>
<p>AI 서비스 하나에 묻는 횟수는 카테고리마다 4주 동안 수십 회입니다. 32회 가운데 13회 언급된 브랜드의 실제 비율은 25%에서 58% 사이일 수 있습니다. 그래서 AI 서비스 간 분열과 인용 비중 변화는 95% 신뢰구간이 겹치지 않는 차이만 카드로 올립니다.</p>

<h2>이 서비스가 계산한 숫자는 따로 표시합니다</h2>
<p>순위, 점수, 언급 수, 답변 원문은 GenRank 원값입니다. 비율, 합계, 연속 1위 기간, 뒷받침하는 AI 수, 중요도는 자체 계산값이며 GenRank.com의 결과가 아닙니다. 카드 문장은 언어 모델 없이 정해진 문장 틀에 숫자를 넣어 만듭니다. 따라서 화면의 GenRank 원값은 같은 주 API 응답과 같습니다.</p>

<details><summary>카드를 고르는 세부 기준</summary>
<div class="table-scroll"><table>
<thead><tr><th scope="col">종류</th><th scope="col">기준(예시 초기값, 조정 가능)</th></tr></thead>
<tbody>
<tr><th scope="row">${KIND_LABEL.rank}</th><td>1위 교체, 상위 ${d.rank.topN}위 안에서 ${d.rank.bigMoveMin}계단 이상 이동, 지난주 순위가 없던 브랜드의 ${d.rank.newEntryMaxRank}위 안 진입. 측정 방법의 큰 버전이 바뀐 주는 비교하지 않습니다.</td></tr>
<tr><th scope="row">${KIND_LABEL.split}</th><td>상위 ${d.split.topN}위 브랜드의 서비스별 언급 비율 차이가 ${Math.round(d.split.minGap * 100)}%p 이상이거나, 한 서비스에서만 ${pct(d.split.onlyHighMin)} 이상이고 나머지는 모두 ${pct(d.split.onlyLowMax)} 이하인 경우. 답변이 ${d.split.minTrials}건 미만인 서비스는 제외합니다.</td></tr>
<tr><th scope="row">${KIND_LABEL.regional}</th><td>지역 질문에서 가장 많이 언급된 브랜드가 전국 ${d.regional.minNationalRank}위 이하이거나 전국 순위에 없는 경우. 4주 언급 수가 ${d.regional.minMentions}회 미만이면 제외합니다. 지역 브랜드와 전국 브랜드는 이름으로 대조한 추정입니다.</td></tr>
<tr><th scope="row">${KIND_LABEL.citation}</th><td>인용한 사이트 유형의 비중이 지난주보다 ${d.citation.minTypeShiftPt}%p 이상 움직이거나, 가장 많이 인용된 사이트가 바뀐 경우. 답변이 ${d.citation.minAnswers}건 미만이면 제외합니다.</td></tr>
</tbody></table></div>
<p>기준을 넘은 변화는 중요도(변동 크기 x 카테고리 관심도 x 순위 높이) 순으로 최대 ${c.cards.max}장까지 고릅니다. 1위 교체는 직전 1위가 오래 지켰을수록, 새 1위 쪽 AI가 지난주 1위 쪽보다 많을수록 중요도가 높습니다. 관심도는 GenRank의 카테고리 질문 수로 계산합니다. 한 종류에 몰리지 않도록 종류마다 상한을 두며, 보여 줄 AI 답변이 없는 변화는 제외합니다.</p>
</details>

<details><summary>수집 범위와 데이터 한계</summary>
<ul>
<li>순위가 있는 모든 카테고리의 1위를 지난주와 비교합니다.${checkedLine}</li>
<li>세부 자료는 1위가 바뀐 카테고리를 먼저 받고, 나머지는 분류마다 질문이 많은 순으로 받습니다.${wb ? ` 이번 주는 ${formatInt(targets)}곳입니다.` : ''} 그 밖의 카테고리에서는 1위 교체만 확인합니다.</li>
<li>AI 서비스별 언급 수는 최근 4주 합계여서 한 주의 변화가 늦게 드러날 수 있습니다.</li>
<li>지역 자료는 질문 단위로만 있으며 최대 ${c.collect.regionalQuestionLimit}개 질문을 받습니다.</li>
<li>순위 추이는 최대 ${c.collect.historyWeeks}주이며, 순위 기록이 없는 주는 비워 둡니다.</li>
<li>하루 호출 한도에 닿으면 받은 만큼만 보이고 다음 날 이어 받습니다. 이때는 화면 위쪽에 알립니다.</li>
</ul>
</details>

<h2>출처와 이용 조건</h2>
<p>모든 숫자와 답변 원문의 출처는 GenRank.com입니다. <a href="${esc(c.site.termsUrl)}" rel="noopener">이용약관 3조</a>에 따라 출처와 측정 주를 적고, 답변은 서식 기호만 걷어 내 짧게 발췌합니다. 측정 방법은 GenRank.com의 <a href="${esc(c.site.methodologyUrl)}" rel="noopener">방법론 페이지</a>에 있습니다.</p>
</div>`,
  });
}
