// 수집 계획을 정하는 순수 함수. 호출 수를 줄이는 판단을 여기에 모은다.

import type {
  Category,
  CategoryHistoryResponse,
  CategoryRankingsResponse,
  Region,
  Run,
  RunsResponse,
} from '../api/types.ts';
import type { Config } from '../config.ts';
import type { Scored } from '../detect/types.ts';

export type RunState = { completed: Run | null; inProgress: Run | null };

// 한국어 전국 실행 가운데 가장 최근의 완료 주와, 그보다 뒤에 진행 중인 주
export function runState(runs: RunsResponse): RunState {
  const national = runs.runs
    .filter((r) => r.scope === 'national' && (r.language === 'ko' || r.language === null))
    .sort((a, b) => b.week_start.localeCompare(a.week_start));
  const completed = national.find((r) => r.status === 'completed') ?? null;
  const latest = national[0] ?? null;
  const inProgress = latest && latest.status !== 'completed' && (!completed || latest.week_start > completed.week_start) ? latest : null;
  return { completed, inProgress };
}

export function leafKeys(categories: Category[]): Set<string> {
  const parents = new Set(categories.map((c) => c.parent_key).filter((k): k is string => k !== null));
  return new Set(categories.filter((c) => !parents.has(c.key) && c.brands > 0).map((c) => c.key));
}

// 카테고리의 최상위 분류(level 1) 키
export function rootOf(key: string, byKey: Map<string, Category>): string {
  let cur = byKey.get(key);
  const seen = new Set<string>();
  while (cur && cur.parent_key && byKey.has(cur.parent_key) && !seen.has(cur.key)) {
    seen.add(cur.key);
    cur = byKey.get(cur.parent_key);
  }
  return cur?.key ?? key;
}

// 세부 대상 고르기: 지난주 저장분과 견줘 1위가 바뀐 업종을 먼저 넣고(상한 있음),
// 나머지는 최상위 분류(products, services, places 등)마다 돌아가며 관심도(질문 수) 순으로 하나씩 채운다.
// 한 분류(예: 지역 업종이 많은 services)로 쏠리지 않게 하기 위함이다.
export function selectTargets(
  categories: Category[],
  prevCategories: Category[] | null,
  c: Config['collect'],
): { targets: string[]; leaderChanges: string[] } {
  const leaves = leafKeys(categories);
  const byKey = new Map(categories.map((x) => [x.key, x]));
  const prevLeader = new Map((prevCategories ?? []).map((x) => [x.key, x.leaders[0]?.id ?? null]));
  const leaderChanges = categories
    .filter((x) => prevLeader.has(x.key) && x.leaders.length > 0 && x.leaders[0].id !== prevLeader.get(x.key))
    .map((x) => x.key);

  const interest = (x: Category) => x.questions + x.regional_questions;
  const byInterest = categories
    .filter((x) => leaves.has(x.key))
    .sort((a, b) => interest(b) - interest(a) || a.key.localeCompare(b.key));

  const targets: string[] = [];
  const cap = Math.floor(c.targetCount * c.leaderChangeShare);
  for (const x of byInterest.filter((y) => leaderChanges.includes(y.key)).slice(0, cap)) targets.push(x.key);

  const queues = new Map<string, Category[]>();
  for (const x of byInterest) {
    if (targets.includes(x.key)) continue;
    const root = rootOf(x.key, byKey);
    queues.set(root, [...(queues.get(root) ?? []), x]);
  }
  // 분류 순서는 그 분류에서 관심도가 가장 높은 업종 순
  const order = [...queues.keys()];
  while (targets.length < c.targetCount && order.some((r) => (queues.get(r) ?? []).length > 0)) {
    for (const root of order) {
      if (targets.length >= c.targetCount) break;
      const next = queues.get(root)?.shift();
      if (next) targets.push(next.key);
    }
  }
  return { targets, leaderChanges };
}

// 지난주에 저장한 history에 이번 주 rankings를 이어 붙인다. history 호출 1건을 아낀다.
// API의 history는 남은 주 가운데 한 번이라도 상위 top위에 든 브랜드의 주별 순위를 top위 밖이어도 함께 준다.
// 잇기도 같게 한다: 이번 주 top위 안의 브랜드와 이미 추적 중인 브랜드의 이번 주 순위(rankings에 있는 만큼)를 붙이고,
// 남은 주에서 한 번도 top위 안에 들지 못한 브랜드는 덜어 낸다.
export function extendHistory(
  prev: CategoryHistoryResponse,
  rankings: CategoryRankingsResponse,
  maxWeeks: number,
  top: number,
): CategoryHistoryResponse {
  const week = rankings.week_start;
  const weeks = [...prev.weeks.filter((w) => w.week_start < week), { week_start: week, methodology_version: rankings.methodology_version }].slice(-maxWeeks);
  const keep = new Set(weeks.map((w) => w.week_start));
  const tracked = new Set(prev.entities.map((e) => e.id));
  const newTop = rankings.rankings.filter((r) => r.rank <= top);
  const kept = [
    ...prev.points.filter((p) => keep.has(p.week_start) && p.week_start !== week),
    ...rankings.rankings.filter((r) => r.rank <= top || tracked.has(r.id)).map((r) => ({ week_start: week, entity_id: r.id, rank: r.rank, score: r.score })),
  ];
  const ids = new Set(kept.filter((p) => p.rank <= top).map((p) => p.entity_id));
  const points = kept.filter((p) => ids.has(p.entity_id));
  const current = new Map(rankings.rankings.map((r) => [r.id, r]));
  const entities = new Map<string, CategoryHistoryResponse['entities'][number]>();
  for (const e of prev.entities) if (ids.has(e.id)) entities.set(e.id, { ...e, current_rank: current.get(e.id)?.rank ?? null });
  for (const r of newTop) entities.set(r.id, { id: r.id, slug: r.slug, name: r.name, current_rank: r.rank });
  return { meta: rankings.meta, category: prev.category, weeks, entities: [...entities.values()], points };
}

export type RegionalPair = { leaf: string; region: Region; slug: string };

// 지역 질문 고르기: 세부 대상에 든 업종을 먼저, 공개 기준을 통과한 쌍을 먼저 고른다.
export function pickRegionalPairs(regions: Region[], targets: string[], c: Config['collect']): RegionalPair[] {
  const byLeaf = new Map<string, { region: Region; published: boolean }[]>();
  for (const region of regions) {
    for (const leaf of region.leaves) {
      const list = byLeaf.get(leaf.key) ?? [];
      list.push({ region, published: leaf.published });
      byLeaf.set(leaf.key, list);
    }
  }
  const rank = (leaf: string) => (targets.includes(leaf) ? targets.indexOf(leaf) : targets.length + 1);
  const leaves = [...byLeaf.keys()]
    .sort((a, b) => rank(a) - rank(b) || byLeaf.get(b)!.length - byLeaf.get(a)!.length || a.localeCompare(b))
    .slice(0, c.regionalLeafLimit);
  // 한 업종이 질문 상한을 다 쓰지 않도록 업종마다 몫을 나누고, 남는 몫은 다음 차례에 채운다.
  const perLeaf = Math.max(1, Math.ceil(c.regionalQuestionLimit / Math.max(1, leaves.length)));
  const queues = leaves.map((leaf) => ({
    leaf,
    pairs: [...byLeaf.get(leaf)!].sort((a, b) => Number(b.published) - Number(a.published) || a.region.slug.localeCompare(b.region.slug)),
  }));
  const out: RegionalPair[] = [];
  for (let round = 0; out.length < c.regionalQuestionLimit && queues.some((q) => q.pairs.length > 0); round++) {
    for (const q of queues) {
      const take = q.pairs.splice(0, round === 0 ? perLeaf : 1);
      for (const p of take) {
        if (out.length >= c.regionalQuestionLimit) return out;
        out.push({ leaf: q.leaf, region: p.region, slug: `${q.leaf}--${p.region.slug}` });
      }
    }
  }
  return out;
}

// 답변 원문을 받을 카테고리: 고른 카드(picked)의 카테고리를 먼저, 나머지 후보 카테고리를 중요도 순으로 채워 limit개.
// 지역 이변 카드는 그 지역 질문의 답변을 이미 받으므로 뺀다. 카드 순서가 바뀌어도(답변 유무 보정) 들어올 후보까지 미리 받는다.
export function cardQuestionKeys(all: Scored[], picked: Scored[], limit: number): string[] {
  const byImportance = (list: Scored[]) => [...list].sort((a, b) => b.importance - a.importance);
  const out: string[] = [];
  for (const s of [...byImportance(picked), ...byImportance(all)]) {
    if (out.length >= limit) break;
    if (s.anomaly.kind === 'regional' || out.includes(s.anomaly.categoryKey)) continue;
    out.push(s.anomaly.categoryKey);
  }
  return out;
}
