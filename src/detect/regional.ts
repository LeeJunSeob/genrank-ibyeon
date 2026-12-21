import type { CategoryRankingsResponse, QuestionResultsResponse, Region } from '../api/types.ts';
import type { Config } from '../config.ts';
import type { RegionalAnomaly } from './types.ts';

export function normalizeName(name: string): string {
  return name.replace(/\s+/g, '').toLowerCase();
}

// 지역 브랜드 이름에서 앞에 붙은 지역명(이름, 별칭)을 떼어 전국 브랜드 이름과 대조할 형태로 만든다.
// 지역 브랜드와 전국 브랜드는 GenRank에서 서로 다른 개체라 이 대조는 추정이다.
export function stripRegionPrefix(name: string, region: Pick<Region, 'name_ko' | 'aliases'>): string {
  const s = name.replace(/\s+/g, '');
  const prefixes = [region.name_ko, ...region.aliases]
    .map((p) => p.replace(/\s+/g, ''))
    .filter((p) => p.length > 0)
    .sort((a, b) => b.length - a.length);
  for (const p of prefixes) {
    if (s.startsWith(p) && s.length > p.length) return s.slice(p.length).toLowerCase();
  }
  return s.toLowerCase();
}

export type RegionalTop = { id: string; slug: string; name: string; mentions: number; meanRank: number };

// 지역 질문의 최근 4주 칸(cells_4w)을 브랜드별로 더해 가장 많이 언급된 곳을 찾는다(자체 계산값).
export function regionalTop(result: QuestionResultsResponse): RegionalTop | null {
  const totals = new Map<string, { mentions: number; rankSum: number; rankN: number }>();
  for (const c of result.cells_4w.cells) {
    const t = totals.get(c.entity_id) ?? { mentions: 0, rankSum: 0, rankN: 0 };
    t.mentions += c.mentions;
    if (c.mean_rank !== null && c.mentions > 0) {
      t.rankSum += c.mean_rank * c.mentions;
      t.rankN += c.mentions;
    }
    totals.set(c.entity_id, t);
  }
  let best: RegionalTop | null = null;
  for (const [id, t] of totals) {
    const e = result.entities.find((x) => x.id === id);
    if (!e) continue;
    const cand: RegionalTop = { id, slug: e.slug, name: e.name, mentions: t.mentions, meanRank: t.rankN ? t.rankSum / t.rankN : 99 };
    if (
      !best ||
      cand.mentions > best.mentions ||
      (cand.mentions === best.mentions && cand.meanRank < best.meanRank) ||
      (cand.mentions === best.mentions && cand.meanRank === best.meanRank && cand.name < best.name)
    ) {
      best = cand;
    }
  }
  return best;
}

type Input = {
  leafKey: string;
  week: string;
  leafRankings: CategoryRankingsResponse | null;
  pairs: { region: Region; slug: string; result: QuestionResultsResponse | null }[];
  cfg: Config['detect'];
};

export function detectRegional({ leafKey, week, leafRankings, pairs, cfg }: Input): RegionalAnomaly[] {
  const national = leafRankings?.rankings ?? [];
  if (national.length === 0) return [];
  const byName = new Map(national.map((r) => [normalizeName(r.name), r]));
  const leaderRow = national.find((r) => r.rank === 1) ?? null;
  const nationalLeader = leaderRow ? { id: leaderRow.id, slug: leaderRow.slug, name: leaderRow.name, rank: 1 } : null;
  const { minNationalRank, minMentions, minRegionsForPeerCompare } = cfg.regional;

  const seen = pairs
    .map((p) => {
      if (!p.result) return null;
      const top = regionalTop(p.result);
      if (!top || top.mentions < minMentions) return null;
      const norm = stripRegionPrefix(top.name, p.region);
      const m = byName.get(norm);
      return { ...p, top, norm, match: m ? { id: m.id, slug: m.slug, name: m.name, rank: m.rank } : null };
    })
    .filter((x): x is NonNullable<typeof x> => x !== null);

  const out: RegionalAnomaly[] = [];
  const flagged = new Set<string>();
  const make = (p: (typeof seen)[number], sub: RegionalAnomaly['sub'], peer: RegionalAnomaly['peer']): RegionalAnomaly => ({
    kind: 'regional',
    sub,
    categoryKey: leafKey,
    week,
    region: { id: p.region.id, slug: p.region.slug, name: p.region.name_ko },
    questionSlug: p.slug,
    top: { id: p.top.id, slug: p.top.slug, name: p.top.name, mentions: p.top.mentions },
    nationalMatch: p.match,
    nationalLeader,
    peer,
  });

  for (const p of seen) {
    if (p.match === null || p.match.rank >= minNationalRank) {
      out.push(make(p, 'national', null));
      flagged.add(p.slug);
    }
  }

  if (seen.length >= minRegionsForPeerCompare) {
    const counts = new Map<string, number>();
    for (const p of seen) counts.set(p.norm, (counts.get(p.norm) ?? 0) + 1);
    const [modeNorm, modeCount] = [...counts.entries()].sort((a, b) => b[1] - a[1])[0];
    if (modeCount * 2 > seen.length) {
      const modeName = seen.find((p) => p.norm === modeNorm)?.match?.name ?? modeNorm;
      for (const p of seen) {
        if (p.norm !== modeNorm && !flagged.has(p.slug)) {
          out.push(make(p, 'peer', { name: modeName, regions: modeCount, of: seen.length }));
        }
      }
    }
  }
  return out;
}
