import type {
  CategoriesResponse,
  Category,
  CategoryCitationsResponse,
  CategoryHistoryResponse,
  CategoryMatrixResponse,
  CategoryQuestionsResponse,
  CategoryRankingsResponse,
  ModelsResponse,
  QuestionResultsResponse,
  RegionsResponse,
  RunsResponse,
  Week,
} from '../api/types.ts';
import { rel, type Manifest, type Store } from '../store/store.ts';
import { addWeeks } from '../util/week.ts';

export type CategoryData = {
  rankings: CategoryRankingsResponse | null;
  history: CategoryHistoryResponse | null;
  matrix: CategoryMatrixResponse | null;
  citations: CategoryCitationsResponse | null;
  citationsPrev: CategoryCitationsResponse | null;
  questions: CategoryQuestionsResponse | null;
};

export type WeekData = {
  week: Week;
  manifest: Manifest | null;
  runs: RunsResponse | null;
  models: ModelsResponse | null;
  categories: CategoriesResponse | null;
  prevCategories: CategoriesResponse | null;
  regions: RegionsResponse | null;
  byKey: Map<string, Category>;
  category: (key: string) => CategoryData;
  question: (slug: string) => QuestionResultsResponse | null;
  // 1위 대조에 쓰는 순위표. 세부 대상은 받아 둔 순위표를, 나머지는 대조용으로 받은 순위표를 쓴다.
  leaderTable: (key: string) => CategoryRankingsResponse | null;
  // X-GenRank-Stale이 붙어 온 응답의 저장 위치
  stale: string[];
};

export function loadWeek(store: Store, week: Week): WeekData {
  const manifest = store.manifest(week);
  const categories = store.body<CategoriesResponse>(week, rel.categories);
  const byKey = new Map<string, Category>();
  for (const c of categories?.categories ?? []) byKey.set(c.key, c);

  const catCache = new Map<string, CategoryData>();
  const qCache = new Map<string, QuestionResultsResponse | null>();
  const stale = new Set<string>(manifest?.staleResponses ?? []);

  const track = <T>(r: string): T | null => {
    const s = store.read<T>(week, r);
    if (s?.stale) stale.add(r);
    return s?.body ?? null;
  };

  return {
    week,
    manifest,
    runs: track<RunsResponse>(rel.runs),
    models: track<ModelsResponse>(rel.models),
    categories,
    prevCategories: store.body<CategoriesResponse>(addWeeks(week, -1), rel.categories),
    regions: track<RegionsResponse>(rel.regions),
    byKey,
    category: (key) => {
      let d = catCache.get(key);
      if (!d) {
        d = {
          rankings: track(rel.rankings(key)),
          history: track(rel.history(key)),
          matrix: track(rel.matrix(key)),
          citations: track(rel.citations(key)),
          citationsPrev: track(rel.citationsPrev(key)),
          questions: track(rel.questions(key)),
        };
        catCache.set(key, d);
      }
      return d;
    },
    leaderTable: (key) => store.body<CategoryRankingsResponse>(week, rel.rankings(key)) ?? store.body<CategoryRankingsResponse>(week, rel.leaderTable(key)),
    question: (slug) => {
      if (!qCache.has(slug)) qCache.set(slug, track<QuestionResultsResponse>(rel.questionResults(slug)));
      return qCache.get(slug) ?? null;
    },
    get stale() {
      return [...stale];
    },
  };
}

// 세부 자료가 있는 카테고리 키. 수집 기록이 있으면 그 목록을, 없으면 rankings가 있는 카테고리를 쓴다.
export function detailedKeys(data: WeekData): string[] {
  const keys = data.manifest?.targets?.length ? data.manifest.targets : [...data.byKey.keys()];
  return keys.filter((k) => data.category(k).rankings !== null);
}
