// AI 답변 원문에서 브랜드 이름 둘레만 짧게 떼어 낸다. 전문은 GenRank.com 카테고리 페이지로 잇는다.

export type Excerpt = { text: string; found: boolean };

// 표의 한 행이면 칸 목록, 아니면 null. 구분 행(|---|)은 빈 목록이다.
function tableCells(line: string): string[] | null {
  const t = line.trim();
  if (!/^\|.*\|$/.test(t)) return null;
  const cells = t.slice(1, -1).split('|').map((c) => c.trim());
  if (cells.every((c) => /^:?-{2,}:?$/.test(c))) return [];
  return cells.filter((c) => c !== '' && c !== '-');
}

// 주소의 추적 꼬리(utm_source 등)만 걷어 낸다.
function stripTracking(text: string): string {
  return text.replace(/(https?:\/\/[^\s)\]]+)/g, (url) => {
    const q = url.indexOf('?');
    if (q < 0) return url;
    const kept = url
      .slice(q + 1)
      .split('&')
      .filter((p) => p !== '' && !/^utm_[a-z]+=/i.test(p));
    return url.slice(0, q) + (kept.length ? `?${kept.join('&')}` : '');
  });
}

// 답변을 화면에 내기 전에 서식 기호만 걷어 낸다. 낱말은 바꾸지 않는다.
// 굵게와 기울임, 제목과 목록 기호, 인용 기호, 링크 문법(글자만 남김), 각주 번호([1], [1, 2]),
// "[강조 표시 시작]" 같은 표시, 주소의 추적 꼬리를 없애고, 표는 구분 행과 머리 행을 빼고 행마다 칸을 쉼표로 이어 평문으로 바꾼다.
export function cleanAnswer(raw: string): string {
  const lines = stripTracking(raw.replace(/\r\n?/g, '\n')).split('\n');
  const out: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    const cells = tableCells(lines[i]);
    if (cells !== null) {
      const next = i + 1 < lines.length ? tableCells(lines[i + 1]) : null;
      // 바로 아래가 구분 행이면 머리 행이다
      if (cells.length === 0 || (next !== null && next.length === 0)) continue;
      const row = cells.join(', ');
      out.push(/[.!?]$/.test(row) ? row : `${row}.`);
      continue;
    }
    let line = lines[i];
    if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(line)) continue; // 가로줄
    line = line
      .replace(/^\s*#{1,6}\s+/, '')
      .replace(/^\s*>\s?/, '')
      .replace(/^\s*[-*+]\s+/, '');
    out.push(line);
  }
  return out
    .join(' ')
    .replace(/\[강조 표시 (시작|끝)\]/g, ' ')
    .replace(/!?\[((?:[^[\]\n]|\[[^[\]\n]*\])*)\]\((?:[^()\s]|\([^()\s]*\))*\)/g, '$1')
    .replace(/\[\d+(?:\s*,\s*\d+)*\]/g, '')
    .replace(/\*+|__|`/g, '')
    .replace(/\(\s*\)/g, '')
    .replace(/\s+([.,!?)])/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}

// 답변마다 띄어쓰기가 다르므로(포레스트 아웃팅스, 포레스트아웃팅스) 그대로 없으면 공백을 무시하고 찾는다.
function findName(text: string, name: string): number {
  const exact = text.indexOf(name);
  if (exact >= 0) return exact;
  const chars = [...name.replace(/\s+/g, '')].map((c) => c.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  return chars.length ? text.search(new RegExp(chars.join('\\s*'))) : -1;
}

export function excerptAround(raw: string, needle: string | null, maxChars: number): Excerpt {
  const text = cleanAnswer(raw);
  if (text.length === 0) return { text: '', found: false };
  const idx = needle ? findName(text, needle) : -1;
  if (idx < 0) {
    const cut = text.length > maxChars ? cutAtSpace(text.slice(0, maxChars), 'end') + ' …' : text;
    return { text: cut, found: false };
  }
  const half = Math.floor((maxChars - (needle?.length ?? 0)) / 2);
  let start = Math.max(0, idx - half);
  let midWord = start > 0 && text[start - 1] !== ' ';
  let end = Math.min(text.length, idx + (needle?.length ?? 0) + half);
  // 문장 처음이 가까우면 거기서 시작한다.
  const sentenceStart = Math.max(text.lastIndexOf('. ', idx), text.lastIndexOf('다. ', idx));
  if (sentenceStart >= 0 && idx - sentenceStart < half) {
    start = sentenceStart + 2;
    midWord = false;
  }
  let piece = text.slice(start, end);
  // 낱말 중간에서 시작했고 찾는 이름보다 앞일 때만 잘린 낱말을 버린다.
  if (start > 0) piece = '… ' + (midWord && start < idx ? cutAtSpace(piece, 'start') : piece);
  if (end < text.length) piece = cutAtSpace(piece, 'end') + ' …';
  return { text: piece.trim(), found: true };
}

function cutAtSpace(s: string, side: 'start' | 'end'): string {
  if (side === 'start') {
    const i = s.indexOf(' ');
    return i > 0 && i < 12 ? s.slice(i + 1) : s;
  }
  const i = s.lastIndexOf(' ');
  return i > s.length - 12 && i > 0 ? s.slice(0, i) : s;
}
