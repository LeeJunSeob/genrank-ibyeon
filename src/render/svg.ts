// 빌드 때 그리는 SVG 그래프. 차트 라이브러리 없이 좌표를 직접 계산한다.
// 색은 CSS 변수로 받으므로 테마마다 같은 SVG가 다르게 칠해진다.

import type { BarsSpec, RankLineSpec } from '../cards/build.ts';
import { segmentStarts } from '../detect/methodology.ts';
import { esc } from '../util/html.ts';
import { formatInt, formatPct } from '../util/korean.ts';
import { formatWeekShort } from '../util/week.ts';

type Opts = { compact: boolean; continuity: number[][]; id: string };

const r1 = (n: number) => Math.round(n * 10) / 10;

export function rankLineSvg(spec: RankLineSpec, o: Opts): string {
  const W = o.compact ? 320 : 680;
  const H = o.compact ? 132 : 300;
  const m = o.compact ? { l: 30, r: 34, t: 10, b: 20 } : { l: 40, r: 128, t: 26, b: 34 };
  const n = spec.weeks.length;
  const x = (i: number) => m.l + (n <= 1 ? 0 : (i / (n - 1)) * (W - m.l - m.r));
  const y = (rank: number) => m.t + ((rank - 1) / Math.max(1, spec.maxRank - 1)) * (H - m.t - m.b);
  const parts: string[] = [];

  const ticks = [...new Set([1, 5, 10, spec.maxRank])].filter((t) => t <= spec.maxRank);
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
    if (last !== null && (s.role !== 'muted' || !o.compact)) {
      parts.push(`<circle class="pt pt-${s.role}" cx="${r1(x(lastIdx))}" cy="${r1(y(last))}" r="${s.role === 'muted' ? 2.5 : 3.5}"/>`);
      labels.push({ y: y(last), text: o.compact ? `${last}위` : `${s.name} ${last}위`, role: s.role });
    }
  }
  if (o.compact) {
    // 작은 그림에는 강조한 선의 끝 순위만 적는다.
    for (const l of labels.filter((v) => v.role !== 'muted').slice(-2)) {
      parts.push(`<text class="lab lab-${l.role}" x="${W - m.r + 6}" y="${r1(l.y) + 4}">${esc(l.text)}</text>`);
    }
  } else {
    labels.sort((a, b) => a.y - b.y);
    let prevY = -Infinity;
    for (const l of labels) {
      const ly = Math.max(l.y, prevY + 14);
      prevY = ly;
      parts.push(`<text class="lab lab-${l.role}" x="${W - m.r + 8}" y="${r1(ly) + 4}">${esc(l.text)}</text>`);
    }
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

export function barsSvg(spec: BarsSpec, o: Opts): string {
  const W = o.compact ? 320 : 680;
  const labelW = o.compact ? 96 : 150;
  const valueW = o.compact ? 48 : 120;
  const hasPrev = spec.rows.some((r) => r.prev !== null);
  const rowH = o.compact ? (hasPrev ? 22 : 18) : hasPrev ? 34 : 28;
  const top = !o.compact && spec.legend ? 26 : 4;
  const H = top + spec.rows.length * rowH + 6;
  const maxVal = Math.max(...spec.rows.map((r) => Math.max(r.value, r.prev ?? 0)), spec.unit === 'pct' ? 0.1 : 1);
  const scaleMax = spec.unit === 'pct' ? Math.min(1, Math.ceil(maxVal * 10) / 10) : maxVal;
  const barW = (v: number) => Math.max(0, (v / scaleMax) * (W - labelW - valueW - 8));
  const fmt = (v: number) => (spec.unit === 'pct' ? formatPct(v) : `${formatInt(v)}회`);
  const parts: string[] = [];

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
    parts.push(`<text class="ax lab-row${r.role === 'focus' ? ' lab-focus' : ''}" x="${labelW - 8}" y="${r1(mid) + 4}" text-anchor="end">${esc(clip(r.label, o.compact ? 8 : 14))}</text>`);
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

function wrap(W: number, H: number, id: string, summary: string, inner: string): string {
  return (
    `<svg class="chart" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-labelledby="${id}-t" preserveAspectRatio="xMinYMin meet">` +
    `<title id="${id}-t">${esc(summary)}</title>${inner}</svg>`
  );
}
