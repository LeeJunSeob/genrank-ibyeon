import type { CategoryCitationsResponse, SourceType } from '../api/types.ts';
import type { Config } from '../config.ts';
import type { CitationAnomaly, TypeShare } from './types.ts';
import { separated, wilson } from './stats.ts';

export const SOURCE_TYPES: SourceType[] = [
  'portal', 'social', 'community', 'directory', 'shopping', 'media', 'reference', 'public', 'other',
];

// 출처 유형 비중 = 서비스 전체의 responses 합 / answers 합(자체 계산값).
// API 문서 Conventions: 서비스별 비중은 responses / answers다.
export function typeCounts(c: CategoryCitationsResponse): Map<string, { k: number; n: number }> {
  const out = new Map<string, { k: number; n: number }>();
  for (const t of c.types) {
    out.set(t.type, {
      k: t.by_model.reduce((s, m) => s + m.responses, 0),
      n: t.by_model.reduce((s, m) => s + m.answers, 0),
    });
  }
  return out;
}

export function typeShares(c: CategoryCitationsResponse): Map<string, number> {
  return new Map([...typeCounts(c)].map(([t, { k, n }]) => [t, n > 0 ? k / n : 0]));
}

export function totalAnswers(c: CategoryCitationsResponse): number {
  return c.answers.reduce((s, a) => s + a.answers, 0);
}

function topDomain(c: CategoryCitationsResponse) {
  const d = [...c.domains].sort((a, b) => b.responses - a.responses || a.domain.localeCompare(b.domain))[0];
  return d ? { domain: d.domain, type: d.type, responses: d.responses } : null;
}

export function detectCitationShift(
  now: CategoryCitationsResponse | null,
  prev: CategoryCitationsResponse | null,
  cfg: Config['detect'],
): CitationAnomaly[] {
  // 2026-10-18 이전 주는 서비스별 집계(answers)가 비어 있어 비교하지 않는다.
  if (!now || !prev || !now.week_start || !prev.week_start) return [];
  if (now.answers.length === 0 || prev.answers.length === 0) return [];
  const answersNow = totalAnswers(now);
  const answersPrev = totalAnswers(prev);
  if (answersNow < cfg.citation.minAnswers || answersPrev < cfg.citation.minAnswers) return [];

  const cNow = typeCounts(now);
  const cPrev = typeCounts(prev);
  const shares: TypeShare[] = SOURCE_TYPES.map((type) => {
    const a = cNow.get(type) ?? { k: 0, n: answersNow };
    const b = cPrev.get(type) ?? { k: 0, n: answersPrev };
    const pNow = a.n > 0 ? a.k / a.n : 0;
    const pPrev = b.n > 0 ? b.k / b.n : 0;
    const ciNow = wilson(a.k, a.n, cfg.ciZ);
    const ciPrev = wilson(b.k, b.n, cfg.ciZ);
    const delta = pNow - pPrev;
    // 변화 폭이 기준 이상이고 두 주의 95% 구간이 겹치지 않을 때만 유의한 이동으로 본다.
    const significant = Math.abs(delta) * 100 >= cfg.citation.minTypeShiftPt && separated(ciNow, ciPrev);
    return { type, now: pNow, prev: pPrev, delta, kNow: a.k, nNow: a.n, kPrev: b.k, nPrev: b.n, ciNow, ciPrev, significant };
  });
  const gain = shares.reduce((m, s) => (s.delta > m.delta ? s : m), shares[0]);
  const loss = shares.reduce((m, s) => (s.delta < m.delta ? s : m), shares[0]);
  const typeShifted = gain.significant || loss.significant;

  const tNow = topDomain(now);
  const tPrev = topDomain(prev);
  const domainChanged = tNow !== null && tPrev !== null && tNow.domain !== tPrev.domain;
  if (!typeShifted && !domainChanged) return [];

  return [
    {
      kind: 'citation',
      sub: typeShifted && domainChanged ? 'both' : typeShifted ? 'type' : 'domain',
      categoryKey: now.category.key,
      week: now.week_start,
      prevWeek: prev.week_start,
      gain,
      loss,
      shares,
      topDomain: domainChanged && tNow && tPrev ? { now: tNow, prev: tPrev } : null,
      answersNow,
      answersPrev,
    },
  ];
}
