// AI 답변 원문에서 브랜드 이름 둘레만 짧게 떼어 낸다. 전문은 GenRank.com 카테고리 페이지로 잇는다.

export type Excerpt = { text: string; found: boolean };

function clean(text: string): string {
  return text.replace(/\s+/g, ' ').replace(/[*#>`_]/g, '').trim();
}

export function excerptAround(raw: string, needle: string | null, maxChars: number): Excerpt {
  const text = clean(raw);
  if (text.length === 0) return { text: '', found: false };
  const idx = needle ? text.indexOf(needle) : -1;
  if (idx < 0) {
    const cut = text.length > maxChars ? cutAtSpace(text.slice(0, maxChars), 'end') + ' …' : text;
    return { text: cut, found: false };
  }
  const half = Math.floor((maxChars - (needle?.length ?? 0)) / 2);
  let start = Math.max(0, idx - half);
  let end = Math.min(text.length, idx + (needle?.length ?? 0) + half);
  // 문장 처음이 가까우면 거기서 시작한다.
  const sentenceStart = Math.max(text.lastIndexOf('. ', idx), text.lastIndexOf('다. ', idx));
  if (sentenceStart >= 0 && idx - sentenceStart < half) start = sentenceStart + 2;
  let piece = text.slice(start, end);
  if (start > 0) piece = '… ' + cutAtSpace(piece, 'start');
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
