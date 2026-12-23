import { test } from 'node:test';
import assert from 'node:assert/strict';
import { config } from '../src/config.ts';
import type {
  CategoryCitationsResponse,
  CategoryHistoryResponse,
  CategoryMatrixResponse,
  CategoryRankingsResponse,
  QuestionResultsResponse,
  Region,
} from '../src/api/types.ts';
import { comparable, segmentStarts } from '../src/detect/methodology.ts';
import { detectRankShift, leaderTenure } from '../src/detect/rankShift.ts';
import { detectServiceSplit } from '../src/detect/serviceSplit.ts';
import { detectRegional, stripRegionPrefix, regionalTop } from '../src/detect/regional.ts';
import { detectCitationShift } from '../src/detect/citationShift.ts';
import { scoreAll, selectCards } from '../src/detect/score.ts';
import { separated, wilson } from '../src/detect/stats.ts';
import type { Anomaly } from '../src/detect/types.ts';
import { cardQuestionKeys } from '../src/collect/plan.ts';
import { cardQuestionSlug, hasAnswerEvidence, hasAnswerText } from '../src/data/answers.ts';
import type { WeekData } from '../src/data/load.ts';

const cat = { key: 'apps-video', name_ko: '영상 앱', name_en: 'Video apps', level: 2, geo_mode: 'country' as const };
const d = config.detect;

function rankings(rows: [string, number, number | null][], version = '7.1'): CategoryRankingsResponse {
  return {
    meta: {},
    category: cat,
    week_start: '2026-12-13',
    previous_week: '2026-12-06',
    methodology_version: version,
    total: rows.length,
    offset: 0,
    rankings: rows.map(([name, rank, prev]) => ({ id: `id-${name}`, slug: name, name, rank, score: 100 - rank, previous_rank: prev })),
  };
}

function history(leaderByWeek: string[], versions: string[]): CategoryHistoryResponse {
  const weeks = versions.map((v, i) => ({ week_start: `w${String(i).padStart(2, '0')}`, methodology_version: v }));
  return {
    meta: {},
    category: cat,
    weeks,
    entities: [...new Set(leaderByWeek)].map((n) => ({ id: `id-${n}`, slug: n, name: n, current_rank: null })),
    points: leaderByWeek.map((n, i) => ({ week_start: weeks[i].week_start, entity_id: `id-${n}`, rank: 1, score: 10 })),
  };
}

test('방법론 4.x~7.x는 이어서 비교하고 3.x와는 끊는다', () => {
  assert.equal(comparable('4.3', '7.1', d.methodologyContinuity), true);
  assert.equal(comparable('3.6', '4.0', d.methodologyContinuity), false);
  assert.equal(comparable('7.1', '8.0', d.methodologyContinuity), false);
  assert.deepEqual(segmentStarts(['3.6', '3.6', '4.3', '7.0', '7.1'], d.methodologyContinuity), [0, 2]);
});

test('순위 급변: 1위 교체를 찾고 밀려난 1위를 함께 적는다', () => {
  const r = rankings([['무비랩', 1, 3], ['온스크린', 2, 1], ['리플레이', 3, 2]]);
  const out = detectRankShift({ rankings: r, history: null, cfg: d });
  assert.equal(out.length, 1);
  assert.equal(out[0].sub, 'leader');
  assert.equal(out[0].entity.name, '무비랩');
  assert.equal(out[0].displaced?.name, '온스크린');
  assert.equal(out[0].displaced?.rank, 2);
});

test('순위 급변: 상위 10위 안 큰 변동과 새 진입', () => {
  const r = rankings([['가', 1, 1], ['나', 2, 7], ['다', 3, null], ['라', 9, 4], ['마', 10, 9]]);
  const out = detectRankShift({ rankings: r, history: null, cfg: d });
  const subs = out.map((a) => `${a.sub}:${a.entity.name}`).sort();
  assert.deepEqual(subs, ['down:라', 'new:다', 'up:나']);
});

test('순위 급변: 방법론 메이저 번호가 바뀐 주는 비교하지 않는다', () => {
  const r = rankings([['무비랩', 1, 3], ['온스크린', 2, 1]], '4.0');
  const h: CategoryHistoryResponse = {
    ...history(['온스크린', '무비랩'], ['3.6', '4.0']),
  };
  h.weeks[0].week_start = '2026-12-06';
  h.weeks[1].week_start = '2026-12-13';
  assert.deepEqual(detectRankShift({ rankings: r, history: h, cfg: d }), []);
});

test('직전 1위의 연속 1위 주 수는 방법론이 끊긴 곳에서 멈춘다', () => {
  const h = history(['온', '온', '온', '온', '온'], ['3.6', '4.3', '4.3', '7.0', '7.1']);
  assert.equal(leaderTenure(h, 'id-온', 'w04', d.methodologyContinuity), 4);
});

function matrix(rows: { name: string; rank: number; mentions: number[] }[], trials = 100): CategoryMatrixResponse {
  const surfaces = ['chatgpt', 'briefing', 'gemini'].map((m) => ({ model_id: m, name: m, role: 'scored' as const, weight: 0.33 }));
  return {
    meta: {},
    category: cat,
    window: { from_week: '2026-11-22', to_week: '2026-12-13' },
    surfaces,
    rows: rows.map((r) => ({
      id: `id-${r.name}`,
      slug: r.name,
      name: r.name,
      rank: r.rank,
      pinned: false,
      cells: surfaces.map((s, i) => ({ model_id: s.model_id, trials, mentions: r.mentions[i] })),
      total: { trials: trials * 3, mentions: r.mentions.reduce((a, b) => a + b, 0) },
    })),
  };
}

test('AI 서비스 간 분열: 서비스별 언급 비율 차이가 큰 브랜드를 찾는다', () => {
  const m = matrix([
    { name: '고른', rank: 1, mentions: [70, 60, 65] },
    { name: '맞닿음', rank: 4, mentions: [58, 6, 30] },
  ]);
  const out = detectServiceSplit(m, d, '2026-12-13');
  assert.equal(out.length, 1);
  assert.equal(out[0].entity.name, '맞닿음');
  assert.equal(out[0].high.model_id, 'chatgpt');
  assert.equal(out[0].low.model_id, 'briefing');
  assert.ok(Math.abs(out[0].gap - 0.52) < 1e-9);
});

test('AI 서비스 간 분열: 한 서비스에서만 상위인 경우를 따로 표시한다', () => {
  const out = detectServiceSplit(matrix([{ name: '꿀잠', rank: 6, mentions: [5, 3, 47] }]), d, '2026-12-13');
  assert.equal(out[0].sub, 'only');
});

test('AI 서비스 간 분열: 시도 수가 적은 서비스는 비율을 계산하지 않는다', () => {
  assert.deepEqual(detectServiceSplit(matrix([{ name: '적음', rank: 1, mentions: [10, 0, 5] }], 10), d, '2026-12-13'), []);
});

const songpa: Region = {
  id: 'rg-1', slug: 'songpa-gu', level: 'sigungu', parent_id: 'rg-0', name_ko: '송파구', name_en: 'Songpa-gu', aliases: ['송파'], leaves: [],
};

function regionalResult(slug: string, counts: [string, number][]): QuestionResultsResponse {
  return {
    question: { id: slug, slug, text: '치과 추천', status: 'active', replaced_by: null, region_id: 'rg', intent: 'best', topic: '', categories: [] },
    week_start: '2026-12-13',
    methodology_version: '7.1',
    models: [],
    responses: [],
    cells_4w: {
      from_week: '2026-11-22',
      to_week: '2026-12-13',
      cells: counts.map(([name, mentions]) => ({ model_id: 'm', trials: 24, mentions, mean_rank: 1.5, cited: null, entity_id: `r-${name}` })),
    },
    entities: counts.map(([name]) => ({ id: `r-${name}`, slug: name, name })),
    meta: {},
  };
}

test('지역 이름 떼기: 별칭으로 시작하는 지역 브랜드 이름을 전국 이름 꼴로 바꾼다', () => {
  assert.equal(stripRegionPrefix('송파하얀숲치과', songpa), '하얀숲치과');
  assert.equal(stripRegionPrefix('송파 하얀숲 치과', songpa), '하얀숲치과');
  assert.equal(stripRegionPrefix('하얀숲치과', songpa), '하얀숲치과');
});

test('지역 질문 최다 언급은 4주 언급 합으로 정한다', () => {
  const top = regionalTop(regionalResult('q', [['A', 5], ['B', 9], ['C', 7]]));
  assert.equal(top?.name, 'B');
  assert.equal(top?.mentions, 9);
});

test('지역 이변: 전국 순위가 낮거나 없는 브랜드가 지역 최다 언급이면 찾는다', () => {
  const nat = rankings([['새봄치과', 1, 1], ['고른이치과', 2, 2], ['다온치과', 3, 3], ['하얀숲치과', 7, 7]]);
  const out = detectRegional({
    leafKey: 'dental',
    week: '2026-12-13',
    leafRankings: nat,
    pairs: [{ region: songpa, slug: 'dental--songpa-gu', result: regionalResult('dental--songpa-gu', [['송파하얀숲치과', 19], ['송파새봄치과', 15]]) }],
    cfg: d,
  });
  assert.equal(out.length, 1);
  assert.equal(out[0].nationalMatch?.rank, 7);
  assert.equal(out[0].nationalLeader?.name, '새봄치과');
});

test('지역 이변: 지역끼리 최다 언급이 다른 곳을 찾는다', () => {
  const nat = rankings([['새봄치과', 1, 1], ['고른이치과', 2, 2]]);
  const mk = (slug: string, name: string, aliases: string[]): Region => ({ ...songpa, id: slug, slug, name_ko: name, aliases });
  const regs = [mk('a-gu', '가구', ['가']), mk('b-gu', '나구', ['나']), mk('c-gu', '다구', ['다'])];
  const pairs = [
    { region: regs[0], slug: 'dental--a-gu', result: regionalResult('a', [['가새봄치과', 10]]) },
    { region: regs[1], slug: 'dental--b-gu', result: regionalResult('b', [['나새봄치과', 10]]) },
    { region: regs[2], slug: 'dental--c-gu', result: regionalResult('c', [['다고른이치과', 10]]) },
  ];
  const out = detectRegional({ leafKey: 'dental', week: '2026-12-13', leafRankings: nat, pairs, cfg: d });
  assert.equal(out.length, 1);
  assert.equal(out[0].sub, 'peer');
  assert.equal(out[0].region.slug, 'c-gu');
  assert.equal(out[0].peer?.regions, 2);
});

function citations(week: string, shares: Record<string, number>, top: string): CategoryCitationsResponse {
  const answers = 100;
  return {
    meta: {},
    category: cat,
    week_start: week,
    weeks: [week],
    answers: [{ model_id: 'm', asked: 110, answers, cited_answers: 90 }],
    types: Object.entries(shares).map(([type, s]) => ({
      type: type as never,
      by_model: [{ model_id: 'm', responses: Math.round(s * answers), questions: 10, answers }],
    })),
    domains: [
      { domain: top, type: 'directory', responses: 50, questions: 10, models: 1, by_model: [], urls: [] },
      { domain: 'other.example', type: 'media', responses: 10, questions: 5, models: 1, by_model: [], urls: [] },
    ],
  };
}

test('인용 출처 이동: 유형 비중이 크게 바뀌고 최다 도메인이 바뀐 곳을 찾는다', () => {
  const prev = citations('2026-12-06', { social: 0.46, directory: 0.18 }, 'blog.example');
  const now = citations('2026-12-13', { social: 0.21, directory: 0.49 }, 'map.example');
  const out = detectCitationShift(now, prev, d);
  assert.equal(out.length, 1);
  assert.equal(out[0].sub, 'both');
  assert.equal(out[0].gain.type, 'directory');
  assert.equal(out[0].loss.type, 'social');
  assert.equal(out[0].topDomain?.prev.domain, 'blog.example');
});

test('인용 출처 이동: 작은 변화는 넘기고, 서비스별 집계가 없는 주는 비교하지 않는다', () => {
  const prev = citations('2026-12-06', { social: 0.4 }, 'a.example');
  const now = citations('2026-12-13', { social: 0.43 }, 'a.example');
  assert.deepEqual(detectCitationShift(now, prev, d), []);
  assert.deepEqual(detectCitationShift({ ...now, answers: [] }, prev, d), []);
});

test('중요도와 카드 고르기: 종류마다 한 장을 먼저 넣고 카테고리당 상한을 지킨다', () => {
  const r = rankings([['무비랩', 1, 3], ['온스크린', 2, 1], ['나', 3, 9], ['다', 4, null]]);
  const anomalies: Anomaly[] = [
    ...detectRankShift({ rankings: r, history: null, cfg: d }),
    ...detectServiceSplit(matrix([{ name: '맞닿음', rank: 4, mentions: [58, 6, 30] }]), d, '2026-12-13'),
  ];
  const cats = [{ ...cat, parent_key: null, questions: 40, regional_questions: 0, brands: 10, leaders: [] }];
  const scored = scoreAll(anomalies, cats, config);
  assert.ok(scored.every((s) => s.importance > 0));
  const picked = selectCards(scored, { ...config.cards, maxPerCategory: 2 });
  assert.equal(picked.length, 2);
  assert.ok(picked.some((s) => s.anomaly.kind === 'split'));
  assert.ok(picked[0].importance >= picked[1].importance);
});

test('카드 고르기: 종류별 상한을 지키고 후보가 있는 종류는 최소 장수를 먼저 넣는다', () => {
  const mk = (kind: Anomaly['kind'], i: number, importance: number) =>
    ({ anomaly: { kind, categoryKey: `${kind}-${i}`, sub: 'leader', entity: { slug: `e${i}` }, region: { slug: `r${i}` } } as unknown as Anomaly, magnitude: 1, interest: 1, rankHeight: 1, importance });
  const scored = [
    ...Array.from({ length: 10 }, (_, i) => mk('rank', i, 1 - i * 0.01)),
    mk('split', 0, 0.2), mk('split', 1, 0.1),
    mk('citation', 0, 0.15),
  ];
  const cards = { ...config.cards, max: 12, maxPerKind: { rank: 5, split: 3, regional: 3, citation: 3 }, minPerKind: 2 };
  const picked = selectCards(scored, cards);
  const count = (k: string) => picked.filter((s) => s.anomaly.kind === k).length;
  assert.equal(count('rank'), 5);
  assert.equal(count('split'), 2);
  assert.equal(count('citation'), 1);
});

test('Wilson 구간: 32회 중 13회는 대략 25%에서 58% 사이다', () => {
  const [lo, hi] = wilson(13, 32, 1.96);
  assert.ok(Math.abs(lo - 0.255) < 0.005 && Math.abs(hi - 0.576) < 0.005, `${lo} ${hi}`);
  assert.equal(separated([0.1, 0.2], [0.3, 0.4]), true);
  assert.equal(separated([0.1, 0.35], [0.3, 0.4]), false);
});

test('AI 서비스 간 분열: 차이가 기준을 넘어도 표본이 작아 구간이 겹치면 고르지 않는다', () => {
  // 20회 중 10회(50%)와 20회 중 4회(20%): 차이 30%p지만 95% 구간이 겹친다
  assert.deepEqual(detectServiceSplit(matrix([{ name: '작음', rank: 2, mentions: [10, 4, 7] }], 20), d, '2026-12-13'), []);
  // 같은 비율이라도 표본이 크면 고른다
  assert.equal(detectServiceSplit(matrix([{ name: '큼', rank: 2, mentions: [100, 40, 70] }], 200), d, '2026-12-13').length, 1);
});

test('카드 고르기: 답변 원문이 없는 후보는 중요도가 높아도, 종류별 최소 장수를 채우지 못해도 고르지 않는다', () => {
  const mk = (kind: Anomaly['kind'], i: number, importance: number) =>
    ({ anomaly: { kind, categoryKey: `${kind}-${i}`, sub: 'leader', entity: { slug: `e${i}` } } as unknown as Anomaly, magnitude: 1, interest: 1, rankHeight: 1, importance });
  const scored = [mk('rank', 0, 0.9), mk('rank', 1, 0.7), mk('rank', 2, 0.6), mk('citation', 3, 0.5), mk('citation', 4, 0.3)];
  const cards = { ...config.cards, max: 4, minPerKind: 2, maxPerKind: { rank: 5, split: 3, regional: 3, citation: 3 } };
  const noAnswer = new Set(['rank-0', 'citation-3', 'citation-4']);
  const picked = selectCards(scored, cards, (s) => !noAnswer.has(s.anomaly.categoryKey));
  // 답변이 없는 rank-0(0.9)과 출처 이동 두 장은 빠지고, 출처 이동은 최소 2장 규칙이 있어도 0장이다
  assert.deepEqual(picked.map((s) => [s.anomaly.categoryKey, s.importance]), [['rank-1', 0.7], ['rank-2', 0.6]]);
  // 조건이 없으면 예전과 같다
  assert.deepEqual(selectCards(scored, cards).map((s) => s.anomaly.categoryKey), ['rank-0', 'rank-1', 'citation-3', 'citation-4']);
});

test('수집할 답변 카테고리: 고른 카드의 카테고리를 먼저, 지역 이변은 빼고 중요도 순으로 상한까지 채운다', () => {
  const mk = (kind: Anomaly['kind'], key: string, importance: number) =>
    ({ anomaly: { kind, categoryKey: key } as unknown as Anomaly, magnitude: 1, interest: 1, rankHeight: 1, importance });
  const all = [mk('rank', 'a', 0.9), mk('regional', 'r', 0.85), mk('split', 'b', 0.8), mk('rank', 'b', 0.5), mk('citation', 'c', 0.4), mk('rank', 'd', 0.2)];
  const picked = [all[0], all[1], all[5]];
  assert.deepEqual(cardQuestionKeys(all, picked, 3), ['a', 'd', 'b']);
  assert.deepEqual(cardQuestionKeys(all, picked, 10), ['a', 'd', 'b', 'c']);
});

test('카드 질문 고르기: 답변이 모두 빈 질문보다 발췌할 답변이 있는 질문을 쓴다', () => {
  const resp = (status: 'ok' | 'failed', text: string) => ({ model_id: 'm', status, response_text: text, entities: [], citations: [] });
  const result = (slug: string, responses: unknown[]) => ({ question: { slug }, responses }) as unknown as QuestionResultsResponse;
  const results: Record<string, QuestionResultsResponse> = {
    'q-empty': result('q-empty', [resp('failed', ''), resp('ok', '  ')]),
    'q-text': result('q-text', [resp('ok', '무비랩을 추천한다.')]),
  };
  const questions = { questions: [
    { slug: 'q-empty', status: 'active', region_id: null, rank: { score: 90 } },
    { slug: 'q-text', status: 'active', region_id: null, rank: { score: 80 } },
    { slug: 'q-none', status: 'active', region_id: null, rank: { score: 70 } },
  ] };
  const data = {
    manifest: { cardQuestions: { 'apps-video': 'q-empty' } },
    category: () => ({ questions }),
    question: (slug: string) => results[slug] ?? null,
  } as unknown as WeekData;
  const a = { kind: 'rank', categoryKey: 'apps-video', entity: { id: 'movielab' } } as unknown as Anomaly;
  assert.equal(hasAnswerText(results['q-empty']), false);
  assert.equal(cardQuestionSlug(a, data), 'q-text');
  assert.equal(hasAnswerEvidence(a, data), true);
  const onlyEmpty = { ...data, question: (slug: string) => (slug === 'q-empty' ? results['q-empty'] : null) } as unknown as WeekData;
  // 답변에 카드 브랜드가 나온 질문을 먼저 쓴다
  const named = { ...result('q-none', [resp('ok', '무비랩')]), responses: [{ ...resp('ok', '무비랩'), entities: [{ id: 'movielab' }] }] } as unknown as QuestionResultsResponse;
  const withNamed = { ...data, question: (slug: string) => (slug === 'q-none' ? named : (results[slug] ?? null)) } as unknown as WeekData;
  assert.equal(cardQuestionSlug(a, withNamed), 'q-none');
  assert.equal(cardQuestionSlug(a, onlyEmpty), 'q-empty');
  assert.equal(hasAnswerEvidence(a, onlyEmpty), false);
});
