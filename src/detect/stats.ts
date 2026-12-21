// 비율의 불확실성. 표본이 작은 비율(예: 32회 중 13회)을 견줄 때 Wilson 점수 구간을 쓴다.

export type Interval = [number, number];

// k / n의 신뢰구간(Wilson). z = 1.96이면 95% 구간이다.
export function wilson(k: number, n: number, z: number): Interval {
  if (n <= 0) return [0, 1];
  const p = k / n;
  const z2 = z * z;
  const denom = 1 + z2 / n;
  const center = (p + z2 / (2 * n)) / denom;
  const half = (z * Math.sqrt((p * (1 - p)) / n + z2 / (4 * n * n))) / denom;
  return [Math.max(0, center - half), Math.min(1, center + half)];
}

// 두 구간이 겹치지 않으면 true
export function separated(a: Interval, b: Interval): boolean {
  return a[0] > b[1] || b[0] > a[1];
}
