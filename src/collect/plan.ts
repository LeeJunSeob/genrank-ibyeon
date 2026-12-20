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

// 세부 대상 고르기: 지난주 저장분과 견줘 1위가 바뀐 업종을 먼저 넣고(상한 있음),
// 나머지는 질문 수(전국 + 지역)가 많은 순으로 채운다.
export function selectTargets(
  categories: Category[],
  prevCategories: Category[] | null,
  c: Config['collect'],
): { targets: string[]; leaderChanges: string[] } {
  const leaves = leafKeys(categories);
  const prevLeader = new Map((prevCategories ?? []).map((x) => [x.key, x.leaders[0]?.id ?? null]));
  const leaderChanges = categories
    .filter((x) => prevLeader.has(x.key) && x.leaders.length > 0 && x.leaders[0].id !== prevLeader.get(x.key))
    .map((x) => x.key);

  const interest = (x: Category) => x.questions + x.regional_questions;
  const byInterest = categories
    .filter((x) => leaves.has(x.key))
    .sort((a, b) => interest(b) - interest(a) || a.key.localeCompare(b.key));
  const changedLeaves = byInterest.filter((x) => leaderChanges.includes(x.key));

  const targets: string[] = [];
  const cap = Math.floor(c.targetCount * c.leaderChangeShare);
  for (const x of changedLeaves.slice(0, cap)) targets.push(x.key);
  for (const x of byInterest) {
    if (targets.length >= c.targetCount) break;
    if (!targets.includes(x.key)) targets.push(x.key);
  }
  return { targets, leaderChanges };
}

// 지난주에 저장한 history에 이번 주 rankings 상위를 이어 붙인다. history 호출 1건을 아낀다.
export function extendHistory(
  prev: CategoryHistoryResponse,
  rankings: CategoryRankingsResponse,
  maxWeeks: number,
  top: number,
): CategoryHistoryResponse {
  const week = rankings.week_start;
  const weeks = [...prev.weeks.filter((w) => w.week_start < week), { week_start: week, methodology_version: rankings.methodology_version }].slice(-maxWeeks);
  const keep = new Set(weeks.map((w) => w.week_start));
  const newTop = rankings.rankings.filter((r) => r.rank <= top);
  const points = [
    ...prev.points.filter((p) => keep.has(p.week_start) && p.week_start !== week),
    ...newTop.map((r) => ({ week_start: week, entity_id: r.id, rank: r.rank, score: r.score })),
  ];
  const ids = new Set(points.map((p) => p.entity_id));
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
  const out: RegionalPair[] = [];
  for (const leaf of leaves) {
    const pairs = [...byLeaf.get(leaf)!].sort((a, b) => Number(b.published) - Number(a.published) || a.region.slug.localeCompare(b.region.slug));
    for (const p of pairs) {
      if (out.length >= c.regionalQuestionLimit) return out;
      out.push({ leaf, region: p.region, slug: `${leaf}--${p.region.slug}` });
    }
  }
  return out;
}
