import type { Region } from '../api/types.ts';
import type { Config } from '../config.ts';
import { detailedKeys, type WeekData } from '../data/load.ts';
import { detectCitationShift } from './citationShift.ts';
import { detectRankShift } from './rankShift.ts';
import { detectRegional } from './regional.ts';
import { scoreAll, selectCards } from './score.ts';
import { detectServiceSplit } from './serviceSplit.ts';
import type { Anomaly, Scored } from './types.ts';

export function regionalPairsByLeaf(data: WeekData): Map<string, { region: Region; slug: string }[]> {
  const out = new Map<string, { region: Region; slug: string }[]>();
  for (const region of data.regions?.regions ?? []) {
    for (const leaf of region.leaves) {
      const list = out.get(leaf.key) ?? [];
      list.push({ region, slug: `${leaf.key}--${region.slug}` });
      out.set(leaf.key, list);
    }
  }
  return out;
}

export function detectAll(data: WeekData, cfg: Config): Anomaly[] {
  const out: Anomaly[] = [];
  for (const key of detailedKeys(data)) {
    const d = data.category(key);
    out.push(...detectRankShift({ rankings: d.rankings, history: d.history, cfg: cfg.detect }));
    out.push(...detectServiceSplit(d.matrix, cfg.detect, data.week, cfg.site.surfaceLabels));
    out.push(...detectCitationShift(d.citations, d.citationsPrev, cfg.detect));
  }
  for (const [leafKey, pairs] of regionalPairsByLeaf(data)) {
    const withResults = pairs.map((p) => ({ ...p, result: data.question(p.slug) })).filter((p) => p.result !== null);
    if (withResults.length === 0) continue;
    out.push(
      ...detectRegional({
        leafKey,
        week: data.week,
        leafRankings: data.category(leafKey).rankings,
        pairs: withResults,
        cfg: cfg.detect,
      }),
    );
  }
  return out;
}

export type WeekReport = { all: Scored[]; cards: Scored[] };

export function buildReport(data: WeekData, cfg: Config): WeekReport {
  const anomalies = detectAll(data, cfg);
  const all = scoreAll(anomalies, data.categories?.categories ?? [], cfg);
  return { all, cards: selectCards(all, cfg.cards) };
}

// 지난주 저장분과 견줘 1위가 바뀐 카테고리(/categories의 leaders, GenRank 원값 대조)
export function leaderChanges(data: WeekData): string[] {
  if (!data.categories || !data.prevCategories) return [];
  const prev = new Map(data.prevCategories.categories.map((c) => [c.key, c.leaders[0]?.id ?? null]));
  return data.categories.categories
    .filter((c) => prev.has(c.key) && (c.leaders[0]?.id ?? null) !== prev.get(c.key) && c.leaders.length > 0)
    .map((c) => c.key);
}
