// 카드에 붙일 답변 원문 고르기. 카드 상세(답변 발췌)와 카드 고르기(답변 근거 유무)가 같은 규칙을 쓴다.

import type { QuestionResultsResponse } from '../api/types.ts';
import type { Anomaly } from '../detect/types.ts';
import type { WeekData } from './load.ts';

// 정상 응답(status ok) 가운데 본문이 빈 것이 아닌 답변이 하나라도 있으면 발췌할 수 있다.
export function hasAnswerText(result: QuestionResultsResponse | null): boolean {
  return (result?.responses ?? []).some((r) => r.status === 'ok' && r.response_text.trim().length > 0);
}

// 답변 가운데 하나라도 이 브랜드를 언급했는지(GenRank가 뽑은 브랜드 목록 기준). 브랜드가 없는 카드는 따지지 않는다.
export function mentionsBrand(result: QuestionResultsResponse | null, id: string | null): boolean {
  return id === null || (result?.responses ?? []).some((r) => r.entities.some((e) => e.id === id));
}

// 카드가 말하는 브랜드. 인용 출처 카드에는 없다.
export function focusId(a: Anomaly): string | null {
  return a.kind === 'rank' || a.kind === 'split' ? a.entity.id : null;
}

// 카드의 질문: 지역 이변은 그 지역 질문, 나머지는 수집 기록(cardQuestions)의 질문을 먼저 쓰고,
// 없으면 그 카테고리의 활성 질문 가운데 답변을 받아 둔 것을 점수 순으로 찾는다. 발췌할 답변이 있고 카드 브랜드가 답변에 나온 질문을 앞에 둔다.
export function cardQuestionSlug(a: Anomaly, data: WeekData): string | null {
  if (a.kind === 'regional') return a.questionSlug;
  const candidates: string[] = [];
  const fromManifest = data.manifest?.cardQuestions?.[a.categoryKey];
  if (fromManifest) candidates.push(fromManifest);
  const qs = [...(data.category(a.categoryKey).questions?.questions ?? [])]
    .filter((q) => q.status === 'active')
    .sort((x, y) => y.rank.score - x.rank.score);
  for (const q of qs) if (!candidates.includes(q.slug)) candidates.push(q.slug);
  const stored = candidates.filter((slug) => data.question(slug) !== null);
  const withText = stored.filter((slug) => hasAnswerText(data.question(slug)));
  return withText.find((slug) => mentionsBrand(data.question(slug), focusId(a))) ?? withText[0] ?? stored[0] ?? null;
}

// 카드 상세에 답변 발췌를 붙일 수 있는 후보인지
export function hasAnswerEvidence(a: Anomaly, data: WeekData): boolean {
  const slug = cardQuestionSlug(a, data);
  return slug !== null && hasAnswerText(data.question(slug));
}
