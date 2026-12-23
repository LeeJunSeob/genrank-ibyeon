// 카드 문장 틀. 언어 모델 없이 종류별 틀 여러 개 가운데 조건에 맞는 첫 틀을 고른다.
// 숫자는 API 값을 그대로 넣고, 비율은 자체 계산값임을 사실 표에서 구분한다.

import type { CitationAnomaly, RankAnomaly, RegionalAnomaly, SplitAnomaly } from '../detect/types.ts';
import { formatInt, formatPct, formatPt, josa } from '../util/korean.ts';

export const TYPE_LABEL: Record<string, string> = {
  portal: '포털',
  social: '소셜',
  community: '커뮤니티',
  directory: '디렉터리',
  shopping: '쇼핑',
  media: '언론',
  reference: '참고 자료',
  public: '공공 기관',
  other: '기타',
};

export const TYPE_HINT: Record<string, string> = {
  portal: '포털 첫 화면과 검색',
  social: '블로그와 소셜 미디어',
  community: '커뮤니티와 질문 게시판',
  directory: '지도, 예약, 리뷰 플랫폼',
  shopping: '쇼핑몰과 가격 비교',
  media: '언론사',
  reference: '백과사전과 참고 문서',
  public: '공공 기관',
  other: '그 밖의 사이트',
};

// calc: 본문(인용 문구)에 실제로 들어간 자체 계산값의 이름. 인용 문구 꼬리말에 이것만 적는다.
export type Text = { title: string; body: string; template: string; calc: string[] };

type Rule<A> = { id: string; calc: string[]; when: (a: A) => boolean; make: (a: A, cat: string) => Omit<Text, 'template' | 'calc'> };

function pick<A>(rules: Rule<A>[], a: A, cat: string): Text {
  const r = rules.find((x) => x.when(a)) ?? rules[rules.length - 1];
  return { ...r.make(a, cat), template: r.id, calc: r.calc };
}

// 인용 문구 꼬리말: '연속 1위 기간은', '서비스별 언급 비율과 두 서비스의 차이는'
export function calcSubject(items: string[]): string {
  if (items.length === 0) return '';
  if (items.length === 1) return josa(items[0], '은/는');
  if (items.length === 2) return `${josa(items[0], '과/와')} ${josa(items[1], '은/는')}`;
  return `${items.slice(0, -1).join(', ')}, ${josa(items[items.length - 1], '은/는')}`;
}

const RATE = '서비스별 언급 비율';
const SUM = '4주 언급 수 합계';
const NAME_MATCH = '지역명을 뗀 이름 대조(추정)';
const SHARE = '출처 유형별 인용 비중';

const rankRules: Rule<RankAnomaly>[] = [
  {
    id: 'rank-leader-long',
    calc: ['연속 1위 기간'],
    when: (a) => a.sub === 'leader' && (a.tenureWeeks ?? 0) >= 4 && a.displaced !== null,
    make: (a, cat) => ({
      title: `${cat} 1위, ${a.tenureWeeks}주 만에 교체`,
      body:
        `${josa(a.entity.name, '이/가')} 지난주 ${a.previousRank}위에서 1위로 올라서고, ` +
        `${a.tenureWeeks}주 연속 1위였던 ${josa(a.displaced!.name, '은/는')} ` +
        (a.displaced!.rank === null ? '순위표 밖으로 밀려났다.' : `${a.displaced!.rank}위로 내려갔다.`),
    }),
  },
  {
    id: 'rank-leader',
    calc: [],
    when: (a) => a.sub === 'leader',
    make: (a, cat) => ({
      title: `${cat} 1위 교체`,
      body:
        `${josa(a.entity.name, '이/가')} 지난주 ${a.previousRank}위에서 이번 주 1위가 되었` +
        (a.displaced
          ? `고, 지난주 1위 ${josa(a.displaced.name, '은/는')} ${a.displaced.rank === null ? '순위표 밖으로 밀려났다.' : `${a.displaced.rank}위가 되었다.`}`
          : '다.'),
    }),
  },
  {
    id: 'rank-new',
    calc: [],
    when: (a) => a.sub === 'new',
    make: (a, cat) => ({
      title: `${cat} ${a.rank}위에 새로 오른 ${a.entity.name}`,
      body: `지난주 순위가 없던 ${josa(a.entity.name, '이/가')} 이번 주 ${cat} ${a.rank}위에 올랐다(지난주 순위가 없으면 새로 들어왔거나 지난주와 비교할 수 없는 경우다).`,
    }),
  },
  {
    id: 'rank-up',
    calc: ['계단 수'],
    when: (a) => a.sub === 'up',
    make: (a, cat) => ({
      title: `${a.entity.name}, ${cat} ${a.previousRank}위에서 ${a.rank}위로 상승`,
      body: `${a.entity.name}의 ${cat} 순위가 지난주 ${a.previousRank}위에서 이번 주 ${a.rank}위로 ${(a.previousRank ?? a.rank) - a.rank}계단 올랐다.`,
    }),
  },
  {
    id: 'rank-down',
    calc: ['계단 수'],
    when: () => true,
    make: (a, cat) => ({
      title: `${a.entity.name}, ${cat} ${a.previousRank}위에서 ${a.rank}위로 하락`,
      body: `${a.entity.name}의 ${cat} 순위가 지난주 ${a.previousRank}위에서 이번 주 ${a.rank}위로 ${a.rank - (a.previousRank ?? a.rank)}계단 내려갔다.`,
    }),
  },
];

const splitRules: Rule<SplitAnomaly>[] = [
  {
    id: 'split-only',
    calc: [RATE],
    when: (a) => a.sub === 'only',
    make: (a, cat) => {
      const others = a.rates.filter((r) => r.rate !== null && r.model_id !== a.high.model_id);
      const maxOther = others.reduce((m, r) => Math.max(m, r.rate ?? 0), 0);
      return {
        title: `${a.entity.name} 언급, ${a.high.name}에 집중`,
        body:
          `${cat} 질문의 최근 4주 답변에서 ${josa(a.entity.name, '은/는')} ${a.high.name} 답변의 ${formatPct(a.high.rate ?? 0)}에 나왔으나 ` +
          `다른 서비스 ${others.length}곳에서는 모두 ${formatPct(maxOther)} 이하였다.`,
      };
    },
  },
  {
    id: 'split-gap',
    calc: [RATE, '두 서비스의 차이'],
    when: () => true,
    make: (a, cat) => ({
      title: `${cat}, ${josa(a.high.name, '과/와')} ${a.low.name}의 추천이 갈림`,
      body:
        `${josa(a.entity.name, '은/는')} 최근 4주 ${a.high.name} 답변의 ${formatPct(a.high.rate ?? 0)}에서 언급되었으나 ` +
        `${a.low.name} 답변에서는 ${formatPct(a.low.rate ?? 0)}에 그쳐 두 서비스의 차이가 ${formatPt(a.gap)}였다.`,
    }),
  },
];

const regionalRules: Rule<RegionalAnomaly>[] = [
  {
    id: 'regional-unranked',
    calc: [SUM, NAME_MATCH],
    when: (a) => a.sub === 'national' && a.nationalMatch === null,
    make: (a, cat) => ({
      title: `${a.region.name} ${cat} 질문 최다 언급, 전국 순위 밖의 ${a.top.name}`,
      body:
        `${a.region.name} ${cat} 질문의 최근 4주 답변에서 ${josa(a.top.name, '이/가')} ${formatInt(a.top.mentions)}회로 가장 많이 언급되었으나, ` +
        `지역명을 뗀 이름으로 대조하면 같은 브랜드가 전국 ${cat} 순위표에 없다` +
        (a.nationalLeader ? `(전국 1위는 ${a.nationalLeader.name}).` : '.'),
    }),
  },
  {
    id: 'regional-national',
    calc: [SUM, NAME_MATCH],
    when: (a) => a.sub === 'national' && a.nationalMatch !== null,
    make: (a, cat) => ({
      title: `전국 ${a.nationalMatch!.rank}위 브랜드와 이름이 같은 ${a.top.name}, ${a.region.name} ${cat} 질문에서 최다 언급`,
      body:
        `${a.region.name} ${cat} 질문의 최근 4주 답변에서 ${josa(a.top.name, '이/가')} ${formatInt(a.top.mentions)}회로 가장 많이 언급되었다. ` +
        `지역명을 뗀 이름이 전국 ${a.nationalMatch!.rank}위 ${josa(a.nationalMatch!.name, '과/와')} 같아 동일 브랜드로 보았다` +
        `(추정, GenRank에서는 지역 브랜드와 전국 브랜드가 서로 다른 개체다).`,
    }),
  },
  {
    id: 'regional-peer',
    calc: [SUM, NAME_MATCH],
    when: () => true,
    make: (a, cat) => ({
      title: `${a.region.name} ${cat} 질문, 다른 지역과 다른 최다 언급`,
      body:
        `${cat} 지역 질문 ${a.peer?.of ?? 0}개 가운데 ${a.peer?.regions ?? 0}개에서는 ${josa(a.peer?.name ?? '', '이/가')} 가장 많이 언급되었으나 ` +
        `${a.region.name}에서는 ${josa(a.top.name, '이/가')} ${formatInt(a.top.mentions)}회로 가장 많았다(지역명을 뗀 이름이 같아 동일 브랜드로 본 추정).`,
    }),
  },
];

const citationRules: Rule<CitationAnomaly>[] = [
  {
    id: 'citation-move',
    calc: [SHARE],
    when: (a) => a.sub !== 'domain' && a.gain.significant && a.loss.significant && a.gain.delta > 0 && a.loss.delta < 0,
    make: (a, cat) => {
      const g = TYPE_LABEL[a.gain.type];
      const l = TYPE_LABEL[a.loss.type];
      return {
        title: `${cat} 추천 근거, ${l}에서 ${josa(g, '으로/로')} 이동`,
        body:
          `${cat} 카테고리의 답변에서 ${g} 출처를 인용한 비중이 지난주 ${formatPct(a.gain.prev)}에서 이번 주 ${josa(formatPct(a.gain.now), '으로/로')} 늘고, ` +
          `${l} 출처 비중은 ${formatPct(a.loss.prev)}에서 ${josa(formatPct(a.loss.now), '으로/로')} 줄었다.` +
          (a.topDomain
            ? ` 가장 많이 인용된 도메인도 ${a.topDomain.prev.domain}에서 ${josa(a.topDomain.now.domain, '으로/로')} 바뀌었다.`
            : ''),
      };
    },
  },
  {
    id: 'citation-type',
    calc: [SHARE],
    when: (a) => a.sub !== 'domain',
    make: (a, cat) => {
      const cands = [a.gain, a.loss].filter((x) => x.significant);
      const s = cands.length === 2 ? (Math.abs(a.gain.delta) >= Math.abs(a.loss.delta) ? a.gain : a.loss) : (cands[0] ?? a.gain);
      const up = s.delta > 0;
      return {
        title: `${cat} 카테고리 답변의 ${TYPE_LABEL[s.type]} 인용 비중 ${formatPt(s.delta)} ${up ? '증가' : '감소'}`,
        body: `${cat} 카테고리의 답변에서 ${TYPE_LABEL[s.type]} 출처를 인용한 비중이 지난주 ${formatPct(s.prev)}에서 이번 주 ${josa(formatPct(s.now), '으로/로')} ${up ? '늘었다' : '줄었다'}.`,
      };
    },
  },
  {
    id: 'citation-domain',
    calc: [],
    when: () => true,
    make: (a, cat) => {
      const part = (d: { domain: string; type: string; responses: number } | undefined) =>
        d ? `${d.domain}(${TYPE_LABEL[d.type] ?? d.type}, 답변 ${formatInt(d.responses)}건)` : '';
      return {
        title: `${cat} 최다 인용 도메인, ${a.topDomain?.prev.domain}에서 ${josa(a.topDomain?.now.domain ?? '', '으로/로')} 교체`,
        body: `${cat} 카테고리의 답변에서 가장 많이 인용된 도메인이 지난주 ${part(a.topDomain?.prev)}에서 이번 주 ${josa(part(a.topDomain?.now), '으로/로')} 바뀌었다.`,
      };
    },
  },
];

export function rankText(a: RankAnomaly, cat: string): Text {
  return pick(rankRules, a, cat);
}
export function splitText(a: SplitAnomaly, cat: string): Text {
  return pick(splitRules, a, cat);
}
export function regionalText(a: RegionalAnomaly, cat: string): Text {
  return pick(regionalRules, a, cat);
}
export function citationText(a: CitationAnomaly, cat: string): Text {
  return pick(citationRules, a, cat);
}
