// 카드 문장 틀. 언어 모델 없이 종류별 틀 여러 개 가운데 조건에 맞는 첫 틀을 고른다.
// 숫자는 API 값을 그대로 넣고, 비율은 자체 계산값임을 사실 표에서 구분한다.

import type { CitationAnomaly, RankAnomaly, RegionalAnomaly, SplitAnomaly } from '../detect/types.ts';
import { formatInt, formatPct, formatPt, josa } from '../util/korean.ts';
import { formatWeekLong } from '../util/week.ts';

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

// summary: 첫 화면에 쓰는 짧은 본문. 옆에 그림으로 보이는 내용(AI별 비교)은 뺀다. 없으면 body를 쓴다.
export type Text = { title: string; body: string; summary?: string; template: string; calc: string[] };

type Rule<A> = { id: string; calc: string[] | ((a: A) => string[]); when: (a: A) => boolean; make: (a: A, cat: string) => Omit<Text, 'template' | 'calc'> };

function pick<A>(rules: Rule<A>[], a: A, cat: string): Text {
  const r = rules.find((x) => x.when(a)) ?? rules[rules.length - 1];
  return { ...r.make(a, cat), template: r.id, calc: typeof r.calc === 'function' ? r.calc(a) : r.calc };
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

const BACKING = 'AI별 언급 수 비교';
// 제목에 두 브랜드 이름을 함께 넣는 길이의 상한(글자 수)
const TITLE_NAMES_MAX = 24;

// 직전 1위가 얼마나 오래 지켰는지, 아니면 새 1위가 되찾은 자리인지 한 문장으로 적는다.
function leaderHistory(a: RankAnomaly): { text: string; calc: boolean } {
  if (a.lastLedWeek) return { text: `${formatWeekLong(a.lastLedWeek).replace(`${a.week.slice(0, 4)}년 `, '')} 주 이후 다시 1위다.`, calc: false };
  if ((a.tenureWeeks ?? 0) >= 2) return { text: `${josa(a.displaced!.name, '은/는')} ${a.tenureWeeks}주 연속 지키던 1위를 내주었다.`, calc: true };
  return { text: '', calc: false };
}

// 새 1위를 AI 서비스 몇 곳이 뒷받침하는지 적는다.
function backingLine(a: RankAnomaly): string {
  const b = a.backing;
  if (!b) return '';
  const n = b.views.length;
  const to = josa(a.entity.name, '을/를');
  if (b.ahead === n) return `최근 4주 답변에서는 AI ${n}곳이 모두 ${to} 더 많이 언급했다.`;
  if (b.ahead === 0) return `그러나 최근 4주 답변에서 ${to} 더 많이 언급한 AI는 ${n}곳 중 한 곳도 없다.`;
  const rest = b.behind > 0 ? `, ${b.behind}곳은 여전히 ${josa(a.displaced!.name, '을/를')} 더 많이 언급했다` : '이다';
  return `최근 4주 답변에서 ${to} 더 많이 언급한 AI는 ${n}곳 중 ${b.ahead}곳${b.behind > 0 ? '이고' : ''}${rest}.`;
}

const rankRules: Rule<RankAnomaly>[] = [
  {
    id: 'rank-leader',
    calc: (a) => [...(leaderHistory(a).calc ? ['연속 1위 기간'] : []), ...(a.backing ? [BACKING] : [])],
    when: (a) => a.sub === 'leader' && a.displaced !== null,
    make: (a, cat) => {
      const from = a.displaced!.name;
      const to = a.entity.name;
      const lead = [`${josa(to, '이/가')} ${josa(from, '을/를')} 제치고 1위에 올랐다.`, leaderHistory(a).text].filter(Boolean).join(' ');
      const names = `${from}에서 ${josa(to, '으로/로')}`;
      return {
        title: names.length <= TITLE_NAMES_MAX ? `${cat} 1위, ${names}` : `${cat} 1위 교체`,
        body: [lead, backingLine(a)].filter(Boolean).join(' '),
        summary: lead,
      };
    },
  },
  {
    id: 'rank-leader-only',
    calc: [],
    when: (a) => a.sub === 'leader',
    make: (a, cat) => ({
      title: `${cat} 1위에 오른 ${a.entity.name}`,
      body: `${josa(a.entity.name, '이/가')} 지난주 ${a.previousRank}위에서 이번 주 1위가 되었다.`,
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
    calc: [],
    when: () => true,
    make: (a, cat) => ({
      title: `${cat} ${a.entity.name}, ${a.high.name} ${formatPct(a.high.rate ?? 0, 0)} 대 ${a.low.name} ${formatPct(a.low.rate ?? 0, 0)}`,
      body:
        `${josa(a.high.name, '은/는')} 최근 4주 답변 ${a.high.trials}건 중 ${a.high.mentions}건에서 ${josa(a.entity.name, '을/를')} 언급했다. ` +
        (a.low.mentions === 0 ? `${josa(a.low.name, '은/는')} ${a.low.trials}건 가운데 한 번도 언급하지 않았다.` : `${josa(a.low.name, '은/는')} ${a.low.trials}건 중 ${a.low.mentions}건에 그쳤다.`),
    }),
  },
];

const regionalRules: Rule<RegionalAnomaly>[] = [
  {
    id: 'regional-unranked',
    calc: [SUM, NAME_MATCH],
    when: (a) => a.sub === 'national' && a.nationalMatch === null,
    make: (a, cat) => ({
      title: `${a.region.name} ${cat}, 전국 순위 밖 ${josa(a.top.name, '이/가')} 최다 언급`,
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
      title: `${a.region.name} ${cat}, 전국 ${a.nationalMatch!.rank}위 ${josa(a.top.name, '이/가')} 최다 언급`,
      body:
        `AI에 ${a.region.name} ${cat} 추천을 물으면 ${josa(a.top.name, '이/가')} 가장 많이 나왔다(최근 4주 ${formatInt(a.top.mentions)}회). ` +
        `전국 순위에서는 ${a.nationalMatch!.rank}위다(이름 대조에 따른 추정)` +
        (a.nationalLeader ? `. 전국 1위는 ${josa(a.nationalLeader.name, '이다/다')}.` : '.'),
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
            ? ` 가장 많이 인용된 사이트도 ${a.topDomain.prev.domain}에서 ${josa(a.topDomain.now.domain, '으로/로')} 바뀌었다.`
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
        d ? `${d.domain}(답변 ${formatInt(d.responses)}건)` : '';
      return {
        title: `${cat} 답변의 최다 인용 사이트, ${josa(a.topDomain?.now.domain ?? '', '으로/로')} 교체`,
        body: `AI가 ${cat} 답변의 근거로 가장 많이 인용한 사이트가 ${part(a.topDomain?.prev)}에서 ${josa(part(a.topDomain?.now), '으로/로')} 바뀌었다.`,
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
