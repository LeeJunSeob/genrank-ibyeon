import type {
  CategoryCitationsResponse,
  CategoryHistoryResponse,
  CategoryMatrixResponse,
  CategoryRankingsResponse,
  QuestionResultsResponse,
} from '../api/types.ts';
import type { Config } from '../config.ts';
import { cardQuestionSlug } from '../data/answers.ts';
import type { WeekData } from '../data/load.ts';
import { typeCounts, typeShares, SOURCE_TYPES } from '../detect/citationShift.ts';
import { wilson } from '../detect/stats.ts';
import { regionalPairsByLeaf } from '../detect/index.ts';
import { comparable } from '../detect/methodology.ts';
import { normalizeName, stripRegionPrefix } from '../detect/regional.ts';
import { anomalyId } from '../detect/score.ts';
import { surfaceRates } from '../detect/serviceSplit.ts';
import { KIND_LABEL, type Anomaly, type AnomalyKind, type Scored } from '../detect/types.ts';
import { fillTemplate } from '../util/html.ts';
import { formatInt, formatPct, formatPctRange, formatPt } from '../util/korean.ts';
import { excerptAround } from './excerpt.ts';
import { surfaceLabel, withModel } from '../util/surface.ts';
import { calcSubject, citationText, rankText, regionalText, splitText, TYPE_LABEL, type Text } from './templates.ts';

export type Origin = 'genrank' | 'calc' | 'estimate';
export type Fact = { label: string; value: string; origin: Origin };

export type RankLineSpec = {
  type: 'rankLine';
  title: string;
  caption: string;
  weeks: string[];
  versions: string[];
  series: { name: string; ranks: (number | null)[]; role: 'focus' | 'second' | 'muted' }[];
  maxRank: number;
};

export type BarsSpec = {
  type: 'bars';
  title: string;
  caption: string;
  unit: 'pct' | 'count';
  // 수치 표 머리글에 쓰는 값 이름(비율, 비중, 합계). 없으면 단위로 정한다.
  valueName?: string;
  // ci: 이번 주 값의 95% 신뢰구간(Wilson). 막대 위에 얇은 선으로 그린다.
  rows: { label: string; value: number; prev: number | null; ci: [number, number] | null; note: string; role: 'focus' | 'low' | 'muted' }[];
  legend: { now: string; prev: string } | null;
};

export type ChartSpec = RankLineSpec | BarsSpec;

// 카드의 핵심 대비. up은 오르거나 많은 쪽, down은 내리거나 적은 쪽이며 화면에서 같은 색을 쓴다.
export type VersusSide = { tone: 'up' | 'down'; name: string; now: string; before: string };

export type AnswerQuote = {
  // 서비스 이름(표기표)과 API가 준 모델 이름
  model: string;
  modelName: string;
  status: string;
  text: string;
  found: boolean;
  citations: string[];
  // 카드 브랜드가 이 답변에서 몇 번째로 나왔는지(GenRank 원값 entities[].rank), 없으면 null
  focusRank: number | null;
  entityCount: number;
};

export type Card = {
  id: string;
  kind: AnomalyKind;
  kindLabel: string;
  categoryKey: string;
  categoryName: string;
  week: string;
  title: string;
  body: string;
  template: string;
  quote: string;
  importance: number;
  magnitude: number;
  interest: number;
  rankHeight: number;
  facts: Fact[];
  versus: VersusSide[];
  primary: ChartSpec | null;
  related: ChartSpec[];
  question: { slug: string; text: string; regional: boolean } | null;
  answers: AnswerQuote[];
  // 답변 발췌에서 찾는 브랜드 이름
  focus: string | null;
  categoryUrl: string;
};

const ref = (h: CategoryHistoryResponse, id: string) => h.entities.find((e) => e.id === id);

export function rankLineSpec(
  history: CategoryHistoryResponse | null,
  focusIds: string[],
  catName: string,
  continuity: number[][],
  top: number,
): RankLineSpec | null {
  if (!history || history.weeks.length < 2) return null;
  const weeks = history.weeks.map((w) => w.week_start);
  const last = weeks[weeks.length - 1];
  const current = history.points
    .filter((p) => p.week_start === last)
    .sort((a, b) => a.rank - b.rank)
    .slice(0, 5)
    .map((p) => p.entity_id);
  const ids = [...new Set([...focusIds.filter((id) => ref(history, id)), ...current])].slice(0, 6);
  const series = ids.map((id) => {
    const rankAt = new Map(history.points.filter((p) => p.entity_id === id).map((p) => [p.week_start, p.rank]));
    const role: RankLineSpec['series'][number]['role'] = id === focusIds[0] ? 'focus' : id === focusIds[1] ? 'second' : 'muted';
    return { name: ref(history, id)?.name ?? id, ranks: weeks.map((w) => rankAt.get(w) ?? null), role };
  });
  const versions = history.weeks.map((w) => w.methodology_version);
  const broken = versions.some((v, i) => i > 0 && !comparable(versions[i - 1], v, continuity));
  const maxSeen = Math.max(...series.flatMap((s) => s.ranks.filter((r): r is number => r !== null)), 5);
  return {
    type: 'rankLine',
    title: `${catName} 순위 ${weeks.length}주 추이`,
    caption:
      `전국 순위(GenRank 원값)입니다. 이 기간에 한 번이라도 상위 ${top}위에 든 브랜드만 그리며, 그 브랜드가 ${top}위 밖으로 내려간 주의 순위도 API가 함께 주므로 그대로 그렸습니다. 순위 기록이 없는 주는 선을 비웠습니다.` +
      (broken ? ' 세로 점선은 방법론 메이저 버전이 바뀐 곳으로, 그 앞뒤는 비교하지 않습니다.' : ''),
    weeks,
    versions,
    series,
    maxRank: Math.max(10, maxSeen),
  };
}

export function serviceBarsSpec(
  matrix: CategoryMatrixResponse | null,
  entityId: string | null,
  minTrials: number,
  labels: Record<string, string>,
  z: number,
  focusModels: string[] = [],
  lowModel = '',
): BarsSpec | null {
  if (!matrix) return null;
  const i = entityId ? matrix.rows.findIndex((r) => r.id === entityId) : 0;
  if (i < 0 || !matrix.rows[i]) return null;
  const row = matrix.rows[i];
  const rates = surfaceRates(matrix, i, minTrials, labels, z);
  return {
    type: 'bars',
    title: `${row.name}의 AI 서비스별 언급 비율`,
    caption: `언급 수와 답변 수는 GenRank 원값(${matrix.window.from_week} 주부터 ${matrix.window.to_week} 주까지 4주)이고, 비율은 자체 계산값(언급 수 / 답변 수)입니다. 막대 위 가는 선은 비율의 95% 신뢰구간(Wilson)입니다.`,
    unit: 'pct',
    rows: rates.map((r) => ({
      label: r.name,
      value: r.rate ?? 0,
      prev: null,
      ci: r.ci,
      note: `${formatInt(r.trials)}회 중 ${formatInt(r.mentions)}회`,
      role: focusModels.includes(r.model_id) ? ('focus' as const) : r.model_id === lowModel ? ('low' as const) : ('muted' as const),
    })),
    legend: null,
  };
}

export function citationBarsSpec(
  now: CategoryCitationsResponse | null,
  prev: CategoryCitationsResponse | null,
  z: number,
  focusTypes: string[] = [],
  lowType = '',
): BarsSpec | null {
  if (!now || now.answers.length === 0) return null;
  const sNow = typeShares(now);
  const counts = typeCounts(now);
  const sPrev = prev && prev.answers.length > 0 ? typeShares(prev) : null;
  const rows = SOURCE_TYPES.map((t) => ({ t, n: sNow.get(t) ?? 0, p: sPrev?.get(t) ?? null }))
    .filter((r) => r.n > 0 || (r.p ?? 0) > 0)
    .sort((a, b) => b.n - a.n)
    .slice(0, 6);
  return {
    type: 'bars',
    title: '인용 출처 유형별 비중',
    caption:
      '유형별 비중은 그 유형 출처를 하나 이상 인용한 답변 수를 답변 수로 나눈 값입니다. 답변 수는 GenRank 원값이고, 비중은 자체 계산값입니다. 이번 주 막대 위 가는 선은 95% 신뢰구간(Wilson)입니다.',
    unit: 'pct',
    valueName: '비중',
    rows: rows.map((r) => ({
      label: TYPE_LABEL[r.t] ?? r.t,
      value: r.n,
      prev: r.p,
      ci: counts.get(r.t) ? wilson(counts.get(r.t)!.k, counts.get(r.t)!.n, z) : null,
      note: counts.get(r.t) ? `${formatInt(counts.get(r.t)!.n)}건 중 ${formatInt(counts.get(r.t)!.k)}건` : '',
      role: focusTypes.includes(r.t) ? ('focus' as const) : r.t === lowType ? ('low' as const) : ('muted' as const),
    })),
    legend: sPrev ? { now: `이번 주(${now.week_start})`, prev: `지난주(${prev?.week_start})` } : null,
  };
}

export function regionalBarsSpec(
  result: QuestionResultsResponse,
  regionName: string,
  aliases: string[],
  national: CategoryRankingsResponse | null,
  focusId: string,
): BarsSpec {
  const totals = new Map<string, number>();
  for (const c of result.cells_4w.cells) totals.set(c.entity_id, (totals.get(c.entity_id) ?? 0) + c.mentions);
  const byName = new Map((national?.rankings ?? []).map((r) => [normalizeName(r.name), r.rank]));
  const rows = [...totals.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6)
    .map(([id, n]) => {
      const name = result.entities.find((e) => e.id === id)?.name ?? id;
      const natRank = byName.get(stripRegionPrefix(name, { name_ko: regionName, aliases }));
      return {
        label: name,
        value: n,
        prev: null,
        ci: null,
        note: natRank ? `전국 ${natRank}위(추정)` : '전국 순위 밖',
        role: id === focusId ? ('focus' as const) : ('muted' as const),
      };
    });
  return {
    type: 'bars',
    title: `${regionName} 질문의 브랜드별 4주 언급 수`,
    caption:
      '서비스별 언급 수(GenRank 원값, 최근 4주)를 브랜드마다 더한 값이며, 합계는 자체 계산값입니다. ' +
      '전국 순위는 지역 브랜드 이름에서 지역명을 뗀 뒤 전국 순위표 이름과 대조한 추정입니다.',
    unit: 'count',
    rows,
    legend: null,
  };
}

function textFor(a: Anomaly, cat: string): Text {
  switch (a.kind) {
    case 'rank':
      return rankText(a, cat);
    case 'split':
      return splitText(a, cat);
    case 'regional':
      return regionalText(a, cat);
    case 'citation':
      return citationText(a, cat);
  }
}

const ciText = (ci: [number, number] | null) => (ci ? formatPctRange(ci[0], ci[1]) : '계산 안 함');

function factsFor(a: Anomaly, data: WeekData): Fact[] {
  switch (a.kind) {
    case 'rank': {
      const row = data.category(a.categoryKey).rankings?.rankings.find((r) => r.id === a.entity.id);
      const f: Fact[] = [
        { label: `${a.entity.name} 이번 주 순위`, value: `${a.rank}위`, origin: 'genrank' },
        { label: `${a.entity.name} 지난주 순위`, value: a.previousRank === null ? '없음(새로 들어왔거나 비교 불가)' : `${a.previousRank}위`, origin: 'genrank' },
      ];
      if (row) f.push({ label: `${a.entity.name} GenRank 점수`, value: String(row.score), origin: 'genrank' });
      if (a.displaced) {
        f.push({ label: `지난주 1위 ${a.displaced.name}의 이번 주 순위`, value: a.displaced.rank === null ? '순위표 밖' : `${a.displaced.rank}위`, origin: 'genrank' });
      }
      if (a.tenureWeeks !== null) f.push({ label: '지난주 1위의 연속 1위 기간(주별 순위 기록으로 계산)', value: `${a.tenureWeeks}주`, origin: 'calc' });
      return f;
    }
    case 'split':
      return [
        { label: `${withModel(a.high.name, a.high.model)} 언급 수`, value: `${formatInt(a.high.trials)}회 중 ${formatInt(a.high.mentions)}회`, origin: 'genrank' },
        { label: `${withModel(a.low.name, a.low.model)} 언급 수`, value: `${formatInt(a.low.trials)}회 중 ${formatInt(a.low.mentions)}회`, origin: 'genrank' },
        { label: `${a.high.name} 언급 비율(95% 신뢰구간)`, value: `${formatPct(a.high.rate ?? 0)}(${ciText(a.high.ci)})`, origin: 'calc' },
        { label: `${a.low.name} 언급 비율(95% 신뢰구간)`, value: `${formatPct(a.low.rate ?? 0)}(${ciText(a.low.ci)})`, origin: 'calc' },
        { label: '두 서비스의 차이', value: formatPt(a.gap), origin: 'calc' },
        { label: `${a.entity.name} 전국 순위`, value: `${a.rank}위`, origin: 'genrank' },
      ];
    case 'regional':
      return [
        { label: `${a.region.name} 질문 최다 언급 브랜드`, value: a.top.name, origin: 'calc' },
        { label: '그 브랜드의 4주 언급 수 합계', value: `${formatInt(a.top.mentions)}회`, origin: 'calc' },
        {
          label: '이름이 같은 전국 브랜드의 순위',
          value: a.nationalMatch ? `${a.nationalMatch.name} ${a.nationalMatch.rank}위` : '전국 순위표에 없음',
          origin: 'estimate',
        },
        { label: '전국 1위', value: a.nationalLeader?.name ?? '없음', origin: 'genrank' },
      ];
    case 'citation': {
      const f: Fact[] = [
        { label: '답변 수(서비스 합계)', value: `지난주 ${formatInt(a.answersPrev)}건, 이번 주 ${formatInt(a.answersNow)}건`, origin: 'genrank' },
        { label: `${TYPE_LABEL[a.gain.type]} 인용 비중`, value: `지난주 ${formatPct(a.gain.prev)}, 이번 주 ${formatPct(a.gain.now)}`, origin: 'calc' },
        { label: `${TYPE_LABEL[a.loss.type]} 인용 비중`, value: `지난주 ${formatPct(a.loss.prev)}, 이번 주 ${formatPct(a.loss.now)}`, origin: 'calc' },
      ];
      if (a.topDomain) {
        f.push({ label: '지난주 최다 인용 도메인', value: `${a.topDomain.prev.domain}, 답변 ${formatInt(a.topDomain.prev.responses)}건`, origin: 'genrank' });
        f.push({ label: '이번 주 최다 인용 도메인', value: `${a.topDomain.now.domain}, 답변 ${formatInt(a.topDomain.now.responses)}건`, origin: 'genrank' });
      }
      return f;
    }
  }
}

function versusFor(a: Anomaly): VersusSide[] {
  switch (a.kind) {
    case 'rank': {
      const out: VersusSide[] = [
        {
          tone: a.sub === 'down' ? 'down' : 'up',
          name: a.entity.name,
          now: `${a.rank}위`,
          before: a.previousRank === null ? '지난주 순위 없음' : `지난주 ${a.previousRank}위`,
        },
      ];
      if (a.displaced) out.push({ tone: 'down', name: a.displaced.name, now: a.displaced.rank === null ? '순위 밖' : `${a.displaced.rank}위`, before: '지난주 1위' });
      return out;
    }
    case 'split':
      return [
        { tone: 'up', name: a.high.name, now: formatPct(a.high.rate ?? 0), before: `${formatInt(a.high.trials)}회 중 ${formatInt(a.high.mentions)}회 언급` },
        { tone: 'down', name: a.low.name, now: formatPct(a.low.rate ?? 0), before: `${formatInt(a.low.trials)}회 중 ${formatInt(a.low.mentions)}회 언급` },
      ];
    case 'regional':
      return [
        {
          tone: 'up',
          name: a.top.name,
          now: `${formatInt(a.top.mentions)}회`,
          before: `${a.region.name} 4주 언급 수, ${a.nationalMatch ? `전국 ${a.nationalMatch.rank}위(추정)` : '전국 순위 밖'}`,
        },
      ];
    case 'citation':
      return [
        { tone: 'up', name: TYPE_LABEL[a.gain.type] ?? a.gain.type, now: formatPct(a.gain.now), before: `지난주 ${formatPct(a.gain.prev)}` },
        { tone: 'down', name: TYPE_LABEL[a.loss.type] ?? a.loss.type, now: formatPct(a.loss.now), before: `지난주 ${formatPct(a.loss.prev)}` },
      ];
  }
}

function focusName(a: Anomaly): string | null {
  if (a.kind === 'regional') return a.top.name;
  if (a.kind === 'citation') return null;
  return a.entity.name;
}

function answersFor(result: QuestionResultsResponse, data: WeekData, name: string | null, maxChars: number, labels: Record<string, string>): AnswerQuote[] {
  const weight = new Map((data.models?.models ?? result.models).map((m) => [m.model_id, m.weight]));
  const label = new Map([...(data.models?.models ?? []), ...result.models].map((m) => [m.model_id, m.name]));
  return [...result.responses]
    .sort((a, b) => (weight.get(b.model_id) ?? 0) - (weight.get(a.model_id) ?? 0))
    .map((r) => {
      const ex = r.status === 'ok' ? excerptAround(r.response_text, name, maxChars) : { text: '', found: false };
      return {
        model: surfaceLabel(r.model_id, label.get(r.model_id), labels),
        modelName: label.get(r.model_id) ?? r.model_id,
        status: r.status,
        text: ex.text,
        found: ex.found,
        citations: [...new Set(r.citations.map((c) => c.domain))].slice(0, 3),
        focusRank: name ? (r.entities.find((e) => normalizeName(e.name) === normalizeName(name))?.rank ?? null) : null,
        entityCount: r.entities.length,
      };
    });
}

export function buildCard(s: Scored, data: WeekData, cfg: Config): Card {
  const a = s.anomaly;
  const d = data.category(a.categoryKey);
  const catName = data.byKey.get(a.categoryKey)?.name_ko ?? d.rankings?.category.name_ko ?? a.categoryKey;
  const text = textFor(a, catName);
  const facts = factsFor(a, data);
  facts.push({ label: '중요도(변동 크기 x 관심도 x 순위 높이)', value: s.importance.toFixed(3), origin: 'calc' });
  const continuity = cfg.detect.methodologyContinuity;
  const minTrials = cfg.detect.split.minTrials;
  const labels = cfg.site.surfaceLabels;
  const z = cfg.detect.ciZ;

  let primary: ChartSpec | null = null;
  const related: ChartSpec[] = [];
  const leaderId = d.rankings?.rankings.find((r) => r.rank === 1)?.id ?? null;

  if (a.kind === 'rank') {
    primary = rankLineSpec(d.history, [a.entity.id, a.displaced?.id ?? ''], catName, continuity, cfg.collect.historyTop);
    const bars = serviceBarsSpec(d.matrix, a.entity.id, minTrials, labels, z);
    if (bars) related.push(bars);
    const cit = citationBarsSpec(d.citations, d.citationsPrev, z);
    if (cit) related.push(cit);
  } else if (a.kind === 'split') {
    primary = serviceBarsSpec(d.matrix, a.entity.id, minTrials, labels, z, [a.high.model_id], a.low.model_id);
    const line = rankLineSpec(d.history, [a.entity.id], catName, continuity, cfg.collect.historyTop);
    if (line) related.push(line);
    const cit = citationBarsSpec(d.citations, d.citationsPrev, z);
    if (cit) related.push(cit);
  } else if (a.kind === 'regional') {
    const result = data.question(a.questionSlug);
    const region = data.regions?.regions.find((r) => r.id === a.region.id);
    if (result) primary = regionalBarsSpec(result, a.region.name, region?.aliases ?? [], d.rankings, a.top.id);
    const others = (regionalPairsByLeaf(data).get(a.categoryKey) ?? []).filter((p) => p.slug !== a.questionSlug);
    for (const p of others.slice(0, 2)) {
      const r = data.question(p.slug);
      if (r) related.push(regionalBarsSpec(r, p.region.name_ko, p.region.aliases, d.rankings, ''));
    }
    const line = rankLineSpec(d.history, a.nationalMatch ? [a.nationalMatch.id] : [], catName, continuity, cfg.collect.historyTop);
    if (line) related.push(line);
  } else {
    primary = citationBarsSpec(d.citations, d.citationsPrev, z, [a.gain.type], a.loss.type);
    const line = rankLineSpec(d.history, leaderId ? [leaderId] : [], catName, continuity, cfg.collect.historyTop);
    if (line) related.push(line);
  }

  const slug = cardQuestionSlug(a, data);
  const result = slug ? data.question(slug) : null;
  const week = a.week;
  return {
    id: anomalyId(a),
    kind: a.kind,
    kindLabel: KIND_LABEL[a.kind],
    categoryKey: a.categoryKey,
    categoryName: catName,
    week,
    title: text.title,
    body: text.body,
    template: text.template,
    quote: `${text.body} (출처: GenRank.com, 측정 주 ${week}${text.calc.length ? `. ${calcSubject(text.calc)} AI 추천 이변 노트의 자체 계산값` : ''})`,
    importance: s.importance,
    magnitude: s.magnitude,
    interest: s.interest,
    rankHeight: s.rankHeight,
    facts,
    versus: versusFor(a),
    primary,
    related,
    question: result
      ? {
          slug: result.question.slug,
          text: result.question.text,
          regional: result.question.region_id !== null,
        }
      : null,
    answers: result ? answersFor(result, data, focusName(a), cfg.cards.excerptChars, labels) : [],
    focus: focusName(a),
    categoryUrl: fillTemplate(cfg.site.categoryPageUrl, { key: a.categoryKey }),
  };
}
