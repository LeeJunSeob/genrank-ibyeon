// 방법론 버전 비교. API 문서 Conventions: 메이저 번호가 다르면 비교하지 않는다.
// 2.9.4: 4.x, 5.x, 6.x는 7.x로 이어지는 것으로 본다(설정 methodologyContinuity).

export function major(version: string | null | undefined): number | null {
  if (!version) return null;
  const m = /^(\d+)/.exec(version.trim());
  return m ? Number(m[1]) : null;
}

function group(maj: number, continuity: number[][]): string {
  const g = continuity.find((set) => set.includes(maj));
  return g ? `g${g[0]}` : `m${maj}`;
}

export function comparable(a: string | null | undefined, b: string | null | undefined, continuity: number[][]): boolean {
  const ma = major(a);
  const mb = major(b);
  if (ma === null || mb === null) return true;
  return group(ma, continuity) === group(mb, continuity);
}

// 주 목록을 비교 가능한 구간으로 나눈다. 반환값은 각 구간이 시작하는 위치.
export function segmentStarts(versions: string[], continuity: number[][]): number[] {
  const starts: number[] = [];
  versions.forEach((v, i) => {
    if (i === 0 || !comparable(versions[i - 1], v, continuity)) starts.push(i);
  });
  return starts;
}
