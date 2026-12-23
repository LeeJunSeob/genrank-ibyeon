import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, readdirSync, rmSync, statSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { config } from '../src/config.ts';
import { prepareSite, writeSite } from '../src/render/site.ts';
import { cardPage, contrastAnswers, reportPage } from '../src/render/pages.ts';
import { rankLineSvg, barsSvg, approxWidth, spreadLabels, LABEL_MAX } from '../src/render/svg.ts';
import { Store } from '../src/store/store.ts';
import { cleanAnswer, excerptAround } from '../src/cards/excerpt.ts';
import { josa } from '../src/util/korean.ts';
import type { CategoryMatrixResponse } from '../src/api/types.ts';
import { backingOf } from '../src/detect/backing.ts';
import { calcSubject } from '../src/cards/templates.ts';
import { anomalyId, safeName, uniqueCardIds } from '../src/detect/score.ts';
import type { Anomaly } from '../src/detect/types.ts';
import { parseDotenv } from '../src/util/env.ts';
import { surfaceLabel, withModel } from '../src/util/surface.ts';

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });
}

const site = prepareSite(new Store('fixtures'), config);

test('예시 데이터로 만든 이번 주 리포트에 카드 네 종류가 모두 나온다', () => {
  const latest = site.latest!;
  assert.equal(latest.week, '2026-12-13');
  assert.ok(latest.cards.length >= config.cards.min && latest.cards.length <= config.cards.max);
  assert.deepEqual([...new Set(latest.cards.map((c) => c.kind))].sort(), ['citation', 'rank', 'regional', 'split']);
  for (let i = 1; i < latest.cards.length; i++) assert.ok(latest.cards[i - 1].importance >= latest.cards[i].importance);
});

test('카드 숫자는 같은 주 API 응답 값과 같다', () => {
  const card = site.latest!.cards.find((c) => c.id === 'rank-leader-apps-video-streaming-movielab')!;
  const rk = site.latest!.data.category('apps-video-streaming').rankings!;
  const row = rk.rankings.find((r) => r.slug === 'movielab')!;
  assert.ok(card.body.includes(row.name) && card.versus[0].before === `지난주 ${row.previous_rank}위`);
  assert.ok(card.facts.some((f) => f.origin === 'genrank' && f.value === `${row.rank}위`));
});

test('정적 사이트: 모든 데이터 화면에 출처와 측정 주, 예시 데이터 띠가 있다', () => {
  const out = mkdtempSync(join(tmpdir(), 'genrank-site-'));
  writeSite(site, out);
  const pages = walk(out).filter((p) => p.endsWith('.html'));
  assert.ok(pages.length > 10);
  for (const p of pages) {
    const html = readFileSync(p, 'utf8');
    assert.ok(html.includes('출처: GenRank.com'), `${p}에 출처 표기가 없습니다`);
    assert.ok(html.includes('예시 데이터로 만든 화면'), `${p}에 예시 데이터 띠가 없습니다`);
    assert.ok(!/NaN|undefined/.test(html), `${p}에 NaN 또는 undefined가 있습니다`);
  }
  const index = readFileSync(join(out, 'index.html'), 'utf8');
  assert.ok(index.includes('측정 주 <strong>2026-12-13</strong>'));
  assert.ok(index.includes('2026-12-20 주 측정이 진행 중입니다'));
  assert.ok(existsSync(join(out, 'assets', 'style.css')));
  assert.ok(readFileSync(join(out, 'assets', 'style.css'), 'utf8').includes('--accent'));
  rmSync(out, { recursive: true, force: true });
});

test('화면 문구에 줄표, 가운뎃점, 이모지를 쓰지 않는다', () => {
  const out = mkdtempSync(join(tmpdir(), 'genrank-site-'));
  writeSite(site, out);
  for (const p of walk(out).filter((x) => x.endsWith('.html'))) {
    const text = readFileSync(p, 'utf8').replace(/<[^>]+>/g, ' ');
    assert.ok(!/[\u2014\u2013\u00b7\u2022]/.test(text), `${p}에 줄표나 가운뎃점이 있습니다`);
    assert.ok(!/\p{Extended_Pictographic}/u.test(text), `${p}에 이모지가 있습니다`);
  }
  rmSync(out, { recursive: true, force: true });
});

test('빈 결과와 데이터 없음 상태를 따로 보인다', () => {
  const latest = site.latest!;
  const empty = reportPage(site, { ...latest, cards: [], candidates: 0, eligible: 0 }, { root: '', isIndex: true });
  assert.ok(empty.includes('기준을 넘은 이변이 없습니다'));
  const none = reportPage({ ...site, weeks: [], latest: null }, null, { root: '', isIndex: true });
  assert.ok(none.includes('아직 확정된 측정 주의 자료가 없습니다'));
  assert.ok(none.includes('측정 진행 중'));
});

test('일부만 수집한 주와 지연 응답을 화면에 알린다', () => {
  const latest = site.latest!;
  const data = { ...latest.data, manifest: { ...latest.data.manifest!, status: 'partial' as const }, stale: ['categories.json'] };
  const html = reportPage(site, { ...latest, data }, { root: '', isIndex: true });
  assert.ok(html.includes('수집이 일부만 끝났습니다'));
  assert.ok(html.includes('이전에 계산해 둔 값을 보낸 경우가 1건'));
});

test('순위선은 방법론이 끊긴 곳에서 선을 나누고 점선을 긋는다', () => {
  const svg = rankLineSvg(
    {
      type: 'rankLine',
      title: '시험',
      caption: '',
      weeks: ['2026-06-21', '2026-06-28', '2026-07-05', '2026-07-12'],
      versions: ['3.6', '3.6', '4.3', '4.3'],
      series: [{ name: '가', ranks: [1, 2, 2, 1], role: 'focus' }],
      maxRank: 10,
    },
    { compact: false, continuity: config.detect.methodologyContinuity, id: 't' },
  );
  assert.equal((svg.match(/class="brk"/g) ?? []).length, 1);
  const d = /class="ln ln-focus" d="([^"]+)"/.exec(svg)![1];
  assert.equal((d.match(/M/g) ?? []).length, 2);
  assert.ok(svg.includes('방법론 변경'));
});

test('막대 그래프는 값과 지난주 값을 함께 그린다', () => {
  const svg = barsSvg(
    {
      type: 'bars',
      title: '시험',
      caption: '',
      unit: 'pct',
      rows: [{ label: '디렉터리', value: 0.49, prev: 0.18, ci: [0.4, 0.58], note: '', role: 'focus' }],
      legend: { now: '이번 주', prev: '지난주' },
    },
    { compact: false, continuity: [], id: 'b' },
  );
  assert.ok(svg.includes('49.0% (지난주 18.0%)'));
  assert.equal((svg.match(/class="bar-prev"/g) ?? []).length, 2);
  assert.equal((svg.match(/class="ci"/g) ?? []).length, 1);
});

test('조사는 받침에 맞춰 고른다', () => {
  assert.equal(josa('무비랩', '이/가'), '무비랩이');
  assert.equal(josa('모아카드', '이/가'), '모아카드가');
  assert.equal(josa('디렉터리', '으로/로'), '디렉터리로');
  assert.equal(josa('언론', '으로/로'), '언론으로');
  assert.equal(josa('포털', '으로/로'), '포털로');
  assert.equal(josa('49.0%', '으로/로'), '49.0%로');
  assert.equal(josa('ChatGPT', '과/와'), 'ChatGPT와');
  assert.equal(josa('onganglawyer.co.kr', '으로/로'), 'onganglawyer.co.kr로');
  assert.equal(josa('blog.naver.com', '으로/로'), 'blog.naver.com으로');
});

test('답변 발췌는 브랜드 이름 둘레만 짧게 떼어 낸다', () => {
  const text = '처음 문장입니다. '.repeat(20) + '여기에 맞닿음이 나옵니다. ' + '끝 문장입니다. '.repeat(20);
  const ex = excerptAround(text, '맞닿음', 80);
  assert.ok(ex.found);
  assert.ok(ex.text.includes('맞닿음'));
  assert.ok(ex.text.length <= 90);
  assert.equal(excerptAround('짧은 답변', '없는이름', 80).found, false);
  assert.equal(excerptAround('일산에서는 포레스트아웃팅스를 추천해요.', '포레스트 아웃팅스', 80).found, true);
  // 문장이 찾는 이름으로 시작하면 그 이름을 잘라 내지 않는다
  const head = `${'앞 문장입니다. '.repeat(20)}셀린느 (Celine) 로고가 과하지 않은 편입니다. ${'뒤 문장입니다. '.repeat(20)}`;
  assert.match(excerptAround(head, '셀린느', 140).text, /^… 셀린느 \(Celine\)/);
});

test('답변 발췌: 서식 기호와 주소의 추적 꼬리만 걷어 내고 낱말은 바꾸지 않는다', () => {
  const raw = [
    '### 추천 목록[1] [2]',
    '',
    '**무비랩**은 [강조 표시 시작] 요금이 낮다 [강조 표시 끝] 는 평이 많다. [1, 2, 3]',
    '- 자세한 내용은 ([movielab.example](https://movielab.example/plan?utm_source=openai)) 참고',
    '- 상품 [[무비랩] 연간 이용권](https://shop.example/item?p=1&utm_medium=ai&tr=x) 있음',
    '주소 https://news.example/a?utm_source=openai 와 https://news.example/b?id=3&utm_campaign=x',
    '',
    '| 이름 | 특징 | 지역 |',
    '|---|:---:|---|',
    '| 무비랩 | 요금이 낮음 | - |',
    '| 온스크린 | 작품 수가 많음 | 서울 |',
    '',
    '---',
    '> 인용한 문장이다.',
  ].join('\n');
  const t = cleanAnswer(raw);
  for (const mark of ['**', '###', '|', '---', '[강조 표시', '](', '[1]', '[1, 2, 3]', 'utm_', '> ']) {
    assert.ok(!t.includes(mark), `${mark}가 남았습니다: ${t}`);
  }
  // 낱말은 그대로 남는다
  for (const word of ['추천 목록', '무비랩은', '요금이 낮다', '(movielab.example)', '[무비랩] 연간 이용권', 'https://news.example/a', 'https://news.example/b?id=3', '인용한 문장이다.']) {
    assert.ok(t.includes(word), `${word}가 사라졌습니다: ${t}`);
  }
  // 표의 머리 행은 빼고, 내용 행은 칸을 쉼표로 이은 평문이 된다
  assert.ok(!t.includes('이름, 특징'));
  assert.ok(t.includes('무비랩, 요금이 낮음.'));
  assert.ok(t.includes('온스크린, 작품 수가 많음, 서울.'));
  // 밑줄이 든 낱말은 지우지 않는다
  assert.equal(cleanAnswer('snake_case 표기'), 'snake_case 표기');
  // 발췌에도 같은 처리가 들어간다
  assert.ok(!excerptAround(raw, '온스크린', 80).text.includes('|'));
});

test('순위 추이 설명은 그린 범위(한 번이라도 상위 10위에 든 브랜드)를 적는다', () => {
  const cards = site.latest!.cards;
  const specs = cards.flatMap((c) => [c.primary, ...c.related]).filter((s) => s?.type === 'rankLine');
  assert.ok(specs.length > 0);
  for (const s of specs) assert.ok(s!.caption.includes(`한 번이라도 상위 ${config.collect.historyTop}위에 든 브랜드`), s!.caption);
  const html = cardPage(site, cards.find((c) => c.primary?.type === 'rankLine')!);
  assert.ok(html.includes('빈칸은 순위 기록이 없는 주'));
});

test('카드 파일 이름: 한글이 빠진 자리의 줄표를 하나로 줄이고 앞뒤 줄표를 없애며, 같은 주에 겹치면 짧은 해시로 구분한다', () => {
  assert.equal(safeName('rank-leader-services-health-mental-마음 숲 1577-0199'), 'rank-leader-services-health-mental-1577-0199');
  assert.equal(safeName('rank-leader-services-health-dermatology-차앤박피부과'), 'rank-leader-services-health-dermatology');
  const split = (slug: string) => ({ kind: 'split', categoryKey: 'services-fitness-gyms', entity: { slug } }) as unknown as Anomaly;
  const citation = { kind: 'citation', categoryKey: 'services-legal-criminal' } as unknown as Anomaly;
  const ids = uniqueCardIds([split('강남짐'), split('역삼짐'), citation]);
  assert.equal(anomalyId(split('강남짐')), 'split-services-fitness-gyms');
  assert.match(ids[0], /^split-services-fitness-gyms-[0-9a-f]{6}$/);
  assert.match(ids[1], /^split-services-fitness-gyms-[0-9a-f]{6}$/);
  assert.notEqual(ids[0], ids[1]);
  assert.equal(ids[2], 'citation-services-legal-criminal');
  // 순서가 바뀌어도 같은 카드는 같은 이름을 받는다
  assert.equal(uniqueCardIds([split('역삼짐'), split('강남짐')])[1], ids[0]);
});

test('정적 사이트: 카드 파일 이름은 영문 소문자, 숫자, 줄표 하나로만 이어지고 내부 링크는 모두 있는 파일을 가리킨다', () => {
  const out = mkdtempSync(join(tmpdir(), 'genrank-links-'));
  writeSite(site, out);
  const files = walk(out);
  const cards = files.filter((p) => /[\\/]cards[\\/]/.test(p)).map((p) => p.split(/[\\/]/).pop()!);
  assert.ok(cards.length > 0);
  for (const f of cards) assert.match(f, /^[a-z0-9]+(-[a-z0-9]+)*\.html$/);
  for (const p of files.filter((x) => x.endsWith('.html'))) {
    const html = readFileSync(p, 'utf8');
    for (const m of html.matchAll(/href="([^"#:]+\.(?:html|css))"/g)) {
      assert.ok(existsSync(join(p, '..', m[1])), `${p}의 링크 ${m[1]}가 가리키는 파일이 없습니다`);
    }
  }
  rmSync(out, { recursive: true, force: true });
});

test('인용 문구 꼬리말에는 그 카드 본문에 실제로 들어간 자체 계산값만 적는다', () => {
  const cards = site.latest!.cards;
  const byTemplate = (t: string) => cards.find((c) => c.template === t);
  const leader = byTemplate('rank-leader')!;
  assert.ok(leader.quote.includes('AI별 언급 수 비교'), leader.quote);
  assert.equal(leader.quote.includes('연속 1위 기간'), /주 연속/.test(leader.body), leader.quote);
  const regional = cards.find((c) => c.kind === 'regional')!;
  assert.ok(regional.quote.includes('4주 언급 수 합계와 지역명을 뗀 이름 대조(추정)은 AI 추천 이변 노트의 자체 계산값'), regional.quote);
  const citation = cards.find((c) => c.kind === 'citation')!;
  assert.ok(/출처 유형별 인용 비중은|\(출처: GenRank\.com, 측정 주 [0-9-]+\)$/.test(citation.quote), citation.quote);
  for (const c of cards) {
    assert.ok(!c.quote.includes('비율과 합계는'), c.quote);
    if (c.template === 'split-gap' || c.template === 'rank-new' || c.template === 'citation-domain') {
      assert.match(c.quote, /\(출처: GenRank\.com, 측정 주 [0-9-]+\)$/);
    }
  }
  assert.equal(calcSubject(['연속 1위 기간']), '연속 1위 기간은');
  assert.equal(calcSubject(['서비스별 언급 비율', '두 서비스의 차이']), '서비스별 언급 비율과 두 서비스의 차이는');
  assert.equal(calcSubject([]), '');
});

test('화면에 API 필드 이름과 "업종"을 쓰지 않고, 교정한 문안을 쓴다', () => {
  const out = mkdtempSync(join(tmpdir(), 'genrank-copy-'));
  writeSite(site, out);
  for (const p of walk(out).filter((x) => x.endsWith('.html'))) {
    const text = readFileSync(p, 'utf8').replace(/<script[\s\S]*?<\/script>/g, ' ').replace(/<[^>]+>/g, ' ');
    for (const word of ['cells_4w', 'history', 'previous_rank', '/runs', '/categories', 'completed', '업종', '95% 구간', '수치 표로', '도메인', '이전에 계산한']) {
      assert.ok(!text.includes(word), `${p}에 '${word}'가 있습니다`);
    }
    assert.ok(!/[0-9.]+%에서 [0-9.]+%(<\/td>|\))/.test(readFileSync(p, 'utf8')), `${p}에 신뢰구간을 'a%에서 b%'로 적은 곳이 있습니다`);
  }
  const about = readFileSync(join(out, 'about.html'), 'utf8');
  assert.ok(about.includes('따라서 화면의 GenRank 원값은 같은 주 API 응답과 같습니다.'));
  // 세부 기준은 접어 두고, 꼭 알아야 할 것만 펼쳐 둔다
  const open = about.slice(about.indexOf('<main'), about.indexOf('</main>')).replace(/<details>[\s\S]*?<\/details>/g, '').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ');
  assert.ok(open.length < 1300, `펼친 글이 ${open.length}자입니다`);
  rmSync(out, { recursive: true, force: true });
});

test('.env는 따옴표와 주석을 처리해 읽는다', () => {
  const env = parseDotenv('# 주석\nGENRANK_API_KEY="abc"\nGENRANK_PER_MINUTE=12 # 메모\n');
  assert.equal(env.GENRANK_API_KEY, 'abc');
  assert.equal(env.GENRANK_PER_MINUTE, '12');
});

function buildSite(): { index: string; out: string } {
  const out = mkdtempSync(join(tmpdir(), 'genrank-site-'));
  writeSite(site, out);
  return { index: readFileSync(join(out, 'index.html'), 'utf8'), out };
}

test('첫 화면: 먼저 볼 카드는 정한 수만 크게, 나머지는 한 줄로 두고 묶음마다 출처를 적는다', () => {
  const { index, out } = buildSite();
  const n = site.latest!.cards.length;
  const lead = Math.min(n, config.cards.lead);
  assert.equal((index.match(/<li class="card"/g) ?? []).length, lead);
  assert.equal((index.match(/class="mini"/g) ?? []).length, lead);
  assert.equal((index.match(/<li class="row-card"/g) ?? []).length, n - lead);
  const blocks = index.split('<section class="block"').slice(1);
  assert.ok(blocks.length >= 2);
  for (const b of blocks) assert.match(b, /출처: GenRank.com, 측정 주 2026-12-13/);
  const order = ['id="h-lead"', 'id="h-more"'].map((x) => index.indexOf(x));
  assert.ok(order[0] > 0 && order[0] < order[1]);
  rmSync(out, { recursive: true, force: true });
});

test('첫 화면 머리말은 짧고 측정 상태는 한 줄 요약 뒤에 접혀 있다', () => {
  const { index, out } = buildSite();
  const intro = /<p class="intro">([^<]+)<\/p>/.exec(index)![1];
  assert.ok(intro.length <= 100, `소개 문단이 ${intro.length}자입니다`);
  assert.match(index, /<details class="status"><summary>측정 주 <strong>2026-12-13<\/strong> 확정, <span class="notice">2026-12-20 주 측정 중<\/span><\/summary>/);
  // 접어 둔 상태 설명과 1위 교체 표를 뺀, 첫 카드 앞에 바로 보이는 글의 양
  const before = index
    .slice(index.indexOf('<main'), index.indexOf('class="cards'))
    .replace(/<\/summary>[\s\S]*?<\/details>/g, '')
    .replace(/<[^>]+>/g, '')
    .replace(/\s+/g, ' ');
  assert.ok(before.length < 420, `첫 카드 앞에 보이는 글이 ${before.length}자입니다`);
  rmSync(out, { recursive: true, force: true });
});

test('1위 교체 칸 판: 비교한 카테고리마다 칸 하나를 두고, 칠한 칸과 표의 줄 수가 1위 교체 수와 같다', () => {
  const { index, out } = buildSite();
  const { checked, changes } = site.latest!.leaders;
  assert.ok(checked.size > 0 && changes.length > 0);
  const map = index.slice(index.indexOf('class="wall-map"'), index.indexOf('class="wall-read"'));
  assert.equal((map.match(/<i[ >]|<a /g) ?? []).length, checked.size);
  assert.equal((map.match(/data-now=/g) ?? []).length, changes.length);
  const list = index.slice(index.indexOf('class="wall-list"'), index.indexOf('class="cards"'));
  assert.equal((list.match(/<tr><th scope="row">/g) ?? []).length, changes.length);
  assert.ok(index.includes(`${changes.length}곳 교체`));
  rmSync(out, { recursive: true, force: true });
});

test('핵심 대비: 순위 급변 카드의 숫자는 근거 숫자 표와 같고, 오른 쪽과 내린 쪽을 나눈다', () => {
  const card = site.latest!.cards.find((c) => c.kind === 'rank' && c.versus.length === 2)!;
  assert.deepEqual(card.versus.map((v) => v.tone), ['up', 'down']);
  const factOf = (name: string) => card.facts.find((f) => f.label.includes(name) && f.label.includes('이번 주 순위'))!.value;
  assert.equal(card.versus[0].now, factOf(card.versus[0].name));
  assert.equal(card.versus[1].now.replace('순위 밖', '순위표 밖'), factOf(card.versus[1].name));
});

test('카드 상세: 대비되는 답변 둘을 먼저 보이고 나머지와 계산 숫자는 접는다', () => {
  const card = site.latest!.cards.find((c) => c.kind === 'split')!;
  const { shown, rest } = contrastAnswers(card);
  assert.equal(shown.length, 2);
  assert.equal(shown.length + rest.length, card.answers.length);
  assert.ok(shown[0].focusRank !== null && (shown[1].focusRank === null || shown[1].focusRank >= shown[0].focusRank));
  const html = cardPage(site, card);
  const main = html.slice(html.indexOf('<main'), html.indexOf('</main>')).replace(/<details[\s\S]*?<\/details>/g, '');
  assert.equal((main.match(/class="excerpt/g) ?? []).length, 2);
  assert.ok(!main.includes('중요도') && html.includes('중요도'));
  assert.ok(html.includes(`${card.focus} ${shown[0].focusRank}번째 언급`));
  assert.ok(html.includes(`<strong>${card.focus}</strong>`));
  assert.ok(html.includes('class="expand-btn" aria-expanded="false"'));
});

test('AI별 비교: 서비스마다 언급 수가 많은 쪽을 세고, 자료에 없는 브랜드는 비교하지 않는다', () => {
  const cell = (mentions: number) => ({ mentions, trials: 32 });
  const matrix = {
    surfaces: ['a', 'b', 'c'].map((m) => ({ model_id: m, name: m, role: 'scored', weight: 1 })),
    rows: [
      { id: 'new', name: '새', cells: [cell(9), cell(3), cell(5)] },
      { id: 'old', name: '옛', cells: [cell(4), cell(7), cell(5)] },
    ],
  } as unknown as CategoryMatrixResponse;
  const b = backingOf(matrix, 'new', 'old', { a: '가' })!;
  assert.deepEqual(b.views.map((v) => v.side), ['now', 'prev', 'tie']);
  assert.deepEqual([b.ahead, b.behind, b.views[0].name], [1, 1, '가']);
  assert.equal(backingOf(matrix, 'new', 'none', {}), null);
  assert.equal(backingOf(null, 'new', 'old', {}), null);
});

test('AI 서비스 표기: 표기표에 있으면 서비스 이름, 없으면 API name을 쓰고 상세에는 모델 이름을 괄호로 붙인다', () => {
  const labels = config.site.surfaceLabels;
  assert.equal(surfaceLabel('serpapi/naver-ai-mode', 'Naver AI Tab', labels), '네이버 AI탭');
  assert.equal(surfaceLabel('newco/new-model', 'New Model 1', labels), 'New Model 1');
  assert.equal(withModel('Claude', 'Claude Haiku 5.5'), 'Claude(Claude Haiku 5.5)');
  const card = site.latest!.cards.find((c) => c.kind === 'split')!;
  assert.ok(!/Naver AI|Google AI Overviews|GPT-6/.test(card.title + card.body));
  assert.ok(cardPage(site, card).includes('네이버 AI 브리핑(Naver AI Briefing)'));
});

test('지역 이변 카드는 이름 대조로 같은 브랜드로 본 것이 추정임을 본문에 밝힌다', () => {
  const card = site.latest!.cards.find((c) => c.template === 'regional-national')!;
  assert.ok(card.body.includes('이름 대조에 따른 추정'));
  for (const c of site.latest!.cards.filter((x) => x.kind === 'regional')) assert.ok(/추정|대조/.test(c.body), c.body);
});

test('순위선 끝 이름표는 그래프 폭 안에 들고 서로 겹치지 않는다(카드 목록, 휴대폰 상세, 넓은 화면)', () => {
  const spec = {
    type: 'rankLine' as const,
    title: '세무회계 사무소 순위 9주 추이',
    caption: '',
    weeks: Array.from({ length: 9 }, (_, i) => `2026-10-${String(18 + i).padStart(2, '0')}`),
    versions: Array(9).fill('7.1'),
    series: [
      { name: '택스홈앤아웃', ranks: [5, 4, 3, 3, 2, 2, 2, 2, 1], role: 'focus' as const },
      { name: '세무법인 혜움', ranks: [1, 1, 1, 1, 1, 1, 1, 1, 3], role: 'second' as const },
      { name: '찾아줘세무사', ranks: [2, 2, 2, 2, 3, 3, 3, 3, 2], role: 'muted' as const },
      { name: '세무통', ranks: [3, 3, 4, 4, 4, 4, 4, 4, 4], role: 'muted' as const },
      { name: '세무법인 엑스퍼트 아주 긴 이름 회계법인', ranks: [9, 8, 7, 6, 6, 5, 5, 5, 5], role: 'muted' as const },
      { name: 'Very Long English Brand Name Inc', ranks: [149, null, 30, 20, 10, 9, 8, 7, 6], role: 'muted' as const },
    ],
    maxRank: 149,
  };
  for (const mode of [{ compact: true }, { compact: false, narrow: true }, { compact: false }]) {
    const svg = rankLineSvg(spec, { ...mode, continuity: config.detect.methodologyContinuity, id: 'lab' });
    const W = Number(/viewBox="0 0 (\d+) /.exec(svg)![1]);
    const labs = [...svg.matchAll(/<text class="lab lab-(\w+)" x="([\d.]+)" y="([\d.]+)">(?:<title>[^<]*<\/title>)?([^<]+)<\/text>/g)].map((m) => ({
      role: m[1],
      x: Number(m[2]),
      y: Number(m[3]),
      text: m[4],
    }));
    assert.ok(labs.length >= 2, JSON.stringify(mode));
    for (const l of labs) {
      const w = approxWidth(l.text) * (l.role === 'focus' ? 1.1 : 1);
      assert.ok(l.x + w <= W, `${JSON.stringify(mode)} ${l.text}: ${l.x + w} > ${W}`);
      assert.match(l.text, /\d+위$/, '줄여도 순위는 남긴다');
    }
    const ys = labs.map((l) => l.y).sort((a, b) => a - b);
    for (let i = 1; i < ys.length; i++) assert.ok(ys[i] - ys[i - 1] >= 16, `${JSON.stringify(mode)} 이름표 간격 ${ys[i] - ys[i - 1]}`);
    // 줄인 이름표는 전체 이름을 title로 남긴다
    if (!mode.compact) assert.ok(svg.includes('<title>세무법인 엑스퍼트 아주 긴 이름 회계법인 5위</title>'));
    // 세로축 눈금 "149위"가 왼쪽 끝 밖으로 나가지 않는다(text-anchor end, x - 폭 >= 0)
    const tick = /<text class="ax" x="([\d.]+)" y="[\d.]+" text-anchor="end">149위<\/text>/.exec(svg);
    if (tick) assert.ok(Number(tick[1]) - approxWidth('149위') >= 0);
  }
  const compact = rankLineSvg(spec, { compact: true, continuity: [], id: 'c' });
  assert.ok(compact.includes('>택스홈앤아웃 1위</text>'), '한글 여섯 자 이름은 카드 목록에서도 줄이지 않는다');
  assert.ok(LABEL_MAX.compact < 320 / 2);
});

test('이름표 세로 배치: 순서를 지키며 간격을 벌리고 위아래 범위 안에 둔다', () => {
  assert.deepEqual(spreadLabels([10, 10, 10], 16, 8, 200), [10, 26, 42]);
  assert.deepEqual(spreadLabels([190, 195, 199], 16, 8, 200), [168, 184, 200]);
  assert.deepEqual(spreadLabels([50, 20], 16, 8, 200), [50, 20]);
});
