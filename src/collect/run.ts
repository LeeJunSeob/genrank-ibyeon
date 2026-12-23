// 수집 한 번의 실행. 키가 없거나 API 오류가 나도 실패로 끝내지 않고 status.json에 이유를 남긴다.
// 그래야 다음 단계(빌드와 배포)가 마지막으로 받은 자료와 안내 문구로 화면을 만든다.

import { ApiError, GenRankClient } from '../api/client.ts';
import { DailyBudget, realClock, type Clock } from '../api/limiter.ts';
import type { Config } from '../config.ts';
import type { Status, Store } from '../store/store.ts';
import { kstDate } from '../util/week.ts';
import { collect, type CollectResult } from './collect.ts';

export type RunResult = CollectResult | { state: 'missing-key' } | { state: 'error'; message: string };

type Options = {
  apiKey: string | undefined;
  store: Store;
  cfg: Config;
  now?: () => Date;
  clock?: Clock;
  fetchImpl?: typeof fetch;
  say?: (line: string) => void;
};

export async function runCollect(o: Options): Promise<RunResult> {
  const now = o.now ?? (() => new Date());
  const say = o.say ?? (() => {});
  const record = (problem: NonNullable<Status['problem']>) => {
    const prev = o.store.status();
    o.store.writeJson('status.json', { checkedAt: now().toISOString(), runs: prev?.runs ?? null, runsStale: prev?.runsStale ?? null, problem }, true);
  };

  if (!o.apiKey) {
    record({ code: 'missing-key', message: 'GENRANK_API_KEY가 설정되지 않았습니다.' });
    say('GENRANK_API_KEY가 없어 수집하지 않았습니다. 마지막으로 받은 자료로 화면을 만듭니다.');
    return { state: 'missing-key' };
  }

  const { cfg, store } = o;
  const budget = new DailyBudget(cfg.api.dailyBudget, store.budgetState(), () => kstDate(now()), (s) => store.saveBudget(s));
  const client = new GenRankClient({
    apiKey: o.apiKey,
    baseUrl: cfg.api.baseUrl,
    language: cfg.api.language,
    perMinute: cfg.api.perMinute,
    maxRetries: cfg.api.maxRetries,
    timeoutMs: cfg.api.timeoutMs,
    defaultRetryAfterSec: cfg.api.defaultRetryAfterSec,
    userAgent: cfg.api.userAgent,
    budget,
    fetchImpl: o.fetchImpl,
    clock: o.clock,
    etags: store.etagCache(),
    log: (e) => store.appendLog(e),
  });
  try {
    const result = await collect({ client, store, cfg, now, sleep: (o.clock ?? realClock).sleep, say });
    if (result.state === 'complete' || result.state === 'partial' || (result.state === 'up-to-date' && result.requests > 0)) say(`오늘 남은 예산 ${budget.remaining()}건.`);
    return result;
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    record({ code: err instanceof ApiError ? 'api-error' : 'unexpected', message });
    say(`수집 중 오류로 멈췄습니다: ${message}`);
    return { state: 'error', message };
  }
}
