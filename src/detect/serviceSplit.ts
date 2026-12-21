import type { CategoryMatrixResponse } from '../api/types.ts';
import type { Config } from '../config.ts';
import type { SplitAnomaly, SurfaceRate } from './types.ts';
import { surfaceLabel } from '../util/surface.ts';

// 브랜드 한 줄의 서비스별 언급 비율(mentions / trials). API는 개수만 주므로 비율은 자체 계산값이다.
export function surfaceRates(matrix: CategoryMatrixResponse, rowIndex: number, minTrials: number, labels: Record<string, string> = {}): SurfaceRate[] {
  const row = matrix.rows[rowIndex];
  return row.cells.map((c) => {
    const s = matrix.surfaces.find((x) => x.model_id === c.model_id);
    return {
      model_id: c.model_id,
      name: surfaceLabel(c.model_id, s?.name, labels),
      model: s?.name ?? c.model_id,
      mentions: c.mentions,
      trials: c.trials,
      rate: c.trials >= minTrials && c.trials > 0 ? c.mentions / c.trials : null,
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
    const rates = surfaceRates(matrix, i, minTrials, labels);
    const valid = rates.filter((r): r is SurfaceRate & { rate: number } => r.rate !== null);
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
