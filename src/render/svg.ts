// 빌드 때 그리는 SVG 그래프. 차트 라이브러리 없이 좌표를 직접 계산한다.
// 색은 CSS 변수로 받으므로 테마마다 같은 SVG가 다르게 칠해진다.

import type { BarsSpec, RankLineSpec } from '../cards/build.ts';
import { segmentStarts } from '../detect/methodology.ts';
import { esc } from '../util/html.ts';
import { formatInt, formatPct } from '../util/korean.ts';
import { formatWeekShort } from '../util/week.ts';

// compact: 카드 목록의 작은 그림, narrow: 휴대폰 폭에서 보는 상세 그림
// size: 놓일 자리의 폭과 높이. 그림을 늘리거나 줄이지 않아야 글자가 12px 안팎으로 보인다.
type Opts = { compact: boolean; narrow?: boolean; size?: { w: number; h: number }; continuity: number[][]; id: string };

const r1 = (n: number) => Math.round(n * 10) / 10;

// 카드 목록의 작은 그림은 최근 12주와 강조한 선만 남기고 세로축을 그 범위에 맞춘다.
export function compactRankSpec(spec: RankLineSpec): RankLineSpec {
  const keep = 12;
  const from = Math.max(0, spec.weeks.length - keep);
  const lead = spec.series.filter((s) => s.role !== 'muted');
  const series = (lead.length ? lead : spec.series.slice(0, 3)).map((s) => ({ ...s, ranks: s.ranks.slice(from) }));
  const seen = series.flatMap((s) => s.ranks.filter((r): r is number => r !== null));
  return {
    ...spec,
    weeks: spec.weeks.slice(from),
    versions: spec.versions.slice(from),
    series,
    maxRank: Math.min(spec.maxRank, Math.max(5, ...seen)),
  };
}

export function rankLineSvg(full: RankLineSpec, o: Opts): string {
  const spec = o.compact ? compactRankSpec(full) : full;
  const W = o.size?.w ?? (o.compact ? 320 : o.narrow ? 320 : 680);
  const H = o.size?.h ?? (o.compact ? 128 : o.narrow ? 240 : 300);
  const m = o.compact ? { l: 30, r: 0, t: 10, b: 20 } : o.narrow ? { l: 34, r: 0, t: 26, b: 30 } : { l: 40, r: 0, t: 26, b: 34 };
  // 오른쪽 끝 이름표: 이름을 폭 안으로 줄인 뒤 가장 긴 이름표에 맞춰 오른쪽 여백을 잡는다.
  // 그래프는 viewBox 단위로 늘고 줄므로 이 폭 안에 들면 휴대폰 폭에서도 잘리지 않는다.
  const labelMax = o.compact ? LABEL_MAX.compact : o.narrow ? LABEL_MAX.narrow : LABEL_MAX.wide;
  const endLabels = new Map(spec.series.map((s) => [s, endLabel(s, labelMax)]));
  const widest = Math.max(0, ...[...endLabels.values()].map((l) => (l ? l.width : 0)));
  m.r = LABEL_GAP + Math.ceil(widest) + LABEL_PAD;
  // 왼쪽 세로축 눈금(예: "149위")도 글자 폭만큼 여백을 넓혀 왼쪽 끝이 잘리지 않게 한다.
  m.l = Math.max(m.l, Math.ceil(approxWidth(`${spec.maxRank}위`)) + 8);
  const n = spec.weeks.length;
  const x = (i: number) => m.l + (n <= 1 ? 0 : (i / (n - 1)) * (W - m.l - m.r));
  const y = (rank: number) => m.t + ((rank - 1) / Math.max(1, spec.maxRank - 1)) * (H - m.t - m.b);
  const parts: string[] = [];

  const ticks = [...new Set([1, 5, 10, spec.maxRank])].filter((t) => t <= spec.maxRank && (!o.compact || t !== 10 || spec.maxRank === 10));
  for (const t of ticks) {
    parts.push(`<line class="grid" x1="${m.l}" x2="${W - m.r}" y1="${r1(y(t))}" y2="${r1(y(t))}"/>`);
    parts.push(`<text class="ax" x="${m.l - 6}" y="${r1(y(t)) + 4}" text-anchor="end">${t}위</text>`);
  }

  const starts = segmentStarts(spec.versions, o.continuity);
  for (const s of starts.slice(1)) {
    const bx = r1((x(s - 1) + x(s)) / 2);
    parts.push(`<line class="brk" x1="${bx}" x2="${bx}" y1="${m.t - 6}" y2="${H - m.b}"/>`);
    // 오른쪽 끝 가까이에서 바뀌면 글자를 선 왼쪽에 붙여 그래프 밖으로 나가지 않게 한다.
    const tail = bx + 4 + approxWidth('방법론 변경') > W;
    if (!o.compact) parts.push(`<text class="ax" x="${tail ? bx - 4 : bx + 4}" y="${m.t - 10}"${tail ? ' text-anchor="end"' : ''}>방법론 변경</text>`);
  }
  const segOf = (i: number) => starts.filter((s) => s <= i).length;

  const order = { muted: 0, second: 1, focus: 2 };
  const series = [...spec.series].sort((a, b) => order[a.role] - order[b.role]);
  const labels: { y: number; text: string; full: string; role: string }[] = [];
  for (const s of series) {
    let d = '';
    let pen = false;
    s.ranks.forEach((r, i) => {
      const cont = pen && i > 0 && s.ranks[i - 1] !== null && segOf(i) === segOf(i - 1);
      if (r === null) {
        pen = false;
        return;
      }
      d += `${cont ? 'L' : 'M'}${r1(x(i))} ${r1(y(r))}`;
      pen = true;
    });
    if (d) parts.push(`<path class="ln ln-${s.role}" d="${d}"/>`);
    const lastIdx = s.ranks.length - 1;
    const last = s.ranks[lastIdx];
    if (last !== null) {
      parts.push(`<circle class="pt pt-${s.role}" cx="${r1(x(lastIdx))}" cy="${r1(y(last))}" r="${s.role === 'muted' ? 2.5 : 3.5}"/>`);
      const l = endLabels.get(s)!;
      labels.push({ y: y(last), text: l.text, full: `${s.name} ${last}위`, role: s.role });
    }
  }
  // 끝 이름표가 겹치지 않도록 간격을 벌리고, 그래프 위아래 밖으로 나가지 않게 한다.
  const placed = spreadLabels(
    labels.map((l) => l.y),
    LABEL_STEP,
    8,
    H - 6,
  );
  labels.forEach((l, i) => {
    // 줄인 이름표는 전체 이름을 말풍선(title)으로 남긴다.
    const tip = l.text === l.full ? '' : `<title>${esc(l.full)}</title>`;
    parts.push(`<text class="lab lab-${l.role}" x="${W - m.r + LABEL_GAP}" y="${r1(placed[i]) + 4}">${tip}${esc(l.text)}</text>`);
  });

  const xt = o.compact ? [0, n - 1] : [0, Math.floor((n - 1) / 2), n - 1];
  for (const i of [...new Set(xt)]) {
    const anchor = i === 0 ? 'start' : i === n - 1 ? 'end' : 'middle';
    parts.push(`<text class="ax" x="${r1(x(i))}" y="${H - m.b + 16}" text-anchor="${anchor}">${formatWeekShort(spec.weeks[i])}</text>`);
  }

  const focus = spec.series.find((s) => s.role === 'focus');
  const summary = focus
    ? `${spec.title}. ${focus.name}의 이번 주 순위 ${focus.ranks[n - 1] ?? '없음'}, 지난주 순위 ${focus.ranks[n - 2] ?? '없음'}.`
    : spec.title;
  return wrap(W, H, o.id, summary, parts.join(''));
}

export function barsSvg(spec: BarsSpec, opts: Opts): string {
  // 휴대폰 폭 상세 그림은 작은 그림 배치를 쓰되 폭과 줄 간격만 넓힌다.
  const o = opts.narrow ? { ...opts, compact: true } : opts;
  const W = opts.size?.w ?? (opts.narrow || o.compact ? 320 : 680);
  const labelW = o.compact ? 108 : 160;
  const hasPrev = spec.rows.some((r) => r.prev !== null);
  // 넓은 그림의 오른쪽에는 값(지난주 값 포함)과 표본 수가 나란히 들어가므로 두 글의 폭을 함께 비워 둔다.
  const valueW = o.compact ? 48 : hasPrev ? 210 : 120;
  const rowH = opts.narrow ? (hasPrev ? 28 : 24) : o.compact ? (hasPrev ? 22 : 18) : hasPrev ? 34 : 28;
  const top = spec.legend ? (o.compact ? 20 : 26) : 4;
  const H = top + spec.rows.length * rowH + 6;
  // 신뢰구간은 상세 그림에만 그린다. 작은 그림은 막대만 남긴다.
  const showCi = !opts.compact;
  const top3 = (r: BarsSpec['rows'][number]) => Math.max(r.value, r.prev ?? 0, showCi && r.ci ? r.ci[1] : 0);
  const maxVal = Math.max(...spec.rows.map(top3), spec.unit === 'pct' ? 0.1 : 1);
  const scaleMax = spec.unit === 'pct' ? Math.min(1, Math.ceil(maxVal * 10) / 10) : maxVal;
  const barW = (v: number) => Math.max(0, (v / scaleMax) * (W - labelW - valueW - 8));
  const fmt = (v: number) => (spec.unit === 'pct' ? formatPct(v) : `${formatInt(v)}회`);
  const parts: string[] = [];

  if (o.compact && spec.legend) {
    parts.push(`<rect class="bar-now" x="0" y="4" width="9" height="9"/><text class="ax" x="13" y="12">이번 주</text>`);
    parts.push(`<rect class="bar-prev" x="64" y="4" width="9" height="9"/><text class="ax" x="77" y="12">지난주</text>`);
  }
  if (!o.compact && spec.legend) {
    parts.push(`<rect class="bar-now" x="${labelW}" y="6" width="10" height="10"/>`);
    parts.push(`<text class="ax" x="${labelW + 14}" y="15">${esc(spec.legend.now)}</text>`);
    parts.push(`<rect class="bar-prev" x="${labelW + 170}" y="6" width="10" height="10"/>`);
    parts.push(`<text class="ax" x="${labelW + 184}" y="15">${esc(spec.legend.prev)}</text>`);
  }
  parts.push(`<line class="grid" x1="${labelW}" x2="${labelW}" y1="${top}" y2="${H - 4}"/>`);

  spec.rows.forEach((r, i) => {
    const y0 = top + i * rowH;
    const mainH = hasPrev ? (o.compact ? 9 : 13) : o.compact ? 11 : 16;
    const mid = y0 + rowH / 2;
    parts.push(`<text class="ax lab-row${r.role === 'muted' ? '' : ` lab-${r.role}`}" x="${labelW - 8}" y="${r1(mid) + 4}" text-anchor="end">${esc(fitWidth(r.label, labelW - 12))}</text>`);
    if (hasPrev) {
      parts.push(`<rect class="bar-${r.role}" x="${labelW}" y="${r1(mid - mainH)}" width="${r1(barW(r.value))}" height="${mainH}"/>`);
      parts.push(`<rect class="bar-prev" x="${labelW}" y="${r1(mid + 1)}" width="${r1(barW(r.prev ?? 0))}" height="${mainH - 3}"/>`);
    } else {
      parts.push(`<rect class="bar-${r.role}" x="${labelW}" y="${r1(mid - mainH / 2)}" width="${r1(barW(r.value))}" height="${mainH}"/>`);
    }
    if (showCi && r.ci) {
      const cy = r1(hasPrev ? mid - mainH / 2 : mid);
      const x1 = r1(labelW + barW(r.ci[0]));
      const x2 = r1(labelW + barW(r.ci[1]));
      parts.push(`<path class="ci" d="M${x1} ${cy}H${x2}M${x1} ${cy - 4}V${cy + 4}M${x2} ${cy - 4}V${cy + 4}"/>`);
    }
    const valueText = hasPrev && !o.compact && r.prev !== null ? `${fmt(r.value)} (지난주 ${fmt(r.prev)})` : fmt(r.value);
    parts.push(`<text class="val" x="${r1(labelW + barW(top3(r)) + 6)}" y="${r1(mid) + 4}">${esc(valueText)}</text>`);
    if (!o.compact && r.note) {
      parts.push(`<text class="ax" x="${W - 4}" y="${r1(mid) + 4}" text-anchor="end">${esc(r.note)}</text>`);
    }
  });

  const focus = spec.rows.filter((r) => r.role === 'focus').map((r) => `${r.label} ${fmt(r.value)}`);
  return wrap(W, H, o.id, `${spec.title}. ${focus.join(', ')}`.trim(), parts.join(''));
}

// 순위선 끝 이름표의 최대 폭(viewBox 단위, 12px 글자 기준). 한글 여섯 자 이름과 순위가 들어가고 그래프 폭의 3분의 1 남짓을 넘지 않게 잡는다.
export const LABEL_MAX = { compact: 116, narrow: 124, wide: 190 };
const LABEL_GAP = 8;
const LABEL_PAD = 4;
// 이름표 줄 간격. 12px 글자의 글자 상자 높이(약 16px)가 휴대폰 폭에서 조금 줄어 그려져도 서로 닿지 않게 잡는다.
const LABEL_STEP = 17;
// 굵게 쓰는 강조 이름표는 글자가 넓어지므로 폭을 넉넉히 본다.
const BOLD = 1.1;

// 12px 글자의 대략 폭. 한글은 12, 그 밖은 7로 넉넉하게 본다.
export function approxWidth(s: string): number {
  let w = 0;
  for (const ch of s) w += /[\u3131-\ud7a3\u4e00-\u9fff]/.test(ch) ? 12 : 7;
  return w;
}

function fitWidth(s: string, px: number): string {
  if (approxWidth(s) <= px) return s;
  let out = '';
  for (const ch of s) {
    if (approxWidth(out + ch + '…') > px) break;
    out += ch;
  }
  return out.trimEnd() + '…';
}

// 끝 이름표 글자와 폭. 순위(" 3위")는 남기고 이름만 줄인다.
export function endLabel(s: RankLineSpec['series'][number], maxPx: number): { text: string; width: number } | null {
  const last = s.ranks[s.ranks.length - 1];
  if (last === null || last === undefined) return null;
  const k = s.role === 'focus' ? BOLD : 1;
  const suffix = ` ${last}위`;
  const name = fitWidth(s.name, maxPx / k - approxWidth(suffix));
  const text = `${name}${suffix}`;
  return { text, width: approxWidth(text) * k };
}

// 이름표 세로 위치: 원래 순서를 지키며 서로 step 이상 떨어지게 하고, top과 bottom 사이에 둔다.
// 위에서부터 밀어 내린 뒤 아래 끝을 넘으면 아래에서부터 밀어 올린다.
export function spreadLabels(ys: number[], step: number, top: number, bottom: number): number[] {
  const order = ys.map((y, i) => ({ y, i })).sort((a, b) => a.y - b.y || a.i - b.i);
  const pos = order.map((o) => o.y);
  for (let k = 0; k < pos.length; k++) pos[k] = Math.max(pos[k], top, k > 0 ? pos[k - 1] + step : -Infinity);
  for (let k = pos.length - 1; k >= 0; k--) pos[k] = Math.min(pos[k], bottom, k < pos.length - 1 ? pos[k + 1] - step : Infinity);
  const out = new Array<number>(ys.length);
  order.forEach((o, k) => (out[o.i] = pos[k]));
  return out;
}

function wrap(W: number, H: number, id: string, summary: string, inner: string): string {
  return (
    `<svg class="chart" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-labelledby="${id}-t" preserveAspectRatio="xMinYMin meet">` +
    `<title id="${id}-t">${esc(summary)}</title>${inner}</svg>`
  );
}
