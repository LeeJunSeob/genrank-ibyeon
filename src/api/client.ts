import type { ApiErrorBody } from './types.ts';
import { DailyBudget, Pacer, realClock, type Clock } from './limiter.ts';

export type Query = Record<string, string | number | undefined>;

export type ApiResult<T> = {
  path: string;
  query: Record<string, string>;
  status: number;
  body: T;
  etag: string | null;
  // X-GenRank-Stale: 지수가 제때 답하지 못해 이전 응답을 보낸 경우 그 계산 시각
  stale: string | null;
  // 304로 저장된 응답을 다시 쓴 경우
  fromCache: boolean;
};

export type RequestLogEntry = {
  at: string;
  path: string;
  query: Record<string, string>;
  status: number;
  ms: number;
  code: string | null;
  rateLimit: { limit: number | null; remaining: number | null; reset: number | null };
  quota: { limit: number | null; remaining: number | null; monthLimit: number | null; monthRemaining: number | null };
  retryAfter: number | null;
  stale: string | null;
};

export type EtagCache = {
  get(key: string): { etag: string; body: unknown } | undefined;
  set(key: string, etag: string, body: unknown): void;
};

export class ApiError extends Error {
  status: number;
  code: string;
  constructor(status: number, code: string, message: string) {
    super(`${status} ${code}: ${message}`);
    this.status = status;
    this.code = code;
  }
}

// 하루 한도(서버 QUOTA_EXCEEDED 또는 이 서비스의 하루 예산)를 다 써서 멈춰야 할 때
export class QuotaStop extends Error {
  source: 'server' | 'local';
  retryAfterSec: number | null;
  constructor(source: 'server' | 'local', retryAfterSec: number | null, message: string) {
    super(message);
    this.source = source;
    this.retryAfterSec = retryAfterSec;
  }
}

export type ClientOptions = {
  apiKey: string;
  baseUrl: string;
  language: string;
  perMinute: number;
  maxRetries: number;
  timeoutMs: number;
  defaultRetryAfterSec: number;
  userAgent: string;
  budget: DailyBudget;
  fetchImpl?: typeof fetch;
  clock?: Clock;
  etags?: EtagCache;
  log?: (entry: RequestLogEntry) => void;
};

export function requestKey(path: string, query: Record<string, string>): string {
  const qs = Object.keys(query)
    .sort()
    .map((k) => `${k}=${query[k]}`)
    .join('&');
  return qs ? `${path}?${qs}` : path;
}

function headerNum(h: Headers, name: string): number | null {
  const v = h.get(name);
  if (v === null || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

export class GenRankClient {
  opts: ClientOptions;
  pacer: Pacer;
  clock: Clock;
  fetchImpl: typeof fetch;
  requests = 0;

  constructor(opts: ClientOptions) {
    if (!opts.apiKey) throw new Error('GENRANK_API_KEY가 없습니다. .env 또는 저장소 비밀값에 넣어 주십시오.');
    this.opts = opts;
    this.clock = opts.clock ?? realClock;
    this.pacer = new Pacer(opts.perMinute, this.clock);
    this.fetchImpl = opts.fetchImpl ?? fetch;
  }

  async get<T>(path: string, query: Query = {}): Promise<ApiResult<T>> {
    const q: Record<string, string> = { language: this.opts.language };
    for (const [k, v] of Object.entries(query)) if (v !== undefined) q[k] = String(v);
    const key = requestKey(path, q);
    const url = `${this.opts.baseUrl}${path}?${new URLSearchParams(q).toString()}`;
    const cached = this.opts.etags?.get(key);

    let lastError: unknown = null;
    for (let attempt = 0; attempt <= this.opts.maxRetries; attempt++) {
      if (!this.opts.budget.canSpend(1)) {
        throw new QuotaStop('local', null, `하루 예산(${this.opts.budget.limit}건)을 다 썼습니다. 다음 실행에 이어 받습니다.`);
      }
      await this.pacer.wait();

      const headers: Record<string, string> = {
        Authorization: `Bearer ${this.opts.apiKey}`,
        Accept: 'application/json',
        'User-Agent': this.opts.userAgent,
      };
      if (cached) headers['If-None-Match'] = cached.etag;

      const started = this.clock.now();
      let res: Response;
      try {
        res = await this.fetchWithTimeout(url, headers);
      } catch (err) {
        // 연결 오류와 시간 초과는 잠시 뒤 다시 시도한다.
        lastError = err;
        this.opts.budget.spend(1);
        await this.clock.sleep(1000 * 2 ** attempt);
        continue;
      }
      this.requests++;
      this.opts.budget.spend(1);

      const h = res.headers;
      const retryAfter = headerNum(h, 'Retry-After');
      const stale = h.get('X-GenRank-Stale');
      this.pacer.observe(headerNum(h, 'X-RateLimit-Remaining'), headerNum(h, 'X-RateLimit-Reset'));
      this.opts.budget.syncServer(headerNum(h, 'X-Quota-Remaining'));

      let body: unknown = null;
      let code: string | null = null;
      if (res.status !== 304) {
        const text = await res.text();
        body = text ? safeJson(text) : null;
        if (res.status >= 400 && body && typeof body === 'object' && 'code' in body) {
          code = String((body as ApiErrorBody).code);
        }
      }

      this.opts.log?.({
        at: new Date(this.clock.now()).toISOString(),
        path,
        query: q,
        status: res.status,
        ms: this.clock.now() - started,
        code,
        rateLimit: {
          limit: headerNum(h, 'X-RateLimit-Limit'),
          remaining: headerNum(h, 'X-RateLimit-Remaining'),
          reset: headerNum(h, 'X-RateLimit-Reset'),
        },
        quota: {
          limit: headerNum(h, 'X-Quota-Limit'),
          remaining: headerNum(h, 'X-Quota-Remaining'),
          monthLimit: headerNum(h, 'X-Quota-Month-Limit'),
          monthRemaining: headerNum(h, 'X-Quota-Month-Remaining'),
        },
        retryAfter,
        stale,
      });

      if (res.status === 304 && cached) {
        return { path, query: q, status: 304, body: cached.body as T, etag: cached.etag, stale: null, fromCache: true };
      }
      if (res.status === 200) {
        const etag = h.get('ETag');
        if (etag && body !== null) this.opts.etags?.set(key, etag, body);
        return { path, query: q, status: 200, body: body as T, etag, stale, fromCache: false };
      }
      if (res.status === 429) {
        if (code === 'QUOTA_EXCEEDED') {
          throw new QuotaStop('server', retryAfter, 'GenRank API 하루 또는 한 달 한도에 닿았습니다. 다음 실행에 이어 받습니다.');
        }
        await this.clock.sleep((retryAfter ?? this.opts.defaultRetryAfterSec) * 1000);
        lastError = new ApiError(429, code ?? 'RATE_LIMITED', 'per-minute limit');
        continue;
      }
      if (res.status === 503 || res.status === 500) {
        await this.clock.sleep((retryAfter ?? 2 ** attempt * 5) * 1000);
        lastError = new ApiError(res.status, code ?? 'UNAVAILABLE', 'index did not answer in time');
        continue;
      }
      const message = body && typeof body === 'object' && 'error' in body ? String((body as ApiErrorBody).error) : res.statusText;
      throw new ApiError(res.status, code ?? `HTTP_${res.status}`, message);
    }
    if (lastError instanceof ApiError) throw lastError;
    throw new ApiError(0, 'NETWORK', String(lastError));
  }

  async fetchWithTimeout(url: string, headers: Record<string, string>): Promise<Response> {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), this.opts.timeoutMs);
    try {
      return await this.fetchImpl(url, { headers, signal: ctrl.signal });
    } finally {
      clearTimeout(timer);
    }
  }
}

function safeJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return { error: text.slice(0, 200), code: 'BAD_JSON' };
  }
}
