import type { Week } from '../api/types.ts';

const DAY_MS = 86_400_000;

export function addWeeks(week: Week, n: number): Week {
  const t = Date.parse(`${week}T00:00:00Z`) + n * 7 * DAY_MS;
  return new Date(t).toISOString().slice(0, 10);
}

// 한국 표준시 기준 날짜(YYYY-MM-DD). 하루 예산 카운터의 날짜 경계로 쓴다.
export function kstDate(now: Date): string {
  return new Date(now.getTime() + 9 * 3_600_000).toISOString().slice(0, 10);
}

// 2026-12-13 -> 2026년 12월 13일
export function formatWeekLong(week: Week): string {
  const [y, m, d] = week.split('-').map(Number);
  return `${y}년 ${m}월 ${d}일`;
}

// 2026-12-13 -> 12.13
export function formatWeekShort(week: Week): string {
  const [, m, d] = week.split('-').map(Number);
  return `${m}.${d}`;
}

// ISO 시각을 한국 시각 문자열로 바꾼다. 2026-12-14T01:10:00Z -> 2026-12-14 10:10(KST)
export function formatKst(iso: string): string {
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return iso;
  const s = new Date(t + 9 * 3_600_000).toISOString();
  return `${s.slice(0, 10)} ${s.slice(11, 16)}(KST)`;
}
