// 새 1위의 근거가 얼마나 넓은지 본다: AI 서비스마다 두 브랜드의 최근 4주 언급 수(GenRank 원값)를 견준다.
// 1위를 지킨 카테고리도 같은 방법으로 1위와 2위를 견줘, 바뀐 곳과 비교할 기준으로 쓴다.

import type { CategoryMatrixResponse } from '../api/types.ts';
import type { WeekData } from '../data/load.ts';
import { surfaceLabel } from '../util/surface.ts';
import type { LeaderBoard } from './leaders.ts';

export type ServiceView = { id: string; name: string; now: number; prev: number; trials: number; side: 'now' | 'prev' | 'tie' };
// ahead: 새 1위를 더 많이 언급한 서비스 수, behind: 지난주 1위를 더 많이 언급한 서비스 수
export type Backing = { views: ServiceView[]; ahead: number; behind: number };

// 두 브랜드 가운데 하나라도 서비스별 언급 수 자료에 없으면 견주지 않는다(null).
export function backingOf(matrix: CategoryMatrixResponse | null, nowId: string, prevId: string, labels: Record<string, string>): Backing | null {
  const a = matrix?.rows.find((r) => r.id === nowId);
  const b = matrix?.rows.find((r) => r.id === prevId);
  if (!matrix || !a || !b) return null;
  const views = matrix.surfaces.map((s, i): ServiceView => {
    const now = a.cells[i]?.mentions ?? 0;
    const prev = b.cells[i]?.mentions ?? 0;
    return {
      id: s.model_id,
      name: surfaceLabel(s.model_id, s.name, labels),
      now,
      prev,
      trials: a.cells[i]?.trials ?? b.cells[i]?.trials ?? 0,
      side: now > prev ? 'now' : now < prev ? 'prev' : 'tie',
    };
  });
  return { views, ahead: views.filter((v) => v.side === 'now').length, behind: views.filter((v) => v.side === 'prev').length };
}

// 근거가 넓은 교체: 새 1위 쪽 AI가 절반을 넘고, 지난주 1위 쪽보다 둘 이상 많다.
export const isFirm = (b: Backing): boolean => b.ahead > b.views.length / 2 && b.ahead - b.behind >= 2;

export type BackedChange = { key: string; now: string; prev: string; backing: Backing };
export type BackingReport = {
  services: number;
  changed: BackedChange[];
  // 1위를 지킨 카테고리에서 1위를 2위보다 더 많이 언급한 서비스 수
  kept: number[];
};

export function backingReport(data: WeekData, board: LeaderBoard, labels: Record<string, string>): BackingReport {
  const changed: BackedChange[] = [];
  for (const c of board.changes) {
    if (!c.prevId || !c.prev) continue;
    const backing = backingOf(data.category(c.key).matrix, c.nowId, c.prevId, labels);
    if (backing) changed.push({ key: c.key, now: c.now, prev: c.prev, backing });
  }
  const moved = new Set(board.changes.map((c) => c.key));
  const kept: number[] = [];
  for (const key of board.checked) {
    if (moved.has(key)) continue;
    const { matrix, rankings } = data.category(key);
    const [first, second] = rankings?.rankings ?? [];
    const backing = first && second ? backingOf(matrix, first.id, second.id, labels) : null;
    if (backing) kept.push(backing.ahead);
  }
  const services = Math.max(0, ...changed.map((c) => c.backing.views.length));
  return { services, changed, kept };
}

// 다음 주에 볼 접전: 1위를 지켰지만 2위와의 점수 차(1위 점수 대비, 자체 계산값)가 작은 카테고리
export type CloseRace = { key: string; first: string; second: string; gap: number };

export function closeRaces(data: WeekData, board: LeaderBoard, maxGap: number, limit: number): CloseRace[] {
  const moved = new Set(board.changes.map((c) => c.key));
  const parents = new Set((data.categories?.categories ?? []).map((c) => c.parent_key));
  return (data.categories?.categories ?? [])
    .filter((c) => board.checked.has(c.key) && !moved.has(c.key) && !parents.has(c.key) && c.leaders.length > 1 && c.leaders[0].score > 0)
    .map((c) => ({ key: c.key, first: c.leaders[0].name, second: c.leaders[1].name, gap: (c.leaders[0].score - c.leaders[1].score) / c.leaders[0].score }))
    .filter((r) => r.gap <= maxGap)
    .sort((a, b) => a.gap - b.gap)
    .slice(0, limit);
}
