import type { CategoryMatrixResponse } from '../api/types.ts';
import type { Config } from '../config.ts';
import type { SplitAnomaly, SurfaceRate } from './types.ts';
import { surfaceLabel } from '../util/surface.ts';
import { separated, wilson } from './stats.ts';

// 브랜드 한 줄의 서비스별 언급 비율(mentions / trials). API는 개수만 주므로 비율은 자체 계산값이다.
export function surfaceRates(
  matrix: CategoryMatrixResponse,
  rowIndex: number,
  minTrials: number,
  labels: Record<string, string> = {},
  z = 1.96,
): SurfaceRate[] {
  const row = matrix.rows[rowIndex];
  return row.cells.map((c) => {
    const s = matrix.surfaces.find((x) => x.model_id === c.model_id);
    const ok = c.trials >= minTrials && c.trials > 0;
    return {
      model_id: c.model_id,
      name: surfaceLabel(c.model_id, s?.name, labels),
      model: s?.name ?? c.model_id,
      mentions: c.mentions,
      trials: c.trials,
      rate: ok ? c.mentions / c.trials : null,
      ci: ok ? wilson(c.mentions, c.trials, z) : null,
    };
  });
}

export function detectServiceSplit(
  matrix: CategoryMatrixResponse | null,
  cfg: Config['detect'],
  week: string,
  labels: Record<string, string> = {},
): SplitAnomaly[] {
  if (!matrix || matrix.rows.length === 0 || matrix.surfaces.length < 2) return [];
  const { topN, minTrials, minGap, onlyHighMin, onlyLowMax } = cfg.split;
  const out: SplitAnomaly[] = [];

  matrix.rows.forEach((row, i) => {
    if (row.rank === null || row.rank > topN) return;
    const rates = surfaceRates(matrix, i, minTrials, labels, cfg.ciZ);
    const valid = rates.filter((r): r is SurfaceRate & { rate: number; ci: [number, number] } => r.rate !== null && r.ci !== null);
    if (valid.length < 2) return;
    let high = valid[0];
    let low = valid[0];
    for (const r of valid) {
      if (r.rate > high.rate) high = r;
      if (r.rate < low.rate) low = r;
    }
    const gap = high.rate - low.rate;
    const only = high.rate >= onlyHighMin && valid.every((r) => r === high || r.rate <= onlyLowMax);
    if (gap < minGap && !only) return;
    // 표본이 작아 생긴 차이를 걸러 낸다. 가장 높은 서비스와 비교 대상의 95% 구간이 겹치면 분열로 보지 않는다.
    const rival = only ? valid.filter((r) => r !== high).reduce((m, r) => (r.rate > m.rate ? r : m)) : low;
    if (!separated(high.ci, rival.ci)) return;
    out.push({
      kind: 'split',
      sub: only ? 'only' : 'gap',
      categoryKey: matrix.category.key,
      week,
      window: matrix.window,
      entity: { id: row.id, slug: row.slug, name: row.name },
      rank: row.rank,
      high,
      low,
      gap,
      rates,
    });
  });
  return out;
}
