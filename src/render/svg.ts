// 빌드 때 그리는 SVG 그래프. 차트 라이브러리 없이 좌표를 직접 계산한다.
// 색은 CSS 변수로 받으므로 테마마다 같은 SVG가 다르게 칠해진다.

import type { BarsSpec, RankLineSpec } from '../cards/build.ts';
import { segmentStarts } from '../detect/methodology.ts';
import { esc } from '../util/html.ts';
import { formatInt, formatPct } from '../util/korean.ts';
import { formatWeekShort } from '../util/week.ts';

// compact: 카드 목록의 작은 그림, narrow: 휴대폰 폭에서 보는 상세 그림
type Opts = { compact: boolean; narrow?: boolean; continuity: number[][]; id: string };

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
  const W = o.compact ? 320 : o.narrow ? 360 : 680;
  const H = o.compact ? 128 : o.narrow ? 240 : 300;
  const m = o.compact ? { l: 30, r: 96, t: 10, b: 20 } : o.narrow ? { l: 34, r: 100, t: 26, b: 30 } : { l: 40, r: 128, t: 26, b: 34 };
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
    if (!o.compact) parts.push(`<text class="ax" x="${bx + 4}" y="${m.t - 10}">방법론 변경</text>`);
  }
  const segOf = (i: number) => starts.filter((s) => s <= i).length;

  const order = { muted: 0, second: 1, focus: 2 };
  const series = [...spec.series].sort((a, b) => order[a.role] - order[b.role]);
  const labels: { y: number; text: string; role: string }[] = [];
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
      labels.push({ y: y(last), text: `${clip(s.name, o.compact || o.narrow ? 6 : 10)} ${last}위`, role: s.role });
    }
  }
  // 끝 이름표가 겹치지 않도록 위에서부터 간격을 벌린다.
  labels.sort((a, b) => a.y - b.y);
  let prevY = -Infinity;
  for (const l of labels) {
    const ly = Math.max(l.y, prevY + 14);
    prevY = ly;
    parts.push(`<text class="lab lab-${l.role}" x="${W - m.r + 8}" y="${r1(ly) + 4}">${esc(l.text)}</text>`);
  }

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
  const W = opts.narrow ? 360 : o.compact ? 320 : 680;
  const labelW = opts.narrow ? 118 : o.compact ? 108 : 160;
  const valueW = o.compact ? 48 : 120;
  const hasPrev = spec.rows.some((r) => r.prev !== null);
  const rowH = opts.narrow ? (hasPrev ? 28 : 24) : o.compact ? (hasPrev ? 22 : 18) : hasPrev ? 34 : 28;
  const top = spec.legend ? (o.compact ? 20 : 26) : 4;
  const H = top + spec.rows.length * rowH + 6;
  const maxVal = Math.max(...spec.rows.map((r) => Math.max(r.value, r.prev ?? 0)), spec.unit === 'pct' ? 0.1 : 1);
  const scaleMax = spec.unit === 'pct' ? Math.min(1, Math.ceil(maxVal * 10) / 10) : maxVal;
  const barW = (v: number) => Math.max(0, (v / scaleMax) * (W - labelW - valueW - 8));
  const fmt = (v: number) => (spec.unit === 'pct' ? formatPct(v) : `${formatInt(v)}회`);
  const parts: string[] = [];

  if (o.compact && spec.legend) {
    parts.push(`<rect class="bar-focus" x="0" y="4" width="9" height="9"/><text class="ax" x="13" y="12">이번 주</text>`);
    parts.push(`<rect class="bar-prev" x="64" y="4" width="9" height="9"/><text class="ax" x="77" y="12">지난주</text>`);
  }
  if (!o.compact && spec.legend) {
    parts.push(`<rect class="bar-focus" x="${labelW}" y="6" width="10" height="10"/>`);
    parts.push(`<text class="ax" x="${labelW + 14}" y="15">${esc(spec.legend.now)}</text>`);
    parts.push(`<rect class="bar-prev" x="${labelW + 170}" y="6" width="10" height="10"/>`);
    parts.push(`<text class="ax" x="${labelW + 184}" y="15">${esc(spec.legend.prev)}</text>`);
  }
  parts.push(`<line class="grid" x1="${labelW}" x2="${labelW}" y1="${top}" y2="${H - 4}"/>`);

  spec.rows.forEach((r, i) => {
    const y0 = top + i * rowH;
    const mainH = hasPrev ? (o.compact ? 9 : 13) : o.compact ? 11 : 16;
    const mid = y0 + rowH / 2;
    parts.push(`<text class="ax lab-row${r.role === 'focus' ? ' lab-focus' : ''}" x="${labelW - 8}" y="${r1(mid) + 4}" text-anchor="end">${esc(fitWidth(r.label, labelW - 12))}</text>`);
    if (hasPrev) {
      parts.push(`<rect class="bar-${r.role}" x="${labelW}" y="${r1(mid - mainH)}" width="${r1(barW(r.value))}" height="${mainH}"/>`);
      parts.push(`<rect class="bar-prev" x="${labelW}" y="${r1(mid + 1)}" width="${r1(barW(r.prev ?? 0))}" height="${mainH - 3}"/>`);
    } else {
      parts.push(`<rect class="bar-${r.role}" x="${labelW}" y="${r1(mid - mainH / 2)}" width="${r1(barW(r.value))}" height="${mainH}"/>`);
    }
    const valueText = hasPrev && !o.compact && r.prev !== null ? `${fmt(r.value)} (지난주 ${fmt(r.prev)})` : fmt(r.value);
    parts.push(`<text class="val" x="${r1(labelW + barW(Math.max(r.value, r.prev ?? 0)) + 6)}" y="${r1(mid) + 4}">${esc(valueText)}</text>`);
    if (!o.compact && r.note) {
      parts.push(`<text class="ax" x="${W - 4}" y="${r1(mid) + 4}" text-anchor="end">${esc(r.note)}</text>`);
    }
  });

  const focus = spec.rows.filter((r) => r.role === 'focus').map((r) => `${r.label} ${fmt(r.value)}`);
  return wrap(W, H, o.id, `${spec.title}. ${focus.join(', ')}`.trim(), parts.join(''));
}

function clip(s: string, n: number): string {
  return s.length > n ? s.slice(0, n - 1) + '…' : s;
}

// 12px 글자의 대략 폭. 한글은 12, 그 밖은 7로 본다.
function approxWidth(s: string): number {
  let w = 0;
  for (const ch of s) w += /[\u3131-\ud7a3]/.test(ch) ? 12 : 7;
  return w;
}

function fitWidth(s: string, px: number): string {
  if (approxWidth(s) <= px) return s;
  let out = '';
  for (const ch of s) {
    if (approxWidth(out + ch + '…') > px) break;
    out += ch;
  }
  return out + '…';
}

function wrap(W: number, H: number, id: string, summary: string, inner: string): string {
  return (
    `<svg class="chart" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-labelledby="${id}-t" preserveAspectRatio="xMinYMin meet">` +
    `<title id="${id}-t">${esc(summary)}</title>${inner}</svg>`
  );
}

// 시안 c 격자의 썸네일. 카드 종류마다 그래프 모양을 달리한다.
// 순위 급변은 꺾은선, 서비스 간 분열은 세로 막대, 지역 이변은 가로 막대, 인용 출처 이동은 기울기 선이다.
export type ThumbKind = 'rank' | 'split' | 'regional' | 'citation';

export function thumbSvg(kind: ThumbKind, spec: RankLineSpec | BarsSpec, continuity: number[][]): string {
  const W = 160;
  const H = 100;
  const parts: string[] = [];
  if (kind === 'rank' && spec.type === 'rankLine') {
    const s = compactRankSpec(spec);
    const n = s.weeks.length;
    const m = { l: 6, r: 34, t: 10, b: 12 };
    const x = (i: number) => m.l + (n <= 1 ? 0 : (i / (n - 1)) * (W - m.l - m.r));
    const y = (r: number) => m.t + ((r - 1) / Math.max(1, s.maxRank - 1)) * (H - m.t - m.b);
    parts.push(`<line class="grid" x1="${m.l}" x2="${W - m.r}" y1="${r1(y(1))}" y2="${r1(y(1))}"/>`);
    const starts = segmentStarts(s.versions, continuity);
    const segOf = (i: number) => starts.filter((v) => v <= i).length;
    for (const ser of [...s.series].reverse()) {
      let d = '';
      ser.ranks.forEach((r, i) => {
        if (r === null) return;
        const cont = i > 0 && ser.ranks[i - 1] !== null && segOf(i) === segOf(i - 1);
        d += `${cont ? 'L' : 'M'}${r1(x(i))} ${r1(y(r))}`;
      });
      if (d) parts.push(`<path class="ln ln-${ser.role}" d="${d}"/>`);
      const last = ser.ranks[n - 1];
      if (last !== null) {
        parts.push(`<circle class="pt pt-${ser.role}" cx="${r1(x(n - 1))}" cy="${r1(y(last))}" r="3"/>`);
        if (ser.role === 'focus') parts.push(`<text class="lab lab-focus" x="${W - m.r + 6}" y="${r1(y(last)) + 4}">${last}위</text>`);
      }
    }
  } else if (spec.type === 'bars' && kind === 'split') {
    const rows = spec.rows;
    const bw = (W - 12) / rows.length;
    const base = H - 6;
    const max = Math.max(...rows.map((r) => r.value), 0.1);
    parts.push(`<line class="grid" x1="4" x2="${W - 4}" y1="${base}" y2="${base}"/>`);
    rows.forEach((r, i) => {
      const h = (r.value / max) * (H - 26);
      const x0 = 6 + i * bw + bw * 0.18;
      parts.push(`<rect class="bar-${r.role}" x="${r1(x0)}" y="${r1(base - h)}" width="${r1(bw * 0.64)}" height="${r1(h)}"/>`);
      if (r.role === 'focus') {
        parts.push(`<text class="val" x="${r1(x0 + bw * 0.32)}" y="${r1(base - h - 4)}" text-anchor="middle">${Math.round(r.value * 100)}%</text>`);
      }
    });
  } else if (spec.type === 'bars' && kind === 'regional') {
    const rows = spec.rows.slice(0, 4);
    const max = Math.max(...rows.map((r) => r.value), 1);
    const rowH = (H - 8) / Math.max(rows.length, 1);
    parts.push(`<line class="grid" x1="4" x2="4" y1="2" y2="${H - 2}"/>`);
    rows.forEach((r, i) => {
      const w = (r.value / max) * (W - 44);
      const y0 = 4 + i * rowH + rowH * 0.2;
      parts.push(`<rect class="bar-${r.role}" x="4" y="${r1(y0)}" width="${r1(w)}" height="${r1(rowH * 0.6)}"/>`);
      if (i === 0) parts.push(`<text class="val" x="${r1(w + 8)}" y="${r1(y0 + rowH * 0.45)}">${formatInt(r.value)}회</text>`);
    });
  } else if (spec.type === 'bars') {
    const rows = spec.rows.filter((r) => r.prev !== null).slice(0, 5);
    const max = Math.max(...rows.map((r) => Math.max(r.value, r.prev ?? 0)), 0.1);
    const xa = 26;
    const xb = W - 40;
    const y = (v: number) => H - 16 - (v / max) * (H - 26);
    parts.push(`<line class="grid" x1="${xa}" x2="${xa}" y1="6" y2="${H - 14}"/><line class="grid" x1="${xb}" x2="${xb}" y1="6" y2="${H - 14}"/>`);
    for (const r of [...rows].sort((a, b) => (a.role === 'focus' ? 1 : 0) - (b.role === 'focus' ? 1 : 0))) {
      parts.push(`<path class="ln ln-${r.role === 'focus' ? 'focus' : 'muted'}" d="M${xa} ${r1(y(r.prev ?? 0))}L${xb} ${r1(y(r.value))}"/>`);
      if (r.role === 'focus') parts.push(`<text class="lab lab-focus" x="${xb + 4}" y="${r1(y(r.value)) + 4}">${Math.round(r.value * 100)}%</text>`);
    }
    parts.push(`<text class="ax" x="${xa}" y="${H - 2}" text-anchor="middle">지난주</text><text class="ax" x="${xb}" y="${H - 2}" text-anchor="middle">이번 주</text>`);
  }
  return `<svg class="chart thumb-svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" aria-hidden="true" focusable="false">${parts.join('')}</svg>`;
}
