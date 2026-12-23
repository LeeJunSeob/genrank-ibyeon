import type { Week } from '../api/types.ts';
import type { Backing } from './backing.ts';

export type AnomalyKind = 'rank' | 'split' | 'regional' | 'citation';

export const KIND_LABEL: Record<AnomalyKind, string> = {
  rank: '순위 급변',
  split: 'AI 서비스 간 분열',
  regional: '지역 이변',
  citation: '인용 출처 이동',
};

export const KIND_ORDER: AnomalyKind[] = ['rank', 'split', 'regional', 'citation'];

export type EntityRef = { id: string; slug: string; name: string };

export type RankAnomaly = {
  kind: 'rank';
  sub: 'leader' | 'up' | 'down' | 'new';
  categoryKey: string;
  week: Week;
  previousWeek: Week | null;
  entity: EntityRef;
  rank: number;
  previousRank: number | null;
  // 1위 교체일 때 밀려난 직전 1위
  displaced: (EntityRef & { rank: number | null }) | null;
  // 직전 1위가 지난주까지 연속으로 1위였던 주 수(history로 계산, 없으면 null)
  tenureWeeks: number | null;
  // 새 1위가 전에도 1위였던 가장 최근 주(history 범위 안, 없으면 null)
  lastLedWeek: Week | null;
  // 새 1위와 직전 1위를 AI 서비스마다 견준 결과(1위 교체가 아니거나 자료가 없으면 null)
  backing: Backing | null;
};

export type SurfaceRate = {
  model_id: string;
  // 화면용 서비스 이름(표기표)과 API가 준 모델 이름
  name: string;
  model: string;
  mentions: number;
  trials: number;
  // mentions / trials, 자체 계산값. 시도 수가 기준보다 적으면 null
  rate: number | null;
  // rate의 95% 신뢰구간(Wilson), rate가 null이면 null
  ci: [number, number] | null;
};

export type SplitAnomaly = {
  kind: 'split';
  sub: 'gap' | 'only';
  categoryKey: string;
  week: Week;
  window: { from_week: Week; to_week: Week };
  entity: EntityRef;
  rank: number;
  high: SurfaceRate;
  low: SurfaceRate;
  gap: number;
  rates: SurfaceRate[];
};

export type RegionalAnomaly = {
  kind: 'regional';
  sub: 'national' | 'peer';
  categoryKey: string; // 지역 질문의 업종(leaf)
  week: Week;
  region: { id: string; slug: string; name: string };
  questionSlug: string;
  // 지역 질문에서 4주 언급 합이 가장 많은 지역 브랜드(자체 계산값)
  top: EntityRef & { mentions: number };
  // 이름 대조로 찾은 전국 브랜드(추정). 없으면 전국 순위 밖
  nationalMatch: (EntityRef & { rank: number }) | null;
  nationalLeader: (EntityRef & { rank: number }) | null;
  // 지역끼리 비교: 같은 업종의 다른 지역에서 가장 많이 최다 언급된 이름
  peer: { name: string; regions: number; of: number } | null;
};

export type TypeShare = {
  type: string;
  now: number;
  prev: number;
  delta: number;
  // 비중의 원값(그 유형을 인용한 답변 수 / 답변 수)과 95% 신뢰구간, 두 주의 구간이 겹치지 않는지
  kNow: number;
  nNow: number;
  kPrev: number;
  nPrev: number;
  ciNow: [number, number];
  ciPrev: [number, number];
  significant: boolean;
};

export type CitationAnomaly = {
  kind: 'citation';
  sub: 'type' | 'domain' | 'both';
  categoryKey: string;
  week: Week;
  prevWeek: Week;
  gain: TypeShare;
  loss: TypeShare;
  shares: TypeShare[];
  topDomain: {
    now: { domain: string; type: string; responses: number };
    prev: { domain: string; type: string; responses: number };
  } | null;
  answersNow: number;
  answersPrev: number;
};

export type Anomaly = RankAnomaly | SplitAnomaly | RegionalAnomaly | CitationAnomaly;

export type Scored = {
  anomaly: Anomaly;
  magnitude: number;
  interest: number;
  rankHeight: number;
  importance: number;
};
