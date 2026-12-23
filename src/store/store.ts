import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync, appendFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import type { ApiResult, EtagCache, RequestLogEntry } from '../api/client.ts';
import type { RunsResponse, Week } from '../api/types.ts';
import type { BudgetState } from '../api/limiter.ts';

// 응답 하나를 저장하는 봉투. 본문은 API 응답 그대로 둔다.
export type Stored<T> = {
  request: { path: string; query: Record<string, string> };
  fetchedAt: string;
  status: number;
  etag: string | null;
  stale: string | null;
  body: T;
};

export type Manifest = {
  week: Week;
  status: 'collecting' | 'partial' | 'complete';
  startedAt: string;
  updatedAt: string;
  finishedAt: string | null;
  requests: number;
  targets: string[];
  leaderChanges: string[];
  regionalLeaves: string[];
  regionalQuestions: string[];
  cardQuestions: Record<string, string>;
  stop: null | { reason: string; at: string; retryAfterSec: number | null };
  staleResponses: string[];
  errors: { rel: string; code: string; message: string }[];
};

// 최근 수집 확인 결과. 수집을 못 한 실행도 problem에 이유를 남겨 화면에 알린다.
export type Status = {
  checkedAt: string;
  runs: RunsResponse | null;
  runsStale: string | null;
  problem: null | { code: 'missing-key' | 'api-error' | 'unexpected'; message: string };
};

export type DatasetInfo = { example: boolean; note?: string };

export class Store {
  root: string;

  constructor(root: string) {
    this.root = root;
  }

  file(...parts: string[]): string {
    return join(this.root, ...parts);
  }

  readJson<T>(rel: string): T | null {
    const p = this.file(rel);
    if (!existsSync(p)) return null;
    return JSON.parse(readFileSync(p, 'utf8')) as T;
  }

  // 응답 본문은 한 줄로, 사람이 열어 볼 기록 파일(manifest, status)은 들여 써서 저장한다.
  writeJson(rel: string, value: unknown, pretty = false): void {
    const p = this.file(rel);
    mkdirSync(dirname(p), { recursive: true });
    writeFileSync(p, JSON.stringify(value, null, pretty ? 1 : undefined) + '\n', 'utf8');
  }

  weekRel(week: Week, rel: string): string {
    return join('weeks', week, rel);
  }

  has(week: Week, rel: string): boolean {
    return existsSync(this.file(this.weekRel(week, rel)));
  }

  read<T>(week: Week, rel: string): Stored<T> | null {
    return this.readJson<Stored<T>>(this.weekRel(week, rel));
  }

  body<T>(week: Week, rel: string): T | null {
    return this.read<T>(week, rel)?.body ?? null;
  }

  save<T>(week: Week, rel: string, result: ApiResult<T>, fetchedAt: string): Stored<T> {
    const stored: Stored<T> = {
      request: { path: result.path, query: result.query },
      fetchedAt,
      status: result.status,
      etag: result.etag,
      stale: result.stale,
      body: result.body,
    };
    this.writeJson(this.weekRel(week, rel), stored);
    return stored;
  }

  weeks(): Week[] {
    const dir = this.file('weeks');
    if (!existsSync(dir)) return [];
    return readdirSync(dir)
      .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d))
      .sort();
  }

  manifest(week: Week): Manifest | null {
    return this.readJson<Manifest>(this.weekRel(week, 'manifest.json'));
  }

  saveManifest(m: Manifest): void {
    this.writeJson(this.weekRel(m.week, 'manifest.json'), m, true);
  }

  status(): Status | null {
    return this.readJson<Status>('status.json');
  }

  dataset(): DatasetInfo {
    return this.readJson<DatasetInfo>('dataset.json') ?? { example: false };
  }

  budgetState(): BudgetState | null {
    return this.readJson<BudgetState>('budget.json');
  }

  saveBudget(s: BudgetState): void {
    this.writeJson('budget.json', s, true);
  }

  appendLog(entry: RequestLogEntry): void {
    const p = this.file('log', `requests-${entry.at.slice(0, 10)}.jsonl`);
    mkdirSync(dirname(p), { recursive: true });
    appendFileSync(p, JSON.stringify(entry) + '\n', 'utf8');
  }

  // ETag와 마지막 본문을 요청 키별로 보관해 304 응답 때 다시 쓴다.
  etagCache(): EtagCache {
    const indexRel = join('cache', 'etags.json');
    const index = this.readJson<Record<string, { etag: string; file: string }>>(indexRel) ?? {};
    return {
      get: (key) => {
        const hit = index[key];
        if (!hit) return undefined;
        const body = this.readJson<unknown>(hit.file);
        return body === null ? undefined : { etag: hit.etag, body };
      },
      set: (key, etag, body) => {
        const file = join('cache', 'bodies', `${hashKey(key)}.json`);
        this.writeJson(file, body);
        index[key] = { etag, file };
        this.writeJson(indexRel, index);
      },
    };
  }
}

// 파일 이름용 짧은 해시(FNV-1a 32비트 두 번)
export function hashKey(key: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < key.length; i++) {
    const c = key.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ c, 0x811c9dc5) >>> 0;
  }
  return h1.toString(16).padStart(8, '0') + h2.toString(16).padStart(8, '0');
}

// 저장 위치 규칙. 수집기와 화면 빌드가 같은 이름을 쓴다.
export const rel = {
  runs: 'runs.json',
  models: 'models.json',
  categories: 'categories.json',
  regions: 'regions.json',
  rankings: (key: string) => join('categories', key, 'rankings.json'),
  // 세부 대상이 아닌 카테고리의 1위 대조용 순위표
  leaderTable: (key: string) => join('leaders', `${key}.json`),
  history: (key: string) => join('categories', key, 'history.json'),
  matrix: (key: string) => join('categories', key, 'matrix.json'),
  citations: (key: string) => join('categories', key, 'citations.json'),
  citationsPrev: (key: string) => join('categories', key, 'citations-prev.json'),
  questions: (key: string) => join('categories', key, 'questions.json'),
  questionResults: (slug: string) => join('questions', `${slug}.json`),
};
