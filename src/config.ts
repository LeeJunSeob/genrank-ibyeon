// 수집, 감지, 점수, 화면에 쓰는 기준값을 이 파일 한 곳에 모은다.
// 값은 예시 초기값이다. 2026-12-20 주 실제 응답 한 주분으로 카드 종류별 분포를 확인했고, 여러 주에 걸친 조정은 하지 않았다.

export const config = {
  api: {
    baseUrl: 'https://www.genrank.com/api/v2',
    language: 'ko',
    // 대회 키는 분당 30건이다. 여유를 두어 18건으로 조절한다.
    perMinute: 18,
    // 대회 키는 하루 1,000건이다. 재시도와 시험 호출 몫으로 100건을 남긴다.
    dailyBudget: 900,
    maxRetries: 3,
    timeoutMs: 30_000,
    // Retry-After가 없을 때 기다리는 초
    defaultRetryAfterSec: 60,
    userAgent: 'genrank-ibyeon/0.1',
  },

  collect: {
    // 세부 지표(rankings, matrix, citations)를 받는 카테고리 수
    targetCount: 120,
    // 세부 대상 가운데 1위 교체 카테고리에 먼저 주는 자리의 상한
    leaderChangeShare: 0.8,
    historyWeeks: 26,
    historyTop: 10,
    rankingsLimit: 50,
    // 1위 대조용 순위표에서 받는 줄 수. 지난주 1위가 이 밖으로 밀려나면 이름을 비워 둔다.
    leaderTableLimit: 30,
    matrixLimit: 15,
    citationsLimit: 20,
    citationsUrls: 1,
    // 지역 질문을 받을 업종(leaf) 수와 지역 질문 총수
    regionalLeafLimit: 8,
    regionalQuestionLimit: 40,
    // 답변 원문을 받을 카테고리 수 = 카드 최대 장수(cards.max) x 이 값. 고른 카드의 카테고리를 먼저, 나머지는 중요도 순으로 채운다.
    cardQuestionsPerCard: 2,
    // 한 카테고리에서 답변 원문을 받아 볼 질문 수. 앞 질문의 답변이 모두 비었거나 카드 브랜드가 나오지 않았을 때만 다음 질문을 받는다.
    // 카테고리마다 질문 목록 1건과 답변 최대 이 값만큼을 부르므로 이 단계의 호출은 cards.max x cardQuestionsPerCard x (1 + 이 값) 이하다.
    cardQuestionTries: 3,
    categoryQuestionsLimit: 20,
  },

  detect: {
    // 방법론 메이저 번호가 같은 묶음 안이면 이어서 비교한다(API 문서 2.9.4: 4.x, 5.x, 6.x는 7.x로 이어짐)
    methodologyContinuity: [[4, 5, 6, 7]] as number[][],
    // 비율 비교의 신뢰구간 폭(Wilson, 1.96이면 95%). 분열과 출처 이동은 두 구간이 겹치지 않을 때만 본다.
    ciZ: 1.96,
    rank: {
      topN: 10,
      // 상위 10위 안에서 이 계단 이상 움직이면 큰 변동으로 본다
      bigMoveMin: 4,
      // 새로 진입한 브랜드는 이 순위 안일 때만 카드 후보로 본다
      newEntryMaxRank: 5,
    },
    split: {
      // 이 순위 안의 브랜드만 본다
      topN: 10,
      // 서비스별 시도 수가 이보다 적으면 비율을 계산하지 않는다
      minTrials: 20,
      // 서비스 간 언급 비율 차이(최고 - 최저)가 이 값 이상이면 분열로 본다
      minGap: 0.3,
      // 한 서비스에서만 상위: 그 서비스 비율이 onlyHighMin 이상이고 나머지가 모두 onlyLowMax 이하
      onlyHighMin: 0.4,
      onlyLowMax: 0.1,
    },
    regional: {
      // 지역 최다 언급 브랜드와 이름이 같은 전국 브랜드의 순위가 이 값 이상이면 이변으로 본다
      minNationalRank: 4,
      // 지역 질문의 4주 언급 합이 이보다 적으면 보지 않는다
      minMentions: 6,
      // 같은 업종의 지역 질문이 이 수 이상일 때 지역끼리 비교한다
      minRegionsForPeerCompare: 3,
    },
    citation: {
      // 출처 유형 비중이 지난주보다 이 %p 이상 움직이면 이동으로 본다
      minTypeShiftPt: 8,
      // 서비스 합계 답변 수가 이보다 적으면 보지 않는다
      minAnswers: 30,
    },
  },

  // 중요도 = 변동 크기 x 카테고리 관심도 x 순위 높이 (자체 계산값)
  score: {
    leaderChangeBase: 0.6,
    // (새 1위 쪽 서비스 수 - 지난주 1위 쪽 서비스 수) / 전체 서비스 수에 곱하는 값
    leaderBackingWeight: 1,
    leaderTenureStep: 0.05,
    leaderTenureCap: 8,
    moveDivisor: 10,
    regionalUnrankedMagnitude: 1.0,
    regionalRankDivisor: 10,
    citationShiftDivisor: 30,
    citationDomainMagnitude: 0.5,
    magnitudeCap: 1.5,
    // 관심도 = interestFloor + (1 - interestFloor) x log(1 + 질문 수) / log(1 + 최대 질문 수)
    interestFloor: 0.5,
    // 순위 높이 = 1 / sqrt(순위). 특정 브랜드가 없는 카드(출처 이동)는 아래 값을 쓴다
    rankHeightFallback: 0.7,
  },

  // 다음 주에 볼 접전: 1위와 2위의 점수 차가 1위 점수의 이 비율 이하인 카테고리를 작은 순으로 보인다
  watch: { maxGap: 0.03, limit: 5 },

  cards: {
    min: 6,
    max: 10,
    // 첫 화면 위쪽에 크게 보일 카드 수
    lead: 3,
    maxPerCategory: 2,
    // 종류별 상한과 최소 장수. 후보가 있는 종류는 minPerKind장까지 먼저 넣는다.
    // 순위 급변(1위 교체 포함)은 후보가 많아 상한을 둔다.
    maxPerKind: { rank: 5, split: 3, regional: 2, citation: 1 },
    minPerKind: 1,
    excerptChars: 140,
  },

  site: {
    title: 'AI 추천 이변 노트',
    // AI 서비스 표기표(model_id 기준). /models의 name은 모델 이름(영어)이라 화면에는 서비스 이름을 쓴다.
    // 표기표에 없는 새 model_id는 API name을 그대로 쓴다.
    surfaceLabels: {
      'openai/gpt-6-luna': 'ChatGPT',
      'serpapi/naver-ai-overview': '네이버 AI 브리핑',
      'anthropic/claude-haiku-5.5': 'Claude',
      'google/gemini-3.5-flash-lite': 'Gemini',
      'serpapi/google-ai-overview': '구글 AI 개요',
      'serpapi/naver-ai-mode': '네이버 AI탭',
    } as Record<string, string>,
    // GenRank.com 카테고리 페이지 주소 틀(원 공고에서 확인한 형식). 질문 페이지 주소 규칙은 확인되지 않아 두지 않는다.
    categoryPageUrl: 'https://www.genrank.com/ko-kr/c/{key}',
    methodologyUrl: 'https://www.genrank.com/methodology?hl=ko',
    termsUrl: 'https://www.genrank.com/terms#data-license',
  },
};

export type Config = typeof config;

export function withOverrides(base: Config, env: Record<string, string | undefined>): Config {
  const num = (v: string | undefined, fallback: number): number => {
    const n = v === undefined || v === '' ? NaN : Number(v);
    return Number.isFinite(n) && n > 0 ? n : fallback;
  };
  return {
    ...base,
    api: {
      ...base.api,
      perMinute: num(env.GENRANK_PER_MINUTE, base.api.perMinute),
      dailyBudget: num(env.GENRANK_DAILY_BUDGET, base.api.dailyBudget),
    },
    collect: {
      ...base.collect,
      targetCount: num(env.GENRANK_TARGET_COUNT, base.collect.targetCount),
    },
  };
}
