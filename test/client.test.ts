import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GenRankClient, QuotaStop, ApiError, requestKey, type RequestLogEntry } from '../src/api/client.ts';
import { DailyBudget, Pacer, type Clock } from '../src/api/limiter.ts';

function fakeClock(): Clock & { slept: number[]; t: number } {
  const c = {
    t: 1_000_000,
    slept: [] as number[],
    now: () => c.t,
    sleep: async (ms: number) => {
      c.slept.push(ms);
      c.t += ms;
    },
  };
  return c;
}

type Reply = { status: number; body?: unknown; headers?: Record<string, string> };

function fakeFetch(replies: Reply[], seen: { url: string; headers: Record<string, string> }[]): typeof fetch {
  return (async (url: string, init: { headers: Record<string, string> }) => {
    seen.push({ url, headers: init.headers });
    const r = replies.shift();
    if (!r) throw new Error('no more replies');
    const body = r.status === 304 || r.body === undefined ? null : JSON.stringify(r.body);
    return new Response(body, { status: r.status, headers: r.headers ?? {} });
  }) as unknown as typeof fetch;
}

function makeClient(replies: Reply[], extra: { budget?: number; etags?: Map<string, { etag: string; body: unknown }> } = {}) {
  const clock = fakeClock();
  const seen: { url: string; headers: Record<string, string> }[] = [];
  const logs: RequestLogEntry[] = [];
  const etags = extra.etags ?? new Map();
  const client = new GenRankClient({
    apiKey: 'test-key',
    baseUrl: 'https://example.test/api/v2',
    language: 'ko',
    perMinute: 18,
    maxRetries: 3,
    timeoutMs: 1000,
    defaultRetryAfterSec: 60,
    userAgent: 'test',
    budget: new DailyBudget(extra.budget ?? 900, null, () => '2026-12-21'),
    fetchImpl: fakeFetch(replies, seen),
    clock,
    etags: { get: (k) => etags.get(k), set: (k, etag, body) => etags.set(k, { etag, body }) },
    log: (e) => logs.push(e),
  });
  return { client, clock, seen, logs, etags };
}

test('Bearer 인증과 language=ko를 붙여 요청한다', async () => {
  const { client, seen } = makeClient([{ status: 200, body: { ok: true }, headers: { ETag: '"a"' } }]);
  const r = await client.get<{ ok: boolean }>('/runs');
  assert.equal(r.body.ok, true);
  assert.equal(seen[0].headers.Authorization, 'Bearer test-key');
  assert.match(seen[0].url, /\/runs\?language=ko$/);
});

test('429 RATE_LIMITED는 Retry-After만큼 기다린 뒤 다시 시도한다', async () => {
  const { client, clock } = makeClient([
    { status: 429, body: { error: 'slow down', code: 'RATE_LIMITED' }, headers: { 'Retry-After': '7' } },
    { status: 200, body: { ok: 1 } },
  ]);
  const r = await client.get('/models');
  assert.equal(r.status, 200);
  assert.ok(clock.slept.includes(7000));
});

test('429 QUOTA_EXCEEDED면 다시 시도하지 않고 멈춘다', async () => {
  const { client, seen } = makeClient([
    { status: 429, body: { error: 'quota', code: 'QUOTA_EXCEEDED' }, headers: { 'Retry-After': '3600' } },
  ]);
  await assert.rejects(client.get('/categories'), (err: unknown) => {
    assert.ok(err instanceof QuotaStop);
    assert.equal(err.source, 'server');
    assert.equal(err.retryAfterSec, 3600);
    return true;
  });
  assert.equal(seen.length, 1);
});

test('하루 예산을 넘기면 요청을 보내지 않고 멈춘다', async () => {
  const { client, seen } = makeClient([{ status: 200, body: {} }, { status: 200, body: {} }], { budget: 1 });
  await client.get('/runs');
  await assert.rejects(client.get('/models'), (err: unknown) => err instanceof QuotaStop && err.source === 'local');
  assert.equal(seen.length, 1);
});

test('X-Quota-Remaining이 바닥이면 서버 쪽 남은 건수를 따른다', async () => {
  const { client } = makeClient([{ status: 200, body: {}, headers: { 'X-Quota-Remaining': '0' } }]);
  await client.get('/runs');
  await assert.rejects(client.get('/models'), (err: unknown) => err instanceof QuotaStop);
});

test('ETag가 있으면 If-None-Match를 보내고 304면 저장된 본문을 쓴다', async () => {
  const etags = new Map([[requestKey('/models', { language: 'ko' }), { etag: '"m1"', body: { models: [1] } }]]);
  const { client, seen } = makeClient([{ status: 304 }], { etags });
  const r = await client.get<{ models: number[] }>('/models');
  assert.equal(seen[0].headers['If-None-Match'], '"m1"');
  assert.equal(r.fromCache, true);
  assert.deepEqual(r.body.models, [1]);
});

test('503은 Retry-After 뒤 다시 시도하고, X-GenRank-Stale은 결과에 남긴다', async () => {
  const { client, clock } = makeClient([
    { status: 503, body: { error: 'busy', code: 'UNAVAILABLE' }, headers: { 'Retry-After': '2' } },
    { status: 200, body: { runs: [] }, headers: { 'X-GenRank-Stale': '2026-12-20T03:00:00Z' } },
  ]);
  const r = await client.get('/runs');
  assert.ok(clock.slept.includes(2000));
  assert.equal(r.stale, '2026-12-20T03:00:00Z');
});

test('X-RateLimit-*와 X-Quota-* 헤더를 기록한다', async () => {
  const { client, logs } = makeClient([
    {
      status: 200,
      body: {},
      headers: {
        'X-RateLimit-Limit': '20',
        'X-RateLimit-Remaining': '19',
        'X-RateLimit-Reset': '1767000000',
        'X-Quota-Limit': '1000',
        'X-Quota-Remaining': '998',
        'X-Quota-Month-Limit': '10000',
        'X-Quota-Month-Remaining': '9000',
      },
    },
  ]);
  await client.get('/runs');
  assert.equal(logs[0].rateLimit.limit, 20);
  assert.equal(logs[0].quota.remaining, 998);
  assert.equal(logs[0].quota.monthRemaining, 9000);
});

test('404 같은 오류는 코드와 함께 바로 알린다', async () => {
  const { client } = makeClient([{ status: 404, body: { error: 'no such category', code: 'NOT_FOUND' } }]);
  await assert.rejects(client.get('/categories/x/rankings'), (err: unknown) => err instanceof ApiError && err.code === 'NOT_FOUND');
});

test('조절기는 분당 한도에 맞춰 요청 사이를 벌린다', async () => {
  const clock = fakeClock();
  const pacer = new Pacer(18, clock);
  await pacer.wait();
  await pacer.wait();
  await pacer.wait();
  assert.deepEqual(clock.slept, [3334, 3334]);
});

test('하루 예산은 KST 날짜가 바뀌면 새로 센다', () => {
  let day = '2026-12-21';
  const b = new DailyBudget(2, { date: '2026-12-21', used: 2 }, () => day);
  assert.equal(b.canSpend(1), false);
  day = '2026-12-22';
  assert.equal(b.canSpend(1), true);
});
