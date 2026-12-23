// 빈 상태 확인용 시나리오. 예시 데이터로 만든 사이트를 바꿔 각 상태의 화면을 만들어 본다.
// node src/cli/build.ts --source=fixtures --scenario=nodata

import type { Config } from '../config.ts';
import type { CategoryData } from '../data/load.ts';
import type { Site } from './pages.ts';
import { buildWeek } from './site.ts';

export const SCENARIOS = {
  nodata: '수집분이 전혀 없음(첫 배포, 캐시 없음)',
  partial: '이번 주를 일부만 수집함(하루 한도에서 멈춤)',
  nocards: '기준을 넘은 이변이 없어 카드 0장',
  nokey: 'API 키가 비어 이번 실행에서 수집하지 못함',
} as const;

export type Scenario = keyof typeof SCENARIOS;

const EMPTY: CategoryData = { rankings: null, history: null, matrix: null, citations: null, citationsPrev: null, questions: null };

export function applyScenario(site: Site, scenario: Scenario, cfg: Config): Site {
  const latest = site.latest;
  const replaceLatest = (wb: NonNullable<Site['latest']>): Site => ({ ...site, weeks: [...site.weeks.slice(0, -1), wb], latest: wb });
  switch (scenario) {
    case 'nodata':
      return { ...site, weeks: [], latest: null };
    case 'nokey':
      return { ...site, status: { checkedAt: site.status?.checkedAt ?? new Date(0).toISOString(), runs: site.status?.runs ?? null, runsStale: null, problem: { code: 'missing-key', message: 'GENRANK_API_KEY가 설정되지 않았습니다.' } } };
    case 'nocards':
      return latest ? replaceLatest({ ...latest, cards: [], candidates: 0, eligible: 0 }) : site;
    case 'partial': {
      if (!latest?.data.manifest) return site;
      const targets = latest.data.manifest.targets;
      const kept = new Set(targets.slice(0, Math.ceil(targets.length / 2)));
      const base = latest.data;
      const data = {
        ...base,
        manifest: { ...base.manifest!, status: 'partial' as const, finishedAt: null },
        category: (key: string) => (kept.has(key) ? base.category(key) : EMPTY),
      };
      return replaceLatest(buildWeek(data, cfg));
    }
  }
}
