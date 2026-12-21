// 예시 데이터 생성기. API 키 없이 화면을 만들어 볼 수 있도록, API 문서의 응답 형태 그대로
// 가상의 브랜드와 숫자로 fixtures/를 만든다. 실제 회사와 실제 GenRank 응답은 쓰지 않는다.
// 실행: npm run fixtures (결과는 매번 같다)

import { rmSync } from 'node:fs';
import type {
  CategoriesResponse,
  Category,
  CategoryCitationsResponse,
  CategoryHistoryResponse,
  CategoryMatrixResponse,
  CategoryQuestionsResponse,
  CategoryRankingsResponse,
  GeoMode,
  ModelsResponse,
  QuestionResultsResponse,
  Region,
  RegionsResponse,
  Run,
  RunsResponse,
  SourceType,
} from '../src/api/types.ts';
import { comparable } from '../src/detect/methodology.ts';
import { config } from '../src/config.ts';
import { rel, Store, type Manifest } from '../src/store/store.ts';
import { josa } from '../src/util/korean.ts';
import { addWeeks } from '../src/util/week.ts';

const OUT = 'fixtures';
const LAST = '2026-12-13';
const REPORT_WEEKS = ['2026-11-29', '2026-12-06', '2026-12-13'];
const SERIES = 30;
const WEEKS = Array.from({ length: SERIES }, (_, i) => addWeeks(LAST, i - (SERIES - 1)));
const tOf = (w: string) => WEEKS.indexOf(w);
const CONT = config.detect.methodologyContinuity;

function version(week: string): string {
  if (week < '2026-07-05') return '3.6';
  if (week < '2026-12-06') return '4.3';
  if (week < '2026-12-13') return '7.0';
  return '7.1';
}

// 결과가 늘 같도록 문자열 씨앗으로 만드는 의사 난수
function rng(seed: string): () => number {
  let h = 1779033703 ^ seed.length;
  for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 3432918353), (h = (h << 13) | (h >>> 19));
  return () => {
    h = Math.imul(h ^ (h >>> 16), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    h ^= h >>> 16;
    return (h >>> 0) / 4294967296;
  };
}

// 실제 /models처럼 name은 모델 이름(영어)으로 둔다. 화면은 config.site.surfaceLabels로 서비스 이름을 쓴다.
const MODELS: ModelsResponse['models'] = [
  { model_id: 'openai/gpt-6-luna', name: 'GPT-6 Luna', provider: 'OpenAI', weight: 0.25, effective_from: '2026-12-06', web_search: true, collection: 'api' },
  { model_id: 'serpapi/naver-ai-overview', name: 'Naver AI Briefing', provider: 'NAVER', weight: 0.23, effective_from: '2026-12-06', web_search: true, collection: 'serp' },
  { model_id: 'anthropic/claude-haiku-5.5', name: 'Claude Haiku 5.5', provider: 'Anthropic', weight: 0.19, effective_from: '2026-12-06', web_search: true, collection: 'api' },
  { model_id: 'google/gemini-3.5-flash-lite', name: 'Gemini 3.5 Flash-Lite', provider: 'Google', weight: 0.16, effective_from: '2026-12-06', web_search: true, collection: 'api' },
  { model_id: 'serpapi/google-ai-overview', name: 'Google AI Overviews', provider: 'Google', weight: 0.09, effective_from: '2026-12-06', web_search: true, collection: 'serp' },
  { model_id: 'serpapi/naver-ai-mode', name: 'Naver AI Tab', provider: 'NAVER', weight: 0.08, effective_from: '2026-12-06', web_search: true, collection: 'serp' },
];
// 생성기 안에서 서비스별 성향(factor)을 적을 때 쓰는 이름
const KO = config.site.surfaceLabels;
const M = Object.fromEntries(MODELS.map((m) => [KO[m.model_id], m.model_id]));
// 서비스별로 질문에 AI 답변을 보인 비율(가상)
const AVAIL: Record<string, number> = {
  'openai/gpt-6-luna': 1, 'serpapi/naver-ai-overview': 0.72, 'anthropic/claude-haiku-5.5': 1, 'google/gemini-3.5-flash-lite': 1, 'serpapi/google-ai-overview': 0.8, 'serpapi/naver-ai-mode': 0.9,
};

type Brand = [name: string, slug: string];
type Ev = { brand: string; from: number; mult: number };
type CatDef = {
  key: string;
  name: string;
  nameEn: string;
  parent: string | null;
  level: number;
  geo: GeoMode;
  q: number;
  brands: Brand[];
  events?: Ev[];
  appears?: Record<string, number>;
  split?: { brand: string; factors: Record<string, number> };
  citation?: 'cafe' | 'vacuum';
  questions?: [string, string, string];
};

const POOL: Brand[] = [
  ['새봄', 'saebom'], ['하얀숲', 'hayansup'], ['다온', 'daon'], ['맑은결', 'malgeun'], ['고른', 'goreun'],
  ['온결', 'ongyeol'], ['한솔빛', 'hansolbit'], ['푸른들', 'pureundeul'], ['소담', 'sodam'], ['가온', 'gaon'],
  ['나래', 'narae'], ['미르', 'mir'], ['해솔', 'haesol'], ['다솜', 'dasom'], ['라온', 'raon'],
];
function poolBrands(offset: number, suffix: string, suffixSlug: string, n = 9): Brand[] {
  return Array.from({ length: n }, (_, i) => {
    const [k, r] = POOL[(i + offset) % POOL.length];
    return [`${k}${suffix}`, `${r}-${suffixSlug}`] as Brand;
  });
}

const T_LAST = SERIES - 1;

const LEAVES: CatDef[] = [
  {
    key: 'apps-video-streaming', name: '영상 스트리밍 앱', nameEn: 'Video streaming apps', parent: 'apps', level: 2, geo: 'country', q: 38,
    brands: [['리플레이', 'replay'], ['온스크린', 'onscreen'], ['무비랩', 'movielab'], ['파도TV', 'pado-tv'], ['시네마루', 'cinemaru'], ['별빛극장', 'byeolbit'], ['스트림하우스', 'streamhouse'], ['한밤상영', 'hanbam'], ['필름노트', 'filmnote'], ['팝콘박스', 'popcornbox'], ['극장온', 'geukjang-on'], ['다시보기플러스', 'dasibogi-plus']],
    events: [{ brand: '온스크린', from: T_LAST - 9, mult: 1.3 }, { brand: '무비랩', from: T_LAST, mult: 1.6 }],
    questions: ['볼만한 콘텐츠가 많은 영상 스트리밍 앱 추천해 주세요', '요금 대비 만족도가 높은 영상 스트리밍 앱은 어디인가요?', '영상 스트리밍 앱을 비교해 주세요'],
  },
  {
    key: 'apps-dating', name: '데이팅 앱', nameEn: 'Dating apps', parent: 'apps', level: 2, geo: 'country', q: 24,
    brands: [['두근', 'dugeun'], ['온기', 'ongi'], ['페어링', 'pairing'], ['맞닿음', 'matdaeum'], ['설렘노트', 'seollem-note'], ['인연길', 'inyeongil'], ['커피한잔', 'coffee-hanjan'], ['오늘만남', 'oneul-mannam'], ['마주침', 'majuchim'], ['반쪽', 'banjjok']],
    split: { brand: '맞닿음', factors: { ChatGPT: 1.3, '네이버 AI 브리핑': 0.12, '네이버 AI탭': 0.6, Claude: 1.0, Gemini: 0.9, '구글 AI 개요': 0.55 } },
    questions: ['진지한 만남을 찾을 때 쓸 만한 데이팅 앱 추천해 주세요', '안전한 데이팅 앱은 어디인가요?', '데이팅 앱을 비교해 주세요'],
  },
  {
    key: 'apps-delivery', name: '배달 앱', nameEn: 'Food delivery apps', parent: 'apps', level: 2, geo: 'country', q: 30, brands: poolBrands(0, '배달', 'delivery'),
    events: [{ brand: '한솔빛배달', from: T_LAST - 1, mult: 1.8 }],
  },
  { key: 'apps-banking', name: '은행 앱', nameEn: 'Banking apps', parent: 'apps', level: 2, geo: 'country', q: 26, brands: poolBrands(3, '뱅크', 'bank') },
  {
    key: 'apps-language', name: '외국어 학습 앱', nameEn: 'Language learning apps', parent: 'apps', level: 2, geo: 'country', q: 22,
    brands: [['톡톡잉글리시', 'toktok-english'], ['렉스온', 'lexon'], ['하루한문장', 'haru-sentence'], ['말벗', 'malbeot'], ['스피킹랩', 'speakinglab'], ['단어숲', 'daneosup'], ['리슨업', 'listenup'], ['문장공방', 'munjang-gongbang'], ['말문', 'malmun'], ['글로벌톡', 'globaltalk'], ['퀴즈링고', 'quizlingo']],
    events: [{ brand: '말문', from: T_LAST, mult: 2.0 }],
  },
  { key: 'apps-fitness', name: '운동 기록 앱', nameEn: 'Fitness tracking apps', parent: 'apps', level: 2, geo: 'country', q: 14, brands: poolBrands(6, '핏', 'fit', 8) },
  {
    key: 'services-health-dental', name: '치과', nameEn: 'Dental clinics', parent: 'services-health', level: 3, geo: 'city', q: 18,
    brands: [['새봄치과', 'saebom-dental'], ['고른이치과', 'goreuni-dental'], ['다온치과', 'daon-dental'], ['소담치과', 'sodam-dental'], ['가온치과', 'gaon-dental'], ['라온치과', 'raon-dental'], ['하얀숲치과', 'hayansup-dental'], ['미르치과', 'mir-dental'], ['해솔치과', 'haesol-dental'], ['도담치과', 'dodam-dental']],
  },
  { key: 'services-health-eye', name: '안과', nameEn: 'Eye clinics', parent: 'services-health', level: 3, geo: 'city', q: 12, brands: poolBrands(9, '안과', 'eye', 8) },
  { key: 'services-beauty-hair', name: '미용실', nameEn: 'Hair salons', parent: 'services', level: 2, geo: 'city', q: 16, brands: poolBrands(2, '헤어', 'hair', 8) },
  { key: 'services-gym', name: '헬스장', nameEn: 'Gyms', parent: 'services', level: 2, geo: 'city', q: 15, brands: poolBrands(5, '짐', 'gym', 8) },
  { key: 'services-moving', name: '이사 업체', nameEn: 'Moving companies', parent: 'services', level: 2, geo: 'country', q: 11, brands: poolBrands(8, '이사', 'moving', 8) },
  {
    key: 'food-cafe', name: '카페', nameEn: 'Cafes', parent: 'food', level: 2, geo: 'city', q: 28, citation: 'cafe',
    brands: [['숲길커피', 'supgil-coffee'], ['모퉁이로스터스', 'motungi-roasters'], ['하루커피', 'haru-coffee'], ['느린오후', 'neurin-ohu'], ['볕드는집', 'byeot-house'], ['커피공방온', 'gongbang-on'], ['오늘의원두', 'oneul-wondu'], ['달빛로스팅', 'dalbit-roasting']],
    questions: ['분위기 좋은 카페 추천해 주세요', '커피 맛이 좋은 카페는 어디인가요?', '카페 프랜차이즈를 비교해 주세요'],
  },
  { key: 'food-bakery', name: '베이커리', nameEn: 'Bakeries', parent: 'food', level: 2, geo: 'city', q: 13, brands: poolBrands(11, '베이커리', 'bakery', 8) },
  {
    key: 'food-chicken', name: '치킨 프랜차이즈', nameEn: 'Fried chicken chains', parent: 'food', level: 2, geo: 'country', q: 20,
    brands: [['황금바삭', 'hwanggeum-basak'], ['옛날통닭집', 'yetnal-tongdak'], ['치킨공방', 'chicken-gongbang'], ['양념명가', 'yangnyeom-myeongga'], ['크리스피데이', 'crispy-day'], ['바삭연구소', 'basak-lab'], ['숯불한마리', 'sutbul-hanmari'], ['닭다리클럽', 'dakdari-club'], ['반반하우스', 'banban-house']],
    appears: { 바삭연구소: T_LAST },
    events: [{ brand: '바삭연구소', from: T_LAST, mult: 1.4 }],
  },
  { key: 'food-meal-kit', name: '밀키트', nameEn: 'Meal kits', parent: 'food', level: 2, geo: 'country', q: 10, brands: poolBrands(13, '키친', 'kitchen', 8) },
  {
    key: 'shopping-running-shoes', name: '러닝화', nameEn: 'Running shoes', parent: 'shopping', level: 2, geo: 'country', q: 19,
    brands: [['바람길러너', 'baramgil-runner'], ['구름발', 'gureumbal'], ['스텝원', 'stepone'], ['달림', 'dallim'], ['트랙메이트', 'trackmate'], ['페이스업', 'paceup'], ['가벼운발', 'gabyeoun-bal'], ['런웨이브', 'runwave'], ['마라토닉', 'maratonic'], ['발자국', 'baljaguk']],
    events: [{ brand: '구름발', from: T_LAST, mult: 0.55 }],
  },
  {
    key: 'shopping-robot-vacuum', name: '로봇청소기', nameEn: 'Robot vacuums', parent: 'shopping', level: 2, geo: 'country', q: 21, citation: 'vacuum',
    brands: [['클린봇', 'cleanbot'], ['먼지제로', 'munji-zero'], ['싹싹', 'ssakssak'], ['청소요정', 'cheongso-yojeong'], ['하우스케어', 'housecare'], ['홈봇원', 'homebot-one'], ['바닥왕', 'badakwang'], ['스윕온', 'sweep-on']],
  },
  {
    key: 'shopping-mattress', name: '매트리스', nameEn: 'Mattresses', parent: 'shopping', level: 2, geo: 'country', q: 12,
    brands: [['포근침대', 'pogeun-bed'], ['숙면연구', 'sukmyeon-lab'], ['구름매트', 'gureum-mat'], ['단잠', 'danjam'], ['잠의정원', 'jamui-garden'], ['꿀잠공방', 'kkuljam-gongbang'], ['눕자', 'nupja'], ['베드온', 'bed-on']],
    split: { brand: '꿀잠공방', factors: { ChatGPT: 0.2, '네이버 AI 브리핑': 0.15, '네이버 AI탭': 0.18, Claude: 0.25, Gemini: 1.4, '구글 AI 개요': 0.2 } },
  },
  { key: 'shopping-eyewear', name: '안경 브랜드', nameEn: 'Eyewear brands', parent: 'shopping', level: 2, geo: 'country', q: 9, brands: poolBrands(4, '아이웨어', 'eyewear', 8) },
  {
    key: 'finance-credit-card', name: '신용카드', nameEn: 'Credit cards', parent: 'finance', level: 2, geo: 'country', q: 27,
    brands: [['한빛카드', 'hanbit-card'], ['누리카드', 'nuri-card'], ['별무리카드', 'byeolmuri-card'], ['모아카드', 'moa-card'], ['다정카드', 'dajeong-card'], ['마루카드', 'maru-card'], ['온카드', 'on-card'], ['이랑카드', 'irang-card']],
    events: [{ brand: '누리카드', from: T_LAST - 2, mult: 1.2 }, { brand: '모아카드', from: T_LAST, mult: 1.7 }],
  },
  { key: 'finance-insurance-car', name: '자동차보험', nameEn: 'Car insurance', parent: 'finance', level: 2, geo: 'country', q: 17, brands: poolBrands(7, '손해보험', 'insurance', 8) },
  { key: 'finance-securities', name: '증권 앱', nameEn: 'Brokerage apps', parent: 'finance', level: 2, geo: 'country', q: 16, brands: poolBrands(10, '증권', 'securities', 8) },
];

const BRANCHES: { key: string; name: string; nameEn: string; parent: string | null; level: number }[] = [
  { key: 'apps', name: '앱', nameEn: 'Apps', parent: null, level: 1 },
  { key: 'services', name: '생활 서비스', nameEn: 'Local services', parent: null, level: 1 },
  { key: 'services-health', name: '건강', nameEn: 'Health services', parent: 'services', level: 2 },
  { key: 'food', name: '음식', nameEn: 'Food', parent: null, level: 1 },
  { key: 'shopping', name: '쇼핑', nameEn: 'Shopping', parent: null, level: 1 },
  { key: 'finance', name: '금융', nameEn: 'Finance', parent: null, level: 1 },
];

// ---------- 순위 ----------
type RankRow = { name: string; slug: string; id: string; rank: number; score: number };
const rankCache = new Map<string, RankRow[]>();
function ranksAt(c: CatDef, t: number): RankRow[] {
  const k = `${c.key}@${t}`;
  const hit = rankCache.get(k);
  if (hit) return hit;
  const rows = c.brands
    .map(([name, slug], i) => {
      const from = c.appears?.[name];
      if (from !== undefined && t < from) return null;
      let s = 100 * 0.88 ** i * (1 + 0.025 * Math.sin(0.9 * t + 1.7 * i));
      for (const e of c.events ?? []) if (e.brand === name && t >= e.from) s *= e.mult;
      // 카테고리 점수는 상한이 없는 가중합이라 질문 수에 비례하게 둔다(가상)
      return { name, slug, id: `ent-${slug}`, score: Math.round(s * c.q * 0.12) / 10 };
    })
    .filter((x): x is Omit<RankRow, 'rank'> => x !== null)
    .sort((a, b) => b.score - a.score)
    .map((r, i) => ({ ...r, rank: i + 1 }));
  rankCache.set(k, rows);
  return rows;
}

function meta(week: string) {
  return { generated_at: `${addDays(week, 1)}T00:45:00Z`, methodology_version: version(week) };
}
function addDays(day: string, n: number): string {
  return new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
}
const catRef = (c: CatDef) => ({ key: c.key, name_ko: c.name, name_en: c.nameEn, level: c.level, geo_mode: c.geo });

function rankingsFor(c: CatDef, week: string): CategoryRankingsResponse {
  const t = tOf(week);
  const prevWeek = addWeeks(week, -1);
  const prev = new Map(ranksAt(c, t - 1).map((r) => [r.id, r.rank]));
  const canCompare = comparable(version(prevWeek), version(week), CONT);
  const rows = ranksAt(c, t);
  return {
    meta: meta(week),
    category: catRef(c),
    week_start: week,
    previous_week: prevWeek,
    methodology_version: version(week),
    total: rows.length,
    offset: 0,
    rankings: rows.map((r) => ({
      id: r.id, slug: r.slug, name: r.name, rank: r.rank, score: r.score,
      previous_rank: canCompare ? prev.get(r.id) ?? null : null,
    })),
  };
}

function historyFor(c: CatDef, week: string): CategoryHistoryResponse {
  const t = tOf(week);
  const span = WEEKS.slice(Math.max(0, t - 25), t + 1);
  const points: CategoryHistoryResponse['points'] = [];
  const ents = new Map<string, { id: string; slug: string; name: string }>();
  for (const w of span) {
    for (const r of ranksAt(c, tOf(w)).slice(0, config.collect.historyTop)) {
      points.push({ week_start: w, entity_id: r.id, rank: r.rank, score: r.score });
      ents.set(r.id, { id: r.id, slug: r.slug, name: r.name });
    }
  }
  const cur = new Map(ranksAt(c, t).map((r) => [r.id, r.rank]));
  return {
    meta: meta(week),
    category: catRef(c),
    weeks: span.map((w) => ({ week_start: w, methodology_version: version(w) })),
    entities: [...ents.values()].map((e) => ({ ...e, current_rank: cur.get(e.id) ?? null })),
    points,
  };
}

// ---------- AI 서비스별 언급 ----------
function baseRate(rank: number): number {
  return 0.72 * 0.86 ** (rank - 1);
}
function factor(c: CatDef, brand: string, modelName: string): number {
  if (c.split?.brand === brand) return c.split.factors[modelName] ?? 1;
  return 0.88 + 0.24 * rng(`${c.key}|${brand}|${modelName}`)();
}
function trialsFor(c: CatDef, modelId: string): number {
  return Math.round(c.q * 4 * AVAIL[modelId]);
}

function matrixFor(c: CatDef, week: string): CategoryMatrixResponse {
  const rows = ranksAt(c, tOf(week)).slice(0, config.collect.matrixLimit);
  return {
    meta: meta(week),
    category: catRef(c),
    window: { from_week: addWeeks(week, -3), to_week: week },
    surfaces: MODELS.map((m) => ({ model_id: m.model_id, name: m.name, role: 'scored', weight: m.weight })),
    rows: rows.map((r) => {
      const cells = MODELS.map((m) => {
        const trials = trialsFor(c, m.model_id);
        const mentions = Math.min(trials, Math.round(trials * baseRate(r.rank) * factor(c, r.name, KO[m.model_id])));
        return { model_id: m.model_id, trials, mentions };
      });
      return {
        id: r.id, slug: r.slug, name: r.name, rank: r.rank, pinned: false, cells,
        total: { trials: cells.reduce((s, x) => s + x.trials, 0), mentions: cells.reduce((s, x) => s + x.mentions, 0) },
      };
    }),
  };
}

// ---------- 인용 출처 ----------
const TYPES: SourceType[] = ['portal', 'social', 'community', 'directory', 'shopping', 'media', 'reference', 'public', 'other'];
type Profile = { types: Partial<Record<SourceType, number>>; domains: [string, SourceType, number][] };

const DEFAULT_PROFILE: Profile = {
  types: { portal: 0.3, social: 0.25, community: 0.12, directory: 0.2, shopping: 0.06, media: 0.08, reference: 0.05, public: 0.02, other: 0.03 },
  domains: [
    ['search.porta.example', 'portal', 0.3], ['blog.porta.example', 'social', 0.2], ['map.porta.example', 'directory', 0.15],
    ['talk.commu.example', 'community', 0.1], ['news.daily.example', 'media', 0.08], ['wiki.ref.example', 'reference', 0.05],
    ['shop.marketone.example', 'shopping', 0.05], ['gov.public.example', 'public', 0.02],
  ],
};

function profileFor(c: CatDef, t: number): Profile {
  if (c.citation === 'cafe') {
    const after = t >= T_LAST;
    return {
      types: after
        ? { portal: 0.18, social: 0.21, community: 0.1, directory: 0.49, shopping: 0.02, media: 0.05, reference: 0.03, public: 0.01, other: 0.03 }
        : { portal: 0.2, social: 0.46, community: 0.14, directory: 0.18, shopping: 0.02, media: 0.05, reference: 0.03, public: 0.01, other: 0.03 },
      domains: after
        ? [['map.porta.example', 'directory', 0.41], ['blog.porta.example', 'social', 0.17], ['search.porta.example', 'portal', 0.15], ['place.review.example', 'directory', 0.12], ['talk.commu.example', 'community', 0.08], ['news.daily.example', 'media', 0.04]]
        : [['blog.porta.example', 'social', 0.38], ['search.porta.example', 'portal', 0.18], ['map.porta.example', 'directory', 0.14], ['talk.commu.example', 'community', 0.12], ['place.review.example', 'directory', 0.05], ['news.daily.example', 'media', 0.04]],
    };
  }
  if (c.citation === 'vacuum') {
    const after = t >= T_LAST;
    return {
      types: after
        ? { portal: 0.2, social: 0.14, community: 0.12, directory: 0.04, shopping: 0.27, media: 0.23, reference: 0.06, public: 0.01, other: 0.03 }
        : { portal: 0.2, social: 0.14, community: 0.12, directory: 0.04, shopping: 0.22, media: 0.28, reference: 0.06, public: 0.01, other: 0.03 },
      domains: after
        ? [['shop.marketone.example', 'shopping', 0.33], ['review.gadgetlab.example', 'media', 0.22], ['search.porta.example', 'portal', 0.18], ['blog.porta.example', 'social', 0.12], ['talk.commu.example', 'community', 0.1], ['wiki.ref.example', 'reference', 0.05]]
        : [['review.gadgetlab.example', 'media', 0.32], ['shop.marketone.example', 'shopping', 0.24], ['search.porta.example', 'portal', 0.18], ['blog.porta.example', 'social', 0.12], ['talk.commu.example', 'community', 0.1], ['wiki.ref.example', 'reference', 0.05]],
    };
  }
  return DEFAULT_PROFILE;
}

function citationsFor(c: CatDef, week: string): CategoryCitationsResponse {
  const t = tOf(week);
  const p = profileFor(c, t);
  const r = rng(`cit|${c.key}|${week}`);
  const jit = () => 0.96 + 0.08 * r();
  const answers = MODELS.map((m) => {
    const ans = Math.round(c.q * AVAIL[m.model_id]);
    return { model_id: m.model_id, asked: c.q, answers: ans, cited_answers: Math.round(ans * (0.7 + 0.25 * r())) };
  });
  const byModel = (share: number) =>
    answers.map((a) => {
      const responses = Math.min(a.answers, Math.round(a.answers * share * jit()));
      return { model_id: a.model_id, responses, questions: Math.min(c.q, responses), answers: a.answers };
    });
  const domains = p.domains.map(([domain, type, share], i) => {
    const bm = byModel(share);
    const responses = bm.reduce((s, x) => s + x.responses, 0);
    return {
      domain, type, responses,
      questions: Math.min(c.q, Math.round(responses * 0.7)),
      models: bm.filter((x) => x.responses > 0).length,
      by_model: bm,
      urls: [{ url: `https://${domain}/item/${c.key}-${i + 1}`, title: `${c.name} 관련 페이지 ${i + 1}`, responses: Math.round(responses * 0.4) }],
    };
  });
  return {
    meta: meta(week),
    category: catRef(c),
    week_start: week,
    weeks: REPORT_WEEKS.filter((w) => w <= week).reverse(),
    answers,
    types: TYPES.map((type) => ({ type, by_model: byModel(p.types[type] ?? 0) })),
    domains,
  };
}

// ---------- 질문과 답변 원문 ----------
const TRAITS = [
  '이용자 후기가 많고 선택지가 넓다는 평가를 받습니다',
  '가격 구성이 단순하다는 점이 자주 언급됩니다',
  '처음 이용하는 사람도 쉽게 쓸 수 있다는 의견이 많습니다',
  '최근 들어 소개하는 글이 늘고 있습니다',
  '서비스 범위가 넓어 무난한 선택으로 꼽힙니다',
];

function questionDefs(c: CatDef): { slug: string; text: string; intent: 'best' | 'choose' | 'compare' }[] {
  const texts = c.questions ?? [`${c.name} 추천해 주세요`, `${c.name} 어디가 좋나요?`, `${josa(c.name, '을/를')} 비교해 주세요`];
  return [
    { slug: `${c.key}-best`, text: texts[0], intent: 'best' },
    { slug: `${c.key}-choose`, text: texts[1], intent: 'choose' },
    { slug: `${c.key}-compare`, text: texts[2], intent: 'compare' },
  ];
}

function questionsFor(c: CatDef, week: string): CategoryQuestionsResponse {
  const defs = questionDefs(c);
  return {
    meta: meta(week),
    category: { ...catRef(c), priority: 'normal', t: c.key },
    total: defs.length,
    questions: defs.map((d, i) => {
      const r = rng(`q|${d.slug}`);
      const naverPc = Math.round(800 + 4000 * r()) * (3 - i);
      return {
        id: `q-${d.slug}`,
        slug: d.slug,
        text: d.text,
        intent: d.intent,
        topic: c.key,
        region_id: null,
        status: 'active',
        retired_at: null,
        replaced_by: null,
        rank: { score: Math.round((90 - i * 15 + 5 * r()) * 10) / 10, search_component: 0.6, estimate_component: 0.4, basis: 'combined', computed_at: `${week}T03:00:00Z` },
        signals: { naver_pc: naverPc, naver_mobile: naverPc * 3, google: Math.round(naverPc * 0.4), fetched_at: `${week}T02:00:00Z` },
        estimates: MODELS.slice(0, 3).map((m, j) => ({ model_id: m.model_id, rank: i + 1 + j })),
        first_measured_week: '2026-05-03',
        weeks_measured: 30,
        gate: { published: true, entities: 8, models_agreeing: 5, weeks: 30 },
      };
    }),
  };
}

function answerText(names: string[], seed: string): string {
  if (names.length === 0) return `지역과 조건에 따라 선택이 달라집니다. 이용 목적을 먼저 정한 뒤 후기와 가격을 함께 비교해 보시기 바랍니다.`;
  const r = rng(seed);
  const pickTrait = () => TRAITS[Math.floor(r() * TRAITS.length)];
  const list = names.join(', ');
  const parts = [`조건에 따라 다르지만 자주 추천되는 곳은 ${list}입니다.`];
  names.slice(0, 3).forEach((n, i) => parts.push(`${i === 2 ? `${n}도` : josa(n, '은/는')} ${pickTrait()}.`));
  parts.push('이용 목적과 비용을 함께 비교해 보시기 바랍니다.');
  return parts.join(' ');
}

function nationalResults(c: CatDef, week: string): QuestionResultsResponse {
  const d = questionDefs(c)[0];
  const t = tOf(week);
  const top = ranksAt(c, t).slice(0, 8);
  const empty = new Set(c.citation ? [M['네이버 AI 브리핑']] : []);
  const prof = profileFor(c, t);
  const responses = MODELS.map((m) => {
    const ordered = top
      .map((b) => ({ b, v: baseRate(b.rank) * factor(c, b.name, KO[m.model_id]) }))
      .sort((x, y) => y.v - x.v)
      .slice(0, 4)
      .filter((x) => x.v >= 0.12)
      .map((x) => x.b);
    const isEmpty = empty.has(m.model_id) && week === LAST;
    return {
      model_id: m.model_id,
      measured_at: `${addDays(week, 0)}T0${MODELS.indexOf(m) + 1}:10:00Z`,
      week_start: week,
      route: m.collection === 'serp' ? ('direct' as const) : ('batch' as const),
      search_location: null,
      response_text: isEmpty ? '' : answerText(ordered.map((b) => b.name), `${d.slug}|${m.model_id}|${week}`),
      entities: isEmpty ? [] : ordered.map((b, i) => ({ id: b.id, slug: b.slug, name: b.name, rank: i + 1, role: 'answer' as const })),
      citations: isEmpty
        ? []
        : prof.domains.slice(0, 3).map(([domain, type], i) => ({ url: `https://${domain}/item/${c.key}-${i + 1}`, domain, title: `${c.name} 관련 페이지 ${i + 1}`, type })),
      status: isEmpty ? ('empty' as const) : ('ok' as const),
    };
  });
  return {
    question: { id: `q-${d.slug}`, slug: d.slug, text: d.text, status: 'active', replaced_by: null, region_id: null, intent: d.intent, topic: c.key, categories: [c.key] },
    week_start: week,
    methodology_version: version(week),
    models: MODELS.map(({ effective_from: _e, ...m }) => m),
    responses,
    cells_4w: {
      from_week: addWeeks(week, -3),
      to_week: week,
      cells: top.slice(0, 5).flatMap((b) =>
        MODELS.map((m) => {
          const mentions = Math.min(4, Math.round(4 * baseRate(b.rank) * factor(c, b.name, KO[m.model_id])));
          return { model_id: m.model_id, trials: 4, mentions, mean_rank: mentions ? Math.round((1 + b.rank * 0.4) * 10) / 10 : null, cited: null, entity_id: b.id };
        }),
      ),
    },
    entities: top.map((b) => ({ id: b.id, slug: b.slug, name: b.name })),
    meta: meta(week),
  };
}

// ---------- 지역 ----------
const REGIONS: Region[] = [
  { id: 'rg-11', slug: 'seoul', level: 'sido', parent_id: null, name_ko: '서울특별시', name_en: 'Seoul', aliases: ['서울'], leaves: [] },
  { id: 'rg-11710', slug: 'songpa-gu', level: 'sigungu', parent_id: 'rg-11', name_ko: '송파구', name_en: 'Songpa-gu', aliases: ['송파'], leaves: [] },
  { id: 'rg-11680', slug: 'gangnam-gu', level: 'sigungu', parent_id: 'rg-11', name_ko: '강남구', name_en: 'Gangnam-gu', aliases: ['강남'], leaves: [] },
  { id: 'rg-11440', slug: 'mapo-gu', level: 'sigungu', parent_id: 'rg-11', name_ko: '마포구', name_en: 'Mapo-gu', aliases: ['마포'], leaves: [] },
  { id: 'rg-26', slug: 'busan', level: 'sido', parent_id: null, name_ko: '부산광역시', name_en: 'Busan', aliases: ['부산'], leaves: [] },
  { id: 'rg-26350', slug: 'haeundae-gu', level: 'sigungu', parent_id: 'rg-26', name_ko: '해운대구', name_en: 'Haeundae-gu', aliases: ['해운대'], leaves: [] },
  { id: 'rg-41', slug: 'gyeonggi', level: 'sido', parent_id: null, name_ko: '경기도', name_en: 'Gyeonggi-do', aliases: ['경기'], leaves: [] },
  { id: 'rg-41135', slug: 'bundang-gu', level: 'sigungu', parent_id: 'rg-41', name_ko: '성남시 분당구', name_en: 'Bundang-gu', aliases: ['분당'], leaves: [] },
];

// (업종, 지역) 쌍마다 지역 브랜드와 4주 언급 합(가상)
const REGIONAL: Record<string, Record<string, [string, string, number][]>> = {
  'services-health-dental': {
    'songpa-gu': [['송파하얀숲치과', 'songpa-hayansup-dental', 19], ['송파새봄치과', 'songpa-saebom-dental', 15], ['잠실바른미소치과', 'jamsil-bareunmiso-dental', 9], ['송파다온치과', 'songpa-daon-dental', 6]],
    'gangnam-gu': [['강남새봄치과', 'gangnam-saebom-dental', 21], ['강남고른이치과', 'gangnam-goreuni-dental', 14], ['신사맑은치과', 'sinsa-malgeun-dental', 8]],
    'mapo-gu': [['마포다온치과', 'mapo-daon-dental', 17], ['마포새봄치과', 'mapo-saebom-dental', 13], ['합정소담치과', 'hapjeong-sodam-dental', 7]],
    'haeundae-gu': [['해운대맑은결치과', 'haeundae-malgeungyeol-dental', 16], ['해운대새봄치과', 'haeundae-saebom-dental', 12], ['센텀가온치과', 'centum-gaon-dental', 9]],
    'bundang-gu': [['분당새봄치과', 'bundang-saebom-dental', 18], ['분당고른이치과', 'bundang-goreuni-dental', 12], ['정자라온치과', 'jeongja-raon-dental', 6]],
  },
  'services-health-eye': {
    'gangnam-gu': [['강남가온안과', 'gangnam-gaon-eye', 17], ['강남나래안과', 'gangnam-narae-eye', 11]],
    'songpa-gu': [['송파가온안과', 'songpa-gaon-eye', 14], ['송파나래안과', 'songpa-narae-eye', 9]],
  },
  'food-cafe': {
    'songpa-gu': [['송파숲길커피', 'songpa-supgil-coffee', 18], ['석촌모퉁이로스터스', 'seokchon-motungi', 11]],
    'gangnam-gu': [['강남숲길커피', 'gangnam-supgil-coffee', 20], ['역삼하루커피', 'yeoksam-haru-coffee', 12]],
    'mapo-gu': [['마포하루커피', 'mapo-haru-coffee', 16], ['망원느린오후', 'mangwon-neurin-ohu', 13]],
  },
};
const LEAF_Q: Record<string, (region: string) => string> = {
  'services-health-dental': (r) => `${r}에서 평이 좋은 치과는 어디인가요?`,
  'services-health-eye': (r) => `${r}에서 시력 교정 잘하는 안과 추천해 주세요`,
  'food-cafe': (r) => `${r} 분위기 좋은 카페 추천해 주세요`,
};

function regionsResponse(week: string): RegionsResponse {
  return {
    meta: meta(week),
    regions: REGIONS.map((r) => ({
      ...r,
      leaves: Object.entries(REGIONAL)
        .filter(([, byRegion]) => byRegion[r.slug])
        .map(([key]) => ({ key, published: !(key === 'food-cafe' && r.slug === 'mapo-gu'), weeks_measured: 14 })),
    })),
  };
}

function regionalResults(leaf: string, region: Region, week: string): QuestionResultsResponse {
  const ents = REGIONAL[leaf][region.slug];
  const slug = `${leaf}--${region.slug}`;
  const text = LEAF_Q[leaf](region.name_ko.split(' ').pop() ?? region.name_ko);
  const cells = ents.flatMap(([, eslug, total], ei) => {
    const base = Math.floor(total / MODELS.length);
    const rem = total % MODELS.length;
    return MODELS.map((m, mi) => {
      const mentions = Math.min(4, base + (mi < rem ? 1 : 0));
      return { model_id: m.model_id, trials: 4, mentions, mean_rank: mentions ? Math.round((1.2 + ei * 0.7) * 10) / 10 : null, cited: null, entity_id: `ent-${eslug}` };
    });
  });
  return {
    question: { id: `q-${slug}`, slug, text, status: 'active', replaced_by: null, region_id: region.id, intent: 'best', topic: leaf, categories: [leaf] },
    week_start: week,
    methodology_version: version(week),
    models: MODELS.map(({ effective_from: _e, ...m }) => m),
    responses: MODELS.map((m, mi) => {
      const names = ents.filter((_, ei) => (mi + ei) % 4 !== 3).map(([n]) => n);
      return {
        model_id: m.model_id,
        measured_at: `${week}T1${mi}:20:00Z`,
        week_start: week,
        route: 'direct' as const,
        search_location: null,
        response_text: answerText(names, `${slug}|${m.model_id}`),
        entities: names.map((n, i) => {
          const e = ents.find(([x]) => x === n)!;
          return { id: `ent-${e[1]}`, slug: e[1], name: n, rank: i + 1, role: 'answer' as const };
        }),
        citations: [{ url: `https://map.porta.example/place/${slug}`, domain: 'map.porta.example', title: `${region.name_ko} 장소 정보`, type: 'directory' }],
        status: 'ok' as const,
      };
    }),
    cells_4w: { from_week: addWeeks(week, -3), to_week: week, cells },
    entities: ents.map(([n, s]) => ({ id: `ent-${s}`, slug: s, name: n })),
    meta: meta(week),
  };
}

// ---------- 카테고리 목록과 실행 상태 ----------
function categoriesFor(week: string): CategoriesResponse {
  const t = tOf(week);
  const leafCats: Category[] = LEAVES.map((c) => {
    const rows = ranksAt(c, t);
    const regional = Object.keys(REGIONAL[c.key] ?? {}).length;
    return {
      ...catRef(c),
      parent_key: c.parent,
      questions: c.q,
      regional_questions: regional,
      brands: rows.length,
      leaders: rows.slice(0, 3).map((r) => ({ id: r.id, slug: r.slug, name: r.name, score: r.score })),
    };
  });
  const branchCats: Category[] = BRANCHES.map((b) => {
    const desc = LEAVES.filter((c) => c.parent === b.key || BRANCHES.some((x) => x.parent === b.key && x.key === c.parent));
    const first = desc[0];
    return {
      key: b.key, name_ko: b.name, name_en: b.nameEn, level: b.level, geo_mode: 'country', parent_key: b.parent,
      questions: desc.reduce((s, c) => s + c.q, 0),
      regional_questions: desc.reduce((s, c) => s + Object.keys(REGIONAL[c.key] ?? {}).length, 0),
      brands: desc.reduce((s, c) => s + c.brands.length, 0),
      leaders: ranksAt(first, t).slice(0, 3).map((r) => ({ id: r.id, slug: r.slug, name: r.name, score: r.score })),
    };
  });
  const all = [...branchCats, ...leafCats];
  return { meta: meta(week), total: all.length, categories: all };
}

function run(week: string, status: Run['status'], scope: Run['scope']): Run {
  const total = scope === 'national' ? 6530 : 1240;
  return {
    id: `run-${scope}-${week}`,
    week_start: week,
    scope,
    language: 'ko',
    trigger_type: 'schedule',
    status,
    questions_total: total,
    questions_completed: status === 'running' ? Math.round(total * 0.63) : total,
    started_at: `${week}T00:05:00Z`,
    completed_at: status === 'completed' ? `${addDays(week, 1)}T00:40:00Z` : null,
    routes: { batch: Math.round(total * 3.1), direct: Math.round(total * 2.4), openrouter: Math.round(total * 0.4) },
  };
}

function runsUpTo(week: string, running: string | null): RunsResponse {
  const weeks = [...REPORT_WEEKS.filter((w) => w <= week), ...(running ? [running] : [])];
  return {
    meta: { generated_at: `${addDays(week, 1)}T01:00:00Z` },
    runs: weeks
      .reverse()
      .flatMap((w) => [run(w, w === running ? 'running' : 'completed', 'national'), run(w, w === running ? 'running' : 'completed', 'regional')]),
  };
}

// ---------- 쓰기 ----------
const store = new Store(OUT);
let requests = 0;
function put<T>(week: string, relPath: string, path: string, query: Record<string, string>, body: T, fetchedAt: string): void {
  requests++;
  store.writeJson(store.weekRel(week, relPath), {
    request: { path, query: { language: 'ko', ...query } },
    fetchedAt,
    status: 200,
    etag: `"fx-${requests.toString(16)}"`,
    stale: null,
    body,
  });
}

rmSync(OUT, { recursive: true, force: true });
store.writeJson('dataset.json', { example: true, note: '가상 브랜드와 가상 숫자로 만든 예시 데이터. 응답 형태는 GenRank API v2 문서(2.11.1)를 따른다.' }, true);

for (const week of REPORT_WEEKS) {
  requests = 0;
  const at = `${addDays(week, 1)}T01:10:00Z`;
  put(week, rel.runs, '/runs', {}, runsUpTo(week, null), at);
  put(week, rel.models, '/models', {}, { meta: meta(week), models: MODELS, retired: [
    { model_id: 'google/ai-mode', name: 'Google AI Mode', provider: 'Google', retired_at: '2026-12-06' },
    { model_id: 'microsoft/copilot', name: 'Microsoft Copilot', provider: 'Microsoft', retired_at: '2026-12-06' },
  ] } satisfies ModelsResponse, at);
  put(week, rel.categories, '/categories', { limit: '1000' }, categoriesFor(week), at);
  for (const c of LEAVES) {
    const k = c.key;
    put(week, rel.rankings(k), `/categories/${k}/rankings`, { limit: '50' }, rankingsFor(c, week), at);
    put(week, rel.history(k), `/categories/${k}/history`, { weeks: '26', top: '10' }, historyFor(c, week), at);
    put(week, rel.matrix(k), `/categories/${k}/matrix`, { limit: '15' }, matrixFor(c, week), at);
    put(week, rel.citations(k), `/categories/${k}/citations`, { week, limit: '20', urls: '1' }, citationsFor(c, week), at);
    const prevWeek = addWeeks(week, -1);
    put(week, rel.citationsPrev(k), `/categories/${k}/citations`, { week: prevWeek, limit: '20', urls: '1' }, citationsFor(c, prevWeek), at);
    put(week, rel.questions(k), `/categories/${k}/questions`, { limit: '20' }, questionsFor(c, week), at);
    const nr = nationalResults(c, week);
    put(week, rel.questionResults(nr.question.slug), `/questions/${nr.question.slug}/results`, {}, nr, at);
  }
  const regions = regionsResponse(week);
  put(week, rel.regions, '/regions', {}, regions, at);
  const regionalQuestions: string[] = [];
  for (const region of regions.regions) {
    for (const leaf of region.leaves) {
      const res = regionalResults(leaf.key, region, week);
      regionalQuestions.push(res.question.slug);
      put(week, rel.questionResults(res.question.slug), `/questions/${res.question.slug}/results`, { region_id: region.id }, res, at);
    }
  }
  const manifest: Manifest = {
    week,
    status: 'complete',
    startedAt: `${addDays(week, 1)}T00:50:00Z`,
    updatedAt: at,
    finishedAt: at,
    requests,
    targets: LEAVES.map((c) => c.key),
    leaderChanges: [],
    regionalLeaves: Object.keys(REGIONAL),
    regionalQuestions,
    cardQuestions: {},
    stop: null,
    staleResponses: [],
    errors: [],
  };
  store.saveManifest(manifest);
}

store.writeJson('status.json', {
  checkedAt: '2026-12-21T00:30:00Z',
  runs: runsUpTo(LAST, '2026-12-20'),
  runsStale: null,
}, true);

console.log(`예시 데이터를 ${OUT}/에 만들었습니다: ${REPORT_WEEKS.join(', ')}`);
