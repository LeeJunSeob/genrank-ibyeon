// 한국어 조사 고르기와 숫자 표기.

const DIGIT_HAS_BATCHIM: Record<string, boolean> = {
  '0': true, '1': true, '2': false, '3': true, '4': false,
  '5': false, '6': true, '7': true, '8': true, '9': false,
};
const DIGIT_RIEUL: Record<string, boolean> = { '1': true, '7': true, '8': true };
// 영문 끝 글자를 읽는 소리 기준으로 받침이 있다고 보는 글자
const LATIN_BATCHIM = new Set(['l', 'm', 'n', 'r']);

type Final = { has: boolean; rieul: boolean };

// 도메인 끝말은 읽는 소리로 받침을 정한다. com(컴), net(넷)은 받침, kr(케이알)은 ㄹ 받침, org(오알지)와 io(아이오)는 받침 없음
const TLD_SOUND: Record<string, Final> = {
  com: { has: true, rieul: false },
  net: { has: true, rieul: false },
  kr: { has: true, rieul: true },
  org: { has: false, rieul: false },
  io: { has: false, rieul: false },
};

function finalSound(word: string): Final {
  const trimmed = word.replace(/[\s)\]"'.,]+$/u, '');
  const tld = /\.([a-z]+)$/i.exec(trimmed)?.[1]?.toLowerCase();
  if (tld && tld in TLD_SOUND) return TLD_SOUND[tld];
  const ch = trimmed.slice(-1);
  // '%'는 '퍼센트'로 읽으므로 받침이 없다.
  if (ch === '' || ch === '%') return { has: false, rieul: false };
  const code = ch.charCodeAt(0);
  if (code >= 0xac00 && code <= 0xd7a3) {
    const jong = (code - 0xac00) % 28;
    return { has: jong !== 0, rieul: jong === 8 };
  }
  if (ch in DIGIT_HAS_BATCHIM) return { has: DIGIT_HAS_BATCHIM[ch], rieul: DIGIT_RIEUL[ch] === true };
  const lower = ch.toLowerCase();
  return { has: LATIN_BATCHIM.has(lower), rieul: lower === 'l' };
}

const PAIRS: Record<string, [string, string]> = {
  '이/가': ['이', '가'],
  '을/를': ['을', '를'],
  '은/는': ['은', '는'],
  '과/와': ['과', '와'],
  '이다/다': ['이다', '다'],
};

// josa('무비랩', '이/가') -> '무비랩이'
export function josa(word: string, pair: keyof typeof PAIRS | '으로/로'): string {
  const f = finalSound(word);
  if (pair === '으로/로') return word + (f.has && !f.rieul ? '으로' : '로');
  const [withB, withoutB] = PAIRS[pair];
  return word + (f.has ? withB : withoutB);
}

export function formatInt(n: number): string {
  return Math.round(n).toLocaleString('ko-KR');
}

// 0.625 -> '62.5%'
export function formatPct(ratio: number, digits = 1): string {
  return `${(ratio * 100).toFixed(digits)}%`;
}

// 0.032, 0.242 -> '3.2~24.2%'
export function formatPctRange(lo: number, hi: number, digits = 1): string {
  return `${(lo * 100).toFixed(digits)}~${formatPct(hi, digits)}`;
}

// 0.12 -> '12.0%p'
export function formatPt(ratio: number, digits = 1): string {
  return `${(Math.abs(ratio) * 100).toFixed(digits)}%p`;
}
