import type { Category } from '../api/types.ts';
import type { Config } from '../config.ts';
import { KIND_ORDER, type Anomaly, type Scored } from './types.ts';

// 변동 크기. 종류마다 0~1 언저리로 맞춘다.
export function magnitude(a: Anomaly, s: Config['score'], d: Config['detect']): number {
  let m = 0;
  switch (a.kind) {
    case 'rank':
      if (a.sub === 'leader') m = s.leaderChangeBase + s.leaderTenureStep * Math.min(a.tenureWeeks ?? 0, s.leaderTenureCap);
      else if (a.sub === 'new') m = (d.rank.newEntryMaxRank + 1 - a.rank) / d.rank.newEntryMaxRank;
      else m = Math.abs((a.previousRank ?? a.rank) - a.rank) / s.moveDivisor;
      break;
    case 'split':
      m = a.gap;
      break;
    case 'regional':
      m = a.nationalMatch === null ? s.regionalUnrankedMagnitude : Math.min(1, (a.nationalMatch.rank - 1) / s.regionalRankDivisor);
      if (a.sub === 'peer' && a.nationalMatch !== null) m = Math.max(m, 0.5);
      break;
    case 'citation': {
      const pt = Math.max(Math.abs(a.gain.delta), Math.abs(a.loss.delta)) * 100;
      m = Math.max(pt / s.citationShiftDivisor, a.topDomain ? s.citationDomainMagnitude : 0);
      break;
    }
  }
  return Math.min(m, s.magnitudeCap);
}

// 카테고리 관심도. GenRank 원값인 질문 수(전국 + 지역)를 로그로 눌러 0.5~1로 맞춘다.
export function interest(cat: Category | undefined, maxQuestions: number, s: Config['score']): number {
  if (!cat || maxQuestions <= 0) return s.interestFloor;
  const q = cat.questions + cat.regional_questions;
  return s.interestFloor + (1 - s.interestFloor) * (Math.log1p(q) / Math.log1p(maxQuestions));
}

// 순위 높이 = 1 / sqrt(순위). 위쪽 순위의 변화를 더 크게 본다.
export function rankHeight(a: Anomaly, s: Config['score']): number {
  let r: number | null = null;
  if (a.kind === 'rank') r = a.sub === 'down' ? (a.previousRank ?? a.rank) : a.rank;
  else if (a.kind === 'split') r = a.rank;
  else if (a.kind === 'regional') r = a.nationalMatch ? 1 : null;
  if (r === null || r < 1) return s.rankHeightFallback;
  return 1 / Math.sqrt(r);
}

export function scoreAll(anomalies: Anomaly[], categories: Category[], cfg: Config): Scored[] {
  const byKey = new Map(categories.map((c) => [c.key, c]));
  const maxQ = categories.reduce((m, c) => Math.max(m, c.questions + c.regional_questions), 0);
  return anomalies.map((a) => {
    const mag = magnitude(a, cfg.score, cfg.detect);
    const int = interest(byKey.get(a.categoryKey), maxQ, cfg.score);
    const rh = rankHeight(a, cfg.score);
    return { anomaly: a, magnitude: mag, interest: int, rankHeight: rh, importance: Math.round(mag * int * rh * 1000) / 1000 };
  });
}

// 카드 고르기: 후보가 있는 종류마다 중요도가 높은 것을 minPerKind장까지 먼저 넣고,
// 나머지는 중요도 순으로 채운다. 종류별 상한(maxPerKind)과 카테고리당 상한(maxPerCategory)을 지킨다.
// weight를 주면 고르는 순서에만 중요도 x weight를 쓴다(답변 원문이 없는 후보를 뒤로 미룰 때). 카드에 적는 중요도와 카드 순서는 그대로다.
export function selectCards(scored: Scored[], c: Config['cards'], weight: (s: Scored) => number = () => 1): Scored[] {
  const w = new Map(scored.map((s) => [s, s.importance * weight(s)]));
  const sorted = [...scored].sort((a, b) => w.get(b)! - w.get(a)! || b.importance - a.importance || idOf(a).localeCompare(idOf(b)));
  const picked: Scored[] = [];
  const perCat = new Map<string, number>();
  const perKind = new Map<string, number>();
  const take = (s: Scored): boolean => {
    if (picked.length >= c.max || picked.includes(s)) return false;
    const n = perCat.get(s.anomaly.categoryKey) ?? 0;
    const k = perKind.get(s.anomaly.kind) ?? 0;
    if (n >= c.maxPerCategory || k >= c.maxPerKind[s.anomaly.kind]) return false;
    picked.push(s);
    perCat.set(s.anomaly.categoryKey, n + 1);
    perKind.set(s.anomaly.kind, k + 1);
    return true;
  };
  for (let round = 0; round < c.minPerKind; round++) {
    for (const kind of KIND_ORDER) {
      for (const s of sorted) if (s.anomaly.kind === kind && take(s)) break;
    }
  }
  for (const s of sorted) take(s);
  return picked.sort((a, b) => b.importance - a.importance || idOf(a).localeCompare(idOf(b)));
}

export function idOf(s: Scored): string {
  return anomalyId(s.anomaly);
}

export function anomalyId(a: Anomaly): string {
  const safe = (v: string) => v.toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-|-$/g, '');
  switch (a.kind) {
    case 'rank':
      return safe(`rank-${a.sub}-${a.categoryKey}-${a.entity.slug}`);
    case 'split':
      return safe(`split-${a.categoryKey}-${a.entity.slug}`);
    case 'regional':
      return safe(`regional-${a.categoryKey}-${a.region.slug}`);
    case 'citation':
      return safe(`citation-${a.categoryKey}`);
  }
}
