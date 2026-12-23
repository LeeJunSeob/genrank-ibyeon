// 한 주의 수집. 측정 완료를 확인한 뒤 계획대로 받아 저장하고,
// 하루 한도에 닿으면 받은 데까지 기록해 두었다가 다음 실행에 이어 받는다.

import { ApiError, QuotaStop, type GenRankClient, type Query } from '../api/client.ts';
import type {
  CategoriesResponse,
  CategoryHistoryResponse,
  CategoryQuestionsResponse,
  CategoryRankingsResponse,
  QuestionResultsResponse,
  RegionsResponse,
  RunsResponse,
  Week,
} from '../api/types.ts';
import type { Config } from '../config.ts';
import { focusId, hasAnswerText, mentionsBrand } from '../data/answers.ts';
import { loadWeek } from '../data/load.ts';
import { buildReport } from '../detect/index.ts';
import { leaderBoard } from '../detect/leaders.ts';
import { rel, type Manifest, type Store } from '../store/store.ts';
import { addWeeks } from '../util/week.ts';
import { cardQuestionKeys, extendHistory, pickRegionalPairs, runState, selectTargets } from './plan.ts';

export type CollectResult =
  | { state: 'no-completed-week' }
  | { state: 'up-to-date'; week: Week; requests: number }
  | { state: 'complete' | 'partial'; week: Week; requests: number };

type Deps = {
  client: GenRankClient;
  store: Store;
  cfg: Config;
  now: () => Date;
  sleep: (ms: number) => Promise<void>;
  say: (line: string) => void;
};

export async function readRuns(d: Deps): Promise<{ runs: RunsResponse; stale: string | null }> {
  let r = await d.client.get<RunsResponse>('/runs', { weeks: 4 });
  if (r.stale) {
    // 지연 응답의 /runs는 이미 끝난 주를 running으로 보일 수 있어 1분 뒤 한 번 더 읽는다(API 문서 Caching and freshness).
    d.say('실행 상태가 지연 응답이라 1분 뒤 다시 읽습니다.');
    await d.sleep(60_000);
    r = await d.client.get<RunsResponse>('/runs', { weeks: 4 });
  }
  return { runs: r.body, stale: r.stale };
}

export async function collect(d: Deps): Promise<CollectResult> {
  const { client, store, cfg, say } = d;
  const { runs, stale } = await readRuns(d);
  store.writeJson('status.json', { checkedAt: d.now().toISOString(), runs, runsStale: stale, problem: null }, true);

  const { completed, inProgress } = runState(runs);
  if (inProgress) say(`${inProgress.week_start} 주 측정 진행 중(${inProgress.questions_completed}/${inProgress.questions_total}).`);
  if (!completed || stale) return { state: 'no-completed-week' };
  const week = completed.week_start;
  const prevWeek = addWeeks(week, -1);

  const existing = store.manifest(week);
  // 이미 끝난 주는 카드 후보의 답변 원문만 다시 확인해, 빠진 것이 있을 때만 받는다(카드 고르기 규칙이 바뀐 경우 등).
  const fillOnly = existing?.status === 'complete';

  const nowIso = () => d.now().toISOString();
  const m: Manifest = existing ?? {
    week,
    status: 'collecting',
    startedAt: nowIso(),
    updatedAt: nowIso(),
    finishedAt: null,
    requests: 0,
    targets: [],
    leaderChanges: [],
    regionalLeaves: [],
    regionalQuestions: [],
    cardQuestions: {},
    stop: null,
    staleResponses: [],
    errors: [],
  };
  if (!fillOnly) {
    m.status = 'collecting';
    m.stop = null;
  }
  const save = () => {
    m.updatedAt = nowIso();
    store.saveManifest(m);
  };
  if (!fillOnly) store.writeJson(store.weekRel(week, rel.runs), { request: { path: '/runs', query: {} }, fetchedAt: nowIso(), status: 200, etag: null, stale, body: runs });

  // 이미 받은 파일과 없다고 기록한 자료(404 등)는 다시 부르지 않는다. 없는 자료는 기록하고 넘어간다.
  const fetchOnce = async <T>(r: string, path: string, query: Query = {}): Promise<T | null> => {
    const have = store.body<T>(week, r);
    if (have !== null) return have;
    if (m.errors.some((e) => e.rel === r)) return null;
    try {
      const res = await client.get<T>(path, query);
      store.save(week, r, res, nowIso());
      m.requests++;
      if (res.stale && !m.staleResponses.includes(r)) m.staleResponses.push(r);
      if (m.requests % 20 === 0) save();
      return res.body;
    } catch (err) {
      if (err instanceof ApiError && (err.status === 404 || err.status === 410 || err.status === 400)) {
        m.errors.push({ rel: r, code: err.code, message: err.message });
        return null;
      }
      throw err;
    }
  };

  // 지난주에 저장한 응답을 이번 주 자리로 옮겨 쓴다(호출 없음).
  const reuse = (fromWeek: Week, fromRel: string, toRel: string): boolean => {
    const s = store.read<unknown>(fromWeek, fromRel);
    if (!s) return false;
    store.writeJson(store.weekRel(week, toRel), s);
    return true;
  };

  // 카테고리마다 순위표, 서비스별 언급 수, 인용 출처(두 주), 순위 추이를 받는다.
  const detail = async (keys: string[]): Promise<void> => {
    const c = cfg.collect;
    for (const key of keys) {
      const rankings = await fetchOnce<CategoryRankingsResponse>(rel.rankings(key), `/categories/${key}/rankings`, { limit: c.rankingsLimit });
      await fetchOnce(rel.matrix(key), `/categories/${key}/matrix`, { limit: c.matrixLimit });
      await fetchOnce(rel.citations(key), `/categories/${key}/citations`, { week, limit: c.citationsLimit, urls: c.citationsUrls });
      if (!store.has(week, rel.citationsPrev(key)) && !reuse(prevWeek, rel.citations(key), rel.citationsPrev(key))) {
        await fetchOnce(rel.citationsPrev(key), `/categories/${key}/citations`, { week: prevWeek, limit: c.citationsLimit, urls: c.citationsUrls });
      }
      if (!store.has(week, rel.history(key))) {
        const prevHistory = store.read<CategoryHistoryResponse>(prevWeek, rel.history(key));
        if (prevHistory && rankings) {
          // 26주 이력은 처음 대상이 된 주에만 받고, 그 뒤로는 이번 주 순위를 이어 붙인다.
          const body = extendHistory(prevHistory.body, rankings, c.historyWeeks, c.historyTop);
          store.writeJson(store.weekRel(week, rel.history(key)), { ...prevHistory, fetchedAt: nowIso(), request: { path: prevHistory.request.path, query: { ...prevHistory.request.query, extended_from: prevWeek } }, body });
        } else {
          await fetchOnce(rel.history(key), `/categories/${key}/history`, { weeks: c.historyWeeks, top: c.historyTop });
        }
      }
    }
  };

  const cardAnswers = async (): Promise<void> => {
    const c = cfg.collect;
    // 카드 후보 카테고리만 질문 목록과 대표 질문의 답변 원문을 받는다.
    // 답변 유무 조건 없이 고른 카드의 카테고리를 먼저 받아, 답변이 없어 카드에서 빠지는 후보를 줄인다.
    const report = buildReport(loadWeek(store, week), cfg, { requireAnswers: false });
    const candidateKeys = cardQuestionKeys(report.all, report.cards, cfg.cards.max * c.cardQuestionsPerCard);
    const byImportance = [...report.cards, ...[...report.all].sort((a, b) => b.importance - a.importance)];
    for (const key of candidateKeys) {
      const top = byImportance.find((s) => s.anomaly.categoryKey === key && s.anomaly.kind !== 'regional');
      const brand = top ? focusId(top.anomaly) : null;
      const qs = await fetchOnce<CategoryQuestionsResponse>(rel.questions(key), `/categories/${key}/questions`, { limit: c.categoryQuestionsLimit });
      const ranked = [...(qs?.questions ?? [])].filter((q) => q.status === 'active' && q.region_id === null).sort((a, b) => b.rank.score - a.rank.score);
      // 대표 질문의 답변이 모두 비었거나 카드 브랜드가 나오지 않으면 다음 질문을 받는다. 질문 수는 cardQuestionTries까지.
      let firstGot: string | null = null;
      let firstText: string | null = null;
      for (const q of ranked.slice(0, c.cardQuestionTries)) {
        const got = await fetchOnce<QuestionResultsResponse>(rel.questionResults(q.slug), `/questions/${q.slug}/results`);
        if (!got) continue;
        firstGot ??= q.slug;
        if (!hasAnswerText(got)) continue;
        firstText ??= q.slug;
        if (mentionsBrand(got, brand)) {
          firstText = q.slug;
          break;
        }
      }
      const chosen = firstText ?? firstGot;
      if (chosen) m.cardQuestions[key] = chosen;
    }
    save();
  };

  // 지난주 /categories 저장분이 없는 첫 주에는 1위를 견줄 수 없으므로, 세부 대상이 아닌 카테고리의 순위표를 받아
  // previous_rank로 지난주 1위를 찾는다. 저장분이 있는 주에는 부르지 않는다.
  const leaderTables = async (): Promise<void> => {
    if (store.has(prevWeek, rel.categories)) return;
    const all = store.body<CategoriesResponse>(week, rel.categories)?.categories ?? [];
    for (const x of all) {
      if (x.leaders.length === 0 || store.has(week, rel.rankings(x.key))) continue;
      await fetchOnce<CategoryRankingsResponse>(rel.leaderTable(x.key), `/categories/${x.key}/rankings`, { week, limit: cfg.collect.leaderTableLimit });
    }
    save();
    // 1위가 바뀐 카테고리는 새 1위를 어느 서비스가 언급했는지 보여야 하므로 모두 세부 대상에 넣는다.
    const changed = leaderBoard(loadWeek(store, week)).changes.map((x) => x.key);
    m.leaderChanges = changed;
    m.targets.push(...changed.filter((k) => !m.targets.includes(k)));
    save();
    await detail(changed);
    save();
  };

  if (fillOnly) {
    const before = m.requests;
    try {
      await leaderTables();
      await cardAnswers();
    } catch (err) {
      if (!(err instanceof QuotaStop)) throw err;
      save();
      say(err.message);
    }
    return { state: 'up-to-date', week, requests: m.requests - before };
  }

  try {
    await fetchOnce('models.json', '/models');
    const categories = await fetchOnce<CategoriesResponse>(rel.categories, '/categories', { limit: 1000 });
    if (!categories) throw new Error('/categories 응답이 없습니다.');

    if (m.targets.length === 0) {
      const prev = store.body<CategoriesResponse>(prevWeek, rel.categories);
      const plan = selectTargets(categories.categories, prev?.categories ?? null, cfg.collect);
      m.targets = plan.targets;
      m.leaderChanges = plan.leaderChanges;
      save();
      say(`카테고리 ${categories.total}개 대조, 1위 교체 ${plan.leaderChanges.length}곳, 세부 대상 ${plan.targets.length}곳.`);
    }

    const c = cfg.collect;
    await detail(m.targets);
    save();

    const regions = await fetchOnce<RegionsResponse>(rel.regions, '/regions');
    if (regions) {
      const pairs = pickRegionalPairs(regions.regions, m.targets, c);
      m.regionalLeaves = [...new Set(pairs.map((p) => p.leaf))];
      for (const leaf of m.regionalLeaves) {
        await fetchOnce(rel.rankings(leaf), `/categories/${leaf}/rankings`, { limit: c.rankingsLimit });
      }
      for (const p of pairs) {
        const got = await fetchOnce(rel.questionResults(p.slug), `/questions/${p.slug}/results`, { region_id: p.region.id });
        if (got && !m.regionalQuestions.includes(p.slug)) m.regionalQuestions.push(p.slug);
      }
      save();
    }

    await cardAnswers();
    await leaderTables();
    // 1위 교체를 모두 받은 뒤 카드 후보가 바뀔 수 있어, 새로 든 후보의 답변만 더 받는다.
    await cardAnswers();
    m.status = 'complete';
    m.finishedAt = nowIso();
    save();
    return { state: 'complete', week, requests: m.requests };
  } catch (err) {
    if (err instanceof QuotaStop) {
      m.status = 'partial';
      m.stop = { reason: err.message, at: nowIso(), retryAfterSec: err.retryAfterSec };
      save();
      say(err.message);
      return { state: 'partial', week, requests: m.requests };
    }
    m.status = 'partial';
    m.stop = { reason: String(err instanceof Error ? err.message : err), at: nowIso(), retryAfterSec: null };
    save();
    throw err;
  }
}
