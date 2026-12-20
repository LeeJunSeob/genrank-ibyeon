// GenRank.com API v2(문서 버전 2.11.1)의 응답 형태 가운데 이 서비스가 읽는 부분.
// 필드 이름과 구조는 API 문서를 그대로 따른다.

export type Week = string; // 한국 주간이 시작하는 일요일, YYYY-MM-DD
export type GeoMode = 'city' | 'metro' | 'country';
export type SourceType =
  | 'portal'
  | 'social'
  | 'community'
  | 'directory'
  | 'shopping'
  | 'media'
  | 'reference'
  | 'public'
  | 'other';

export type Meta = { generated_at?: string; methodology_version?: string; [k: string]: unknown };

export type CategoryRef = {
  key: string;
  name_ko: string;
  name_en: string;
  level: number;
  geo_mode: GeoMode;
};

export type Leader = { id: string; slug: string; name: string; score: number };

export type Category = CategoryRef & {
  parent_key: string | null;
  questions: number;
  regional_questions: number;
  brands: number;
  leaders: Leader[];
};

export type CategoriesResponse = { meta: Meta; total: number; categories: Category[] };

export type RankingRow = {
  id: string;
  slug: string;
  name: string;
  rank: number;
  score: number;
  previous_rank: number | null;
};

export type CategoryRankingsResponse = {
  meta: Meta;
  category: CategoryRef;
  week_start: Week;
  previous_week: Week | null;
  methodology_version: string;
  total: number;
  offset: number;
  rankings: RankingRow[];
};

export type CategoryHistoryResponse = {
  meta: Meta;
  category: CategoryRef;
  weeks: { week_start: Week; methodology_version: string }[];
  entities: { id: string; slug: string; name: string; current_rank: number | null }[];
  points: { week_start: Week; entity_id: string; rank: number; score: number }[];
};

export type Surface = { model_id: string; name: string; role: 'scored' | 'observed'; weight: number };

export type MatrixRow = {
  id: string;
  slug: string;
  name: string;
  rank: number | null;
  pinned: boolean;
  cells: { model_id: string; trials: number; mentions: number }[];
  total: { trials: number; mentions: number };
};

export type CategoryMatrixResponse = {
  meta: Meta;
  category: CategoryRef;
  window: { from_week: Week; to_week: Week };
  surfaces: Surface[];
  rows: MatrixRow[];
};

export type ByModel = { model_id: string; responses: number; questions: number; answers: number };

export type CategoryCitationsResponse = {
  meta: Meta;
  category: CategoryRef;
  week_start: Week | null;
  weeks: Week[];
  answers: { model_id: string; asked: number; answers: number; cited_answers: number }[];
  types: { type: SourceType; by_model: ByModel[] }[];
  domains: {
    domain: string;
    type: SourceType;
    responses: number;
    questions: number;
    models: number;
    by_model: ByModel[];
    urls: { url: string; title: string; responses: number }[];
  }[];
};

export type CategoryQuestion = {
  id: string;
  slug: string;
  text: string;
  intent: 'best' | 'compare' | 'choose' | 'transactional';
  topic: string;
  region_id: string | null;
  status: 'active' | 'retired';
  retired_at: string | null;
  replaced_by: string | null;
  rank: {
    score: number;
    search_component: number;
    estimate_component: number;
    basis: 'none' | 'search_only' | 'estimate_only' | 'combined';
    computed_at: string;
  };
  signals: { naver_pc: number; naver_mobile: number; google: number; fetched_at: string };
  estimates: { model_id: string; rank: number }[];
  first_measured_week: Week;
  weeks_measured: number;
  gate: { published: boolean; entities: number; models_agreeing: number; weeks: number };
};

export type CategoryQuestionsResponse = {
  meta: Meta;
  category: CategoryRef & { priority?: string; t?: string };
  questions: CategoryQuestion[];
  total: number;
};

export type AnswerEntity = { id: string; slug: string; name: string; rank: number; role: 'answer' };

export type QuestionResponse = {
  model_id: string;
  measured_at: string;
  week_start: Week;
  route: 'direct' | 'openrouter' | 'batch';
  search_location: null;
  response_text: string;
  entities: AnswerEntity[];
  citations: { url: string; domain: string; title: string; type: string | null }[];
  status: 'ok' | 'empty' | 'failed';
};

export type ModelInfo = {
  model_id: string;
  name: string;
  provider: string;
  weight: number;
  web_search: boolean;
  collection: 'api' | 'serp';
};

export type Cell4w = {
  model_id: string;
  trials: number;
  mentions: number;
  mean_rank: number | null;
  cited: number | null;
  entity_id: string;
};

export type QuestionResultsResponse = {
  question: {
    id: string;
    slug: string;
    text: string;
    status: 'active' | 'retired';
    replaced_by: string | null;
    region_id: string | null;
    intent: string;
    topic: string;
    categories: string[];
  };
  week_start: Week;
  methodology_version: string;
  models: ModelInfo[];
  responses: QuestionResponse[];
  cells_4w: { from_week: Week; to_week: Week; cells: Cell4w[] };
  entities: { id: string; slug: string; name: string }[];
  meta: Meta;
};

export type ModelsResponse = {
  meta: Meta;
  models: (ModelInfo & { effective_from: string })[];
  retired: { model_id: string; name: string; provider: string; retired_at: string }[];
};

export type Region = {
  id: string;
  slug: string;
  level: 'sido' | 'sigungu' | 'district';
  parent_id: string | null;
  name_ko: string;
  name_en: string;
  aliases: string[];
  leaves: { key: string; published: boolean; weeks_measured: number }[];
};

export type RegionsResponse = { meta: Meta; regions: Region[] };

export type Run = {
  id: string;
  week_start: Week;
  scope: 'national' | 'regional';
  language: 'ko' | 'en' | null;
  trigger_type: string;
  status: 'running' | 'completed' | 'failed';
  questions_total: number;
  questions_completed: number;
  started_at: string;
  completed_at: string | null;
  routes: { batch: number; direct: number; openrouter: number };
};

export type RunsResponse = { meta: Meta; runs: Run[] };

export type ApiErrorBody = { error: string; code: string };
