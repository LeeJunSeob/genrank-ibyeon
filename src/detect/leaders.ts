// 카테고리마다 이번 주와 지난주의 1위를 대조한다(GenRank 원값끼리 비교).
// 지난주 /categories 저장분이 있으면 그것과 견주고, 없으면 순위표의 previous_rank로 지난주 1위를 찾는다.

import type { CategoryRankingsResponse } from '../api/types.ts';
import type { WeekData } from '../data/load.ts';

export type LeaderChange = { key: string; nowId: string; now: string; prevId: string | null; prev: string | null };
export type LeaderBoard = {
  // 두 주의 1위를 모두 알아 비교한 카테고리 키
  checked: Set<string>;
  changes: LeaderChange[];
};

// 순위표 한 장에서 이번 주 1위와 지난주 1위를 읽는다. 지난주와 비교할 수 없으면 null
type Leaders = { nowId: string; now: string; prevId: string | null; prev: string | null; changed: boolean };

export function leaderFromRankings(r: CategoryRankingsResponse): Leaders | null {
  const now = r.rankings.find((x) => x.rank === 1);
  if (!now || !r.rankings.some((x) => x.previous_rank !== null)) return null;
  const before = now.previous_rank === 1 ? now : r.rankings.find((x) => x.previous_rank === 1);
  return { nowId: now.id, now: now.name, prevId: before?.id ?? null, prev: before?.name ?? null, changed: before !== now };
}

export function leaderBoard(data: WeekData): LeaderBoard {
  const checked = new Set<string>();
  const changes: LeaderChange[] = [];
  const prev = new Map((data.prevCategories?.categories ?? []).map((c) => [c.key, c.leaders[0] ?? null]));
  for (const c of data.categories?.categories ?? []) {
    const now = c.leaders[0];
    if (!now) continue;
    if (data.prevCategories) {
      const before = prev.get(c.key);
      if (before === undefined) continue;
      checked.add(c.key);
      if (before?.id !== now.id) changes.push({ key: c.key, nowId: now.id, now: now.name, prevId: before?.id ?? null, prev: before?.name ?? null });
      continue;
    }
    const table = data.leaderTable(c.key);
    const seen = table ? leaderFromRankings(table) : null;
    if (!seen) continue;
    checked.add(c.key);
    if (seen.changed) changes.push({ key: c.key, nowId: seen.nowId, now: seen.now, prevId: seen.prevId, prev: seen.prev });
  }
  return { checked, changes };
}
