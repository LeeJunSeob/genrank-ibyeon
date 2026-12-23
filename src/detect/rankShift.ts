import type { CategoryHistoryResponse, CategoryRankingsResponse } from '../api/types.ts';
import type { Config } from '../config.ts';
import { comparable } from './methodology.ts';
import type { RankAnomaly } from './types.ts';

type Input = {
  rankings: CategoryRankingsResponse | null;
  history: CategoryHistoryResponse | null;
  cfg: Config['detect'];
};

function versionOf(history: CategoryHistoryResponse | null, week: string | null): string | null {
  if (!history || !week) return null;
  return history.weeks.find((w) => w.week_start === week)?.methodology_version ?? null;
}

// 직전 1위가 지난주까지 연속으로 1위였던 주 수. 방법론이 끊긴 구간에서 멈춘다.
export function leaderTenure(history: CategoryHistoryResponse, entityId: string, endWeek: string, continuity: number[][]): number {
  const idx = history.weeks.findIndex((w) => w.week_start === endWeek);
  if (idx < 0) return 0;
  const rankAt = new Map<string, number>();
  for (const p of history.points) if (p.entity_id === entityId) rankAt.set(p.week_start, p.rank);
  let n = 0;
  for (let i = idx; i >= 0; i--) {
    const w = history.weeks[i];
    if (rankAt.get(w.week_start) !== 1) break;
    if (i < idx && !comparable(w.methodology_version, history.weeks[i + 1].methodology_version, continuity)) break;
    n++;
  }
  return n;
}

// 새 1위가 endWeek 이전에 마지막으로 1위였던 주
export function lastLed(history: CategoryHistoryResponse, entityId: string, endWeek: string): string | null {
  const weeks = history.points.filter((p) => p.entity_id === entityId && p.rank === 1 && p.week_start < endWeek).map((p) => p.week_start);
  return weeks.sort().at(-1) ?? null;
}

export function detectRankShift({ rankings, history, cfg }: Input): RankAnomaly[] {
  if (!rankings || rankings.rankings.length === 0) return [];
  const { topN, bigMoveMin, newEntryMaxRank } = cfg.rank;
  const week = rankings.week_start;
  const prevWeek = rankings.previous_week;

  // 방법론 메이저 번호가 바뀐 주는 지난주와 비교하지 않는다.
  const vNow = rankings.methodology_version ?? versionOf(history, week);
  const vPrev = versionOf(history, prevWeek);
  if (prevWeek === null || !comparable(vNow, vPrev, cfg.methodologyContinuity)) return [];

  const rows = rankings.rankings;
  const out: RankAnomaly[] = [];
  const base = { kind: 'rank' as const, categoryKey: rankings.category.key, week, previousWeek: prevWeek, lastLedWeek: null, backing: null };
  const ref = (r: { id: string; slug: string; name: string }) => ({ id: r.id, slug: r.slug, name: r.name });

  const leader = rows.find((r) => r.rank === 1);
  let displacedId: string | null = null;
  if (leader && leader.previous_rank !== null && leader.previous_rank !== 1) {
    const old = rows.find((r) => r.previous_rank === 1) ?? null;
    let displaced: RankAnomaly['displaced'] = old ? { ...ref(old), rank: old.rank } : null;
    if (!displaced && history) {
      // 직전 1위가 이번 주 순위표 밖으로 나간 경우 history에서 이름을 찾는다.
      const p = history.points.find((x) => x.week_start === prevWeek && x.rank === 1);
      const e = p ? history.entities.find((x) => x.id === p.entity_id) : undefined;
      if (e) displaced = { ...ref(e), rank: null };
    }
    displacedId = displaced?.id ?? null;
    out.push({
      ...base,
      sub: 'leader',
      entity: ref(leader),
      rank: 1,
      previousRank: leader.previous_rank,
      displaced,
      tenureWeeks: displaced && history ? leaderTenure(history, displaced.id, prevWeek, cfg.methodologyContinuity) : null,
      lastLedWeek: history ? lastLed(history, leader.id, prevWeek) : null,
    });
  }

  for (const r of rows) {
    if (r.rank === 1 && displacedId !== null) continue;
    if (r.id === displacedId) continue;
    const inTop = r.rank <= topN || (r.previous_rank !== null && r.previous_rank <= topN);
    if (!inTop) continue;
    if (r.previous_rank === null) {
      if (r.rank <= newEntryMaxRank) {
        out.push({ ...base, sub: 'new', entity: ref(r), rank: r.rank, previousRank: null, displaced: null, tenureWeeks: null });
      }
      continue;
    }
    const delta = r.previous_rank - r.rank;
    if (Math.abs(delta) >= bigMoveMin) {
      out.push({
        ...base,
        sub: delta > 0 ? 'up' : 'down',
        entity: ref(r),
        rank: r.rank,
        previousRank: r.previous_rank,
        displaced: null,
        tenureWeeks: null,
      });
    }
  }
  return out;
}
