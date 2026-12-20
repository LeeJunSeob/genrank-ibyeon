// 매주 수집. GitHub Actions 예약 작업과 로컬에서 같은 명령을 쓴다.
// 키는 환경 변수 GENRANK_API_KEY(로컬은 .env)에서만 읽는다.
// 예: node src/cli/collect.ts --data=data

import { appendFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { GenRankClient } from '../api/client.ts';
import { DailyBudget, realClock } from '../api/limiter.ts';
import { collect } from '../collect/collect.ts';
import { config, withOverrides } from '../config.ts';
import { Store } from '../store/store.ts';
import { argString, parseArgs } from '../util/args.ts';
import { loadDotenv } from '../util/env.ts';
import { kstDate } from '../util/week.ts';

loadDotenv();
const args = parseArgs(process.argv.slice(2));
const cfg = withOverrides(config, process.env);
const store = new Store(resolve(argString(args, 'data', 'data')));

const budget = new DailyBudget(cfg.api.dailyBudget, store.budgetState(), () => kstDate(new Date()), (s) => store.saveBudget(s));
const client = new GenRankClient({
  apiKey: process.env.GENRANK_API_KEY ?? '',
  baseUrl: cfg.api.baseUrl,
  language: cfg.api.language,
  perMinute: cfg.api.perMinute,
  maxRetries: cfg.api.maxRetries,
  timeoutMs: cfg.api.timeoutMs,
  defaultRetryAfterSec: cfg.api.defaultRetryAfterSec,
  userAgent: cfg.api.userAgent,
  budget,
  etags: store.etagCache(),
  log: (e) => store.appendLog(e),
});

const say = (line: string) => console.log(line);
const result = await collect({ client, store, cfg, now: () => new Date(), sleep: realClock.sleep, say });

const summary =
  result.state === 'no-completed-week'
    ? '새로 확정된 측정 주가 없습니다.'
    : result.state === 'up-to-date'
      ? `${result.week} 주는 이미 모두 받았습니다.`
      : `${result.week} 주 수집 ${result.state === 'complete' ? '완료' : '일부 완료'}: 이번 실행 요청 ${result.requests}건, 오늘 남은 예산 ${budget.remaining()}건.`;
say(summary);

if (process.env.GITHUB_OUTPUT) {
  appendFileSync(process.env.GITHUB_OUTPUT, `state=${result.state}\n`);
}
