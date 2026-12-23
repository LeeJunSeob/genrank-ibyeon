import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { GenRankClient, requestKey } from '../src/api/client.ts';
import { DailyBudget, type Clock } from '../src/api/limiter.ts';
import { collect } from '../src/collect/collect.ts';
import { extendHistory, pickRegionalPairs, runState, selectTargets } from '../src/collect/plan.ts';
import { config } from '../src/config.ts';
import { loadWeek } from '../src/data/load.ts';
import { buildReport } from '../src/detect/index.ts';
import { leaderBoard, leaderFromRankings } from '../src/detect/leaders.ts';
import { buildCard } from '../src/cards/build.ts';
import { Store, rel, type Stored } from '../src/store/store.ts';
import type { CategoriesResponse, CategoryHistoryResponse, CategoryRankingsResponse, QuestionResultsResponse, RegionsResponse, RunsResponse } from '../src/api/types.ts';

const FIX = 'fixtures';
const WEEK = '2026-12-13';

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });
}

// 예시 데이터를 응답으로 돌려주는 가짜 API. 요청한 경로와 인자를 기록한다.
function fakeApi(overrides: Map<string, unknown> = new Map()) {
  const index = new Map<string, unknown>();
  for (const f of walk(join(FIX, 'weeks', WEEK))) {
    if (!f.endsWith('.json') || f.endsWith('manifest.json')) continue;
    const s = JSON.parse(readFileSync(f, 'utf8')) as Stored<unknown>;
    if (s.request.path === '/runs') continue;
    index.set(requestKey(s.request.path, s.request.query), s.body);
  }
  const status = JSON.parse(readFileSync(join(FIX, 'status.json'), 'utf8')) as { runs: RunsResponse };
  index.set(requestKey('/runs', { language: 'ko', weeks: '4' }), status.runs);
  for (const [k, v] of overrides) index.set(k, v);
  const calls: string[] = [];
  const impl = (async (url: string) => {
    const u = new URL(url);
    const path = u.pathname.replace('/api/v2', '');
    const key = requestKey(path, Object.fromEntries(u.searchParams));
    calls.push(key);
    const body = index.get(key);
    if (body === undefined) return new Response(JSON.stringify({ error: `no fixture for ${key}`, code: 'NOT_FOUND' }), { status: 404 });
    return new Response(JSON.stringify(body), { status: 200, headers: { ETag: `"${calls.length}"` } });
  }) as unknown as typeof fetch;
  return { impl, calls };
}

const clock: Clock = { now: () => Date.parse('2026-12-21T01:00:00Z'), sleep: async () => {} };

function run(store: Store, budget: number, api = fakeApi()) {
  const client = new GenRankClient({
    apiKey: 'test',
    baseUrl: 'https://example.test/api/v2',
    language: 'ko',
    perMinute: 18,
    maxRetries: 1,
    timeoutMs: 1000,
    defaultRetryAfterSec: 1,
    userAgent: 'test',
    budget: new DailyBudget(budget, null, () => '2026-12-21'),
    fetchImpl: api.impl,
    clock,
  });
  const lines: string[] = [];
  return {
    api,
    promise: collect({ client, store, cfg: config, now: () => new Date(clock.now()), sleep: async () => {}, say: (l) => lines.push(l) }),
  };
}

function tempStore(withPrevWeek: boolean): { store: Store; dir: string } {
  const dir = mkdtempSync(join(tmpdir(), 'genrank-'));
  if (withPrevWeek) cpSync(join(FIX, 'weeks', '2026-12-06'), join(dir, 'weeks', '2026-12-06'), { recursive: true });
  return { store: new Store(dir), dir };
}

test('측정 완료 주를 찾아 계획대로 받고 수집 기록을 완료로 남긴다', async () => {
  const { store, dir } = tempStore(false);
  const { api, promise } = run(store, 2000);
  const r = await promise;
  assert.equal(r.state, 'complete');
  const m = store.manifest(WEEK)!;
  assert.equal(m.status, 'complete');
  assert.ok(m.targets.length > 0);
  assert.ok(m.regionalQuestions.length > 0);
  assert.ok(Object.keys(m.cardQuestions).length > 0);
  assert.ok(api.calls.some((k) => k.includes('/history')));
  rmSync(dir, { recursive: true, force: true });
});

test('지난주 저장분이 있으면 history와 지난주 출처를 다시 부르지 않는다', async () => {
  const { store, dir } = tempStore(true);
  const { api, promise } = run(store, 2000);
  assert.equal((await promise).state, 'complete');
  assert.equal(api.calls.filter((k) => k.includes('/history')).length, 0);
  assert.equal(api.calls.filter((k) => k.includes('week=2026-12-06')).length, 0);
  const h = store.body<CategoryHistoryResponse>(WEEK, rel.history('apps-video-streaming'))!;
  assert.equal(h.weeks[h.weeks.length - 1].week_start, WEEK);
  assert.ok(h.weeks.length <= config.collect.historyWeeks);
  rmSync(dir, { recursive: true, force: true });
});

test('지난주 저장분이 없는 첫 주에만 나머지 카테고리의 순위표로 지난주 1위를 찾는다', async () => {
  const first = tempStore(false);
  const a = run(first.store, 2000);
  await a.promise;
  const table = `limit=${config.collect.leaderTableLimit}`;
  const tables = a.api.calls.filter((k) => k.includes('/rankings') && k.includes(table));
  const m = first.store.manifest(WEEK)!;
  const all = first.store.body<CategoriesResponse>(WEEK, rel.categories)!.categories.filter((c) => c.leaders.length > 0);
  assert.equal(tables.length, all.filter((c) => !first.store.has(WEEK, rel.rankings(c.key))).length);
  assert.ok(m.targets.every((k) => !tables.some((t) => t.startsWith(`/categories/${k}/rankings`))));
  assert.ok(leaderBoard(loadWeek(first.store, WEEK)).checked.size > 0);
  rmSync(first.dir, { recursive: true, force: true });

  const later = tempStore(true);
  const b = run(later.store, 2000);
  await b.promise;
  assert.equal(b.api.calls.filter((k) => k.includes('/rankings') && k.includes(table)).length, 0);
  rmSync(later.dir, { recursive: true, force: true });
});

test('순위표에서 지난주 1위 찾기: 그대로, 교체, 표 밖으로 밀림, 비교 불가를 나눈다', () => {
  const t = (rows: [string, number, number | null][]) =>
    ({ rankings: rows.map(([name, rank, previous_rank]) => ({ id: name, slug: name, name, rank, score: 1, previous_rank })) }) as unknown as CategoryRankingsResponse;
  assert.deepEqual(leaderFromRankings(t([['가', 1, 1], ['나', 2, 2]])), { nowId: '가', now: '가', prevId: '가', prev: '가', changed: false });
  assert.deepEqual(leaderFromRankings(t([['나', 1, 2], ['가', 2, 1]])), { nowId: '나', now: '나', prevId: '가', prev: '가', changed: true });
  assert.deepEqual(leaderFromRankings(t([['나', 1, 2], ['다', 2, 3]])), { nowId: '나', now: '나', prevId: null, prev: null, changed: true });
  assert.equal(leaderFromRankings(t([['나', 1, null], ['다', 2, null]])), null);
});

test('하루 예산에 닿으면 일부 완료로 멈추고, 다음 실행은 받은 것을 건너뛰고 잇는다', async () => {
  const { store, dir } = tempStore(true);
  const first = run(store, 30);
  const r1 = await first.promise;
  assert.equal(r1.state, 'partial');
  assert.equal(store.manifest(WEEK)?.status, 'partial');
  const firstKeys = new Set(first.api.calls.filter((k) => !k.startsWith('/runs')));

  const second = run(store, 2000);
  assert.equal((await second.promise).state, 'complete');
  const repeated = second.api.calls.filter((k) => !k.startsWith('/runs') && firstKeys.has(k));
  assert.deepEqual(repeated, []);
  rmSync(dir, { recursive: true, force: true });
});

test('이미 끝난 주는 /runs 한 번만 부르고 멈춘다', async () => {
  const { store, dir } = tempStore(false);
  await run(store, 2000).promise;
  const again = run(store, 2000);
  assert.equal((await again.promise).state, 'up-to-date');
  assert.deepEqual(again.api.calls, [requestKey('/runs', { language: 'ko', weeks: '4' })]);
  rmSync(dir, { recursive: true, force: true });
});

test('이미 끝난 주라도 카드 후보의 답변 원문이 빠졌으면 그것만 받고, 받은 파일은 다시 부르지 않는다', async () => {
  const { store, dir } = tempStore(false);
  await run(store, 2000).promise;
  const m = store.manifest(WEEK)!;
  const [key, slug] = Object.entries(m.cardQuestions)[0];
  // 한 카테고리의 질문 목록과 답변 원문을 지운 상태(카드 고르기 규칙이 바뀌어 새 후보가 생긴 경우와 같다)
  rmSync(join(dir, 'weeks', WEEK, rel.questions(key)));
  rmSync(join(dir, 'weeks', WEEK, rel.questionResults(slug)));
  delete m.cardQuestions[key];
  store.saveManifest(m);

  const fill = run(store, 2000);
  const r = await fill.promise;
  assert.equal(r.state, 'up-to-date');
  assert.ok(r.state === 'up-to-date' && r.requests > 0);
  const others = fill.api.calls.filter((k) => !k.startsWith('/runs'));
  assert.ok(others.length > 0 && others.every((k) => k.startsWith(`/categories/${key}/questions`) || k.startsWith('/questions/')), others.join(', '));
  assert.ok(others.length <= 1 + config.collect.cardQuestionTries);
  assert.equal(store.manifest(WEEK)!.status, 'complete');
  assert.equal(store.manifest(WEEK)!.cardQuestions[key], slug);

  const again = run(store, 2000);
  assert.equal((await again.promise).state, 'up-to-date');
  assert.deepEqual(again.api.calls, [requestKey('/runs', { language: 'ko', weeks: '4' })]);
  rmSync(dir, { recursive: true, force: true });
});

test('실행 상태: 완료 주와 그 뒤 진행 중인 주를 구분한다', () => {
  const status = JSON.parse(readFileSync(join(FIX, 'status.json'), 'utf8')) as { runs: RunsResponse };
  const s = runState(status.runs);
  assert.equal(s.completed?.week_start, '2026-12-13');
  assert.equal(s.inProgress?.week_start, '2026-12-20');
});

test('세부 대상: 1위가 바뀐 업종을 먼저 넣고 관심도 순으로 채운다', () => {
  const read = <T>(w: string, r: string) => (JSON.parse(readFileSync(join(FIX, 'weeks', w, r), 'utf8')) as Stored<T>).body;
  const now = read<CategoriesResponse>(WEEK, rel.categories).categories;
  const prev = read<CategoriesResponse>('2026-12-06', rel.categories).categories;
  const plan = selectTargets(now, prev, { ...config.collect, targetCount: 5 });
  assert.equal(plan.targets.length, 5);
  assert.ok(plan.leaderChanges.includes('apps-video-streaming'));
  assert.ok(plan.targets.slice(0, 2).includes('apps-video-streaming'));
  assert.ok(!plan.targets.includes('apps'), '상위 분류는 세부 대상에서 뺀다');
});

test('history 잇기: 이번 주 순위를 붙이고 오래된 주를 덜어 낸다', () => {
  const read = <T>(w: string, r: string) => (JSON.parse(readFileSync(join(FIX, 'weeks', w, r), 'utf8')) as Stored<T>).body;
  const prev = read<CategoryHistoryResponse>('2026-12-06', rel.history('apps-video-streaming'));
  const rk = read<CategoryRankingsResponse>(WEEK, rel.rankings('apps-video-streaming'));
  const h = extendHistory(prev, rk, 26, 10);
  const official = read<CategoryHistoryResponse>(WEEK, rel.history('apps-video-streaming'));
  assert.deepEqual(h.weeks, official.weeks);
  assert.equal(h.points.length, official.points.length);
});

test('history 잇기: API처럼 한 번이라도 상위 10위에 든 브랜드는 10위 밖 순위도 잇고, 처음 보는 10위 밖 브랜드는 넣지 않는다', () => {
  const meta = { api_version: 'v2', language: 'ko', scope: 'national', region_id: null, methodology_version: '7.2', week_start: '2026-12-13', measured_at: null, generated_at: '' };
  const prev = {
    meta,
    category: { key: 'c', name_ko: 'c', name_en: 'c', level: 2, geo_mode: 'country' },
    weeks: [
      { week_start: '2026-11-29', methodology_version: '7.2' },
      { week_start: '2026-12-06', methodology_version: '7.2' },
    ],
    entities: [
      { id: 'a', slug: 'a', name: 'A', current_rank: 3 },
      { id: 'old', slug: 'old', name: 'Old', current_rank: 30 },
    ],
    points: [
      { week_start: '2026-11-29', entity_id: 'old', rank: 2, score: 1 },
      { week_start: '2026-12-06', entity_id: 'old', rank: 30, score: 1 },
      { week_start: '2026-12-06', entity_id: 'a', rank: 3, score: 1 },
    ],
  } as unknown as CategoryHistoryResponse;
  const row = (id: string, rank: number) => ({ id, slug: id, name: id.toUpperCase(), rank, score: 1 });
  const rk = { meta: { ...meta, week_start: '2026-12-13' }, week_start: '2026-12-13', methodology_version: '7.2', rankings: [row('b', 1), row('new', 12), row('a', 15), row('old', 40)] } as unknown as CategoryRankingsResponse;
  // 2주만 남기면 old가 2위였던 2026-11-29 주가 빠져 old는 한 번도 10위 안에 들지 않은 브랜드가 된다
  const h = extendHistory(prev, rk, 2, 10);
  const at = (id: string) => h.points.filter((p) => p.entity_id === id).map((p) => [p.week_start, p.rank]);
  assert.deepEqual(at('a'), [['2026-12-06', 3], ['2026-12-13', 15]]);
  assert.deepEqual(at('b'), [['2026-12-13', 1]]);
  assert.deepEqual(at('new'), []);
  assert.deepEqual(at('old'), []);
  assert.deepEqual(h.entities.map((e) => e.id).sort(), ['a', 'b']);
});

test('지역 질문 고르기: 업종 수와 질문 수 상한을 지킨다', () => {
  const regions = (JSON.parse(readFileSync(join(FIX, 'weeks', WEEK, rel.regions), 'utf8')) as Stored<RegionsResponse>).body.regions;
  const pairs = pickRegionalPairs(regions, ['food-cafe'], { ...config.collect, regionalLeafLimit: 2, regionalQuestionLimit: 4 });
  assert.equal(pairs.length, 4);
  assert.equal(pairs[0].leaf, 'food-cafe');
  assert.ok(new Set(pairs.map((p) => p.leaf)).size <= 2);
});

test('세부 대상: 최상위 분류마다 돌아가며 관심도 순으로 고른다', () => {
  const cat = (key: string, parent: string | null, level: number, q: number) =>
    ({ key, name_ko: key, name_en: key, level, geo_mode: 'country', parent_key: parent, questions: q, regional_questions: 0, brands: level > 1 ? 5 : 0, leaders: [] }) as CategoriesResponse['categories'][number];
  const cats = [
    cat('services', null, 1, 0),
    cat('products', null, 1, 0),
    cat('services-health', 'services', 2, 0),
    ...Array.from({ length: 6 }, (_, i) => cat(`services-health-${i}`, 'services-health', 3, 100 - i)),
    cat('products-a', 'products', 2, 10),
    cat('products-b', 'products', 2, 9),
  ];
  const plan = selectTargets(cats, null, { ...config.collect, targetCount: 4 });
  assert.deepEqual(plan.targets, ['services-health-0', 'products-a', 'services-health-1', 'products-b']);
});

test('지역 질문 고르기: 한 업종이 질문 상한을 다 쓰지 않게 업종마다 나눈다', () => {
  const regions = (JSON.parse(readFileSync(join(FIX, 'weeks', WEEK, rel.regions), 'utf8')) as Stored<RegionsResponse>).body.regions;
  const pairs = pickRegionalPairs(regions, ['services-health-dental'], { ...config.collect, regionalLeafLimit: 3, regionalQuestionLimit: 6 });
  const per = new Map<string, number>();
  for (const p of pairs) per.set(p.leaf, (per.get(p.leaf) ?? 0) + 1);
  assert.equal(pairs.length, 6);
  assert.ok([...per.values()].every((n) => n <= 2), JSON.stringify([...per]));
});

test('답변 원문: 고른 카드의 카테고리는 모두 받고, 대표 질문 답변이 비면 다음 질문을 받으며 호출 수는 카드 수에 비례한다', async () => {
  const read = <T>(r: string) => (JSON.parse(readFileSync(join(FIX, 'weeks', WEEK, r), 'utf8')) as Stored<T>).body;
  const best = read<QuestionResultsResponse>(rel.questionResults('apps-dating-best'));
  const overrides = new Map<string, unknown>([
    // 대표 질문은 모든 서비스가 실패한 주로 만들고, 둘째 질문에만 답변을 둔다
    [requestKey('/questions/apps-dating-best/results', { language: 'ko' }), { ...best, responses: best.responses.map((x) => ({ ...x, status: 'failed', response_text: '' })) }],
    [requestKey('/questions/apps-dating-choose/results', { language: 'ko' }), { ...best, question: { ...best.question, slug: 'apps-dating-choose' } }],
  ]);
  const { store, dir } = tempStore(true);
  const { api, promise } = run(store, 2000, fakeApi(overrides));
  assert.equal((await promise).state, 'complete');
  const m = store.manifest(WEEK)!;
  assert.equal(m.cardQuestions['apps-dating'], 'apps-dating-choose');

  const data = loadWeek(store, WEEK);
  const pure = buildReport(data, config, { requireAnswers: false });
  for (const s of pure.cards.filter((x) => x.anomaly.kind !== 'regional')) {
    assert.ok(m.cardQuestions[s.anomaly.categoryKey], `${s.anomaly.categoryKey} 카드의 답변을 받지 않았습니다`);
  }
  const cards = buildReport(data, config).cards.map((s) => buildCard(s, data, config));
  assert.ok(cards.every((c) => c.answers.some((a) => a.status === 'ok' && a.text.length > 0)), '답변 발췌가 빠진 카드가 있습니다');

  const cardPhase = api.calls.filter((k) => /^\/categories\/[^/]+\/questions|^\/questions\/(?!.*--)/.test(k));
  const bound = config.cards.max * config.collect.cardQuestionsPerCard * (1 + config.collect.cardQuestionTries);
  assert.ok(cardPhase.length > 0);
  assert.ok(cardPhase.length <= bound, `답변 단계 호출 ${cardPhase.length}건이 상한 ${bound}건을 넘었습니다`);
  rmSync(dir, { recursive: true, force: true });
});
