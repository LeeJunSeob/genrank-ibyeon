import { createHash } from 'node:crypto';
import type { Category } from '../api/types.ts';
import type { Config } from '../config.ts';
import { KIND_ORDER, type Anomaly, type Scored } from './types.ts';

// 변동 크기. 종류마다 0~1 언저리로 맞춘다.
export function magnitude(a: Anomaly, s: Config['score'], d: Config['detect']): number {
  let m = 0;
  switch (a.kind) {
    case 'rank':
      // 1위 교체는 오래 지킨 1위일수록, 새 1위 쪽 AI가 지난주 1위 쪽보다 많을수록 크게 본다.
      if (a.sub === 'leader') {
        const b = a.backing;
        const share = b && b.views.length ? Math.max(0, b.ahead - b.behind) / b.views.length : 0;
        m = s.leaderChangeBase + s.leaderTenureStep * Math.min(a.tenureWeeks ?? 0, s.leaderTenureCap) + s.leaderBackingWeight * share;
      }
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
// eligible을 주면 그 조건을 통과한 후보만 고른다(답변 원문을 발췌할 수 없는 후보를 뺄 때). 이 조건이 종류별 최소 장수보다 앞선다.
export function selectCards(scored: Scored[], c: Config['cards'], eligible: (s: Scored) => boolean = () => true): Scored[] {
  const sorted = scored.filter(eligible).sort((a, b) => b.importance - a.importance || idOf(a).localeCompare(idOf(b)));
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

// 후보를 구분하는 원래 이름(브랜드 slug가 한글이면 한글이 그대로 든다)
export function anomalyKey(a: Anomaly): string {
  switch (a.kind) {
    case 'rank':
      return `rank-${a.sub}-${a.categoryKey}-${a.entity.slug}`;
    case 'split':
      return `split-${a.categoryKey}-${a.entity.slug}`;
    case 'regional':
      return `regional-${a.categoryKey}-${a.region.slug}`;
    case 'citation':
      return `citation-${a.categoryKey}`;
  }
}

// 파일 이름에 쓸 수 있는 글자(영문 소문자, 숫자, 줄표)만 남긴다. 빠진 글자 자리의 줄표는 하나로 줄이고 앞뒤 줄표는 없앤다.
export function safeName(v: string): string {
  return v.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
}

export function anomalyId(a: Anomaly): string {
  return safeName(anomalyKey(a));
}

// 한 주의 카드 파일 이름. 한글이 빠져 이름이 겹치면 겹친 카드마다 원래 이름의 짧은 해시를 붙여 구분한다.
export function uniqueCardIds(anomalies: Anomaly[]): string[] {
  const base = anomalies.map(anomalyId);
  const count = new Map<string, number>();
  for (const id of base) count.set(id, (count.get(id) ?? 0) + 1);
  return base.map((id, i) =>
    (count.get(id) ?? 0) > 1 ? `${id}-${createHash('sha1').update(anomalyKey(anomalies[i])).digest('hex').slice(0, 6)}` : id,
  );
}
