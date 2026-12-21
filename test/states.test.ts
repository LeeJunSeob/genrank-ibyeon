// 빈 상태 점검: 수집분 없음, 일부 수집, 카드 0장, 키 없음, API 오류에서 빌드와 수집이 실패하지 않고 안내 문구가 나오는지 본다.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { config } from '../src/config.ts';
import { runCollect } from '../src/collect/run.ts';
import { reportPage } from '../src/render/pages.ts';
import { applyScenario, SCENARIOS, type Scenario } from '../src/render/scenario.ts';
import { prepareSite, writeSite } from '../src/render/site.ts';
import { Store } from '../src/store/store.ts';

const base = prepareSite(new Store('fixtures'), config);
const index = (scenario: Scenario) => reportPage(applyScenario(base, scenario, config), applyScenario(base, scenario, config).latest, { root: '', isIndex: true });

test('수집분이 전혀 없는 저장소(첫 배포, 캐시 없음)로도 빌드가 끝나고 안내가 나온다', () => {
  for (const source of ['empty', 'missing']) {
    const dir = mkdtempSync(join(tmpdir(), 'genrank-empty-'));
    const out = mkdtempSync(join(tmpdir(), 'genrank-out-'));
    const site = prepareSite(new Store(source === 'empty' ? dir : join(dir, 'no-such-dir')), config);
    assert.equal(site.latest, null);
    writeSite(site, out);
    const html = readFileSync(join(out, 'index.html'), 'utf8');
    assert.ok(html.includes('아직 확정된 측정 주의 자료가 없습니다'));
    assert.ok(readFileSync(join(out, 'archive.html'), 'utf8').includes('아직 만든 리포트가 없습니다'));
    assert.ok(readFileSync(join(out, 'about.html'), 'utf8').includes('출처: GenRank.com'));
    rmSync(dir, { recursive: true, force: true });
    rmSync(out, { recursive: true, force: true });
  }
});

test('시나리오 nodata: 데이터 없음 안내와 측정 상태를 보인다', () => {
  const html = index('nodata');
  assert.ok(html.includes('아직 확정된 측정 주의 자료가 없습니다'));
  assert.ok(html.includes('측정 진행 중'));
});

test('시나리오 partial: 받은 만큼으로 카드를 만들고 일부 수집을 알린다', () => {
  const site = applyScenario(base, 'partial', config);
  assert.ok(site.latest!.cards.length < base.latest!.cards.length);
  const html = index('partial');
  assert.match(html, /일부만 수집\(11\/22\)/);
  assert.ok(html.includes('남은 카테고리는 다음 실행에서 이어 받고'));
});

test('시나리오 nocards: 카드 0장 안내를 보이고 필터를 두지 않는다', () => {
  const html = index('nocards');
  assert.ok(html.includes('이번 주에는 기준을 넘은 이변이 없습니다'));
  assert.ok(!html.includes('class="filters"'));
});

test('시나리오 nokey: 키가 없어 새 자료를 받지 못했다고 알리고 마지막 자료를 보인다', () => {
  const html = index('nokey');
  assert.ok(html.includes('수집 키 없음'));
  assert.ok(html.includes('GenRank API 키가 설정되지 않아 새 자료를 받지 못했습니다'));
  assert.ok(html.includes('<li class="card"'));
});

test('시나리오 이름은 빌드 옵션 설명과 같다', () => {
  assert.deepEqual(Object.keys(SCENARIOS).sort(), ['nocards', 'nodata', 'nokey', 'partial']);
});

test('키가 비면 수집은 실패하지 않고 status.json에 이유를 남긴다', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'genrank-nokey-'));
  const store = new Store(dir);
  const r = await runCollect({ apiKey: '', store, cfg: config });
  assert.equal(r.state, 'missing-key');
  assert.equal(store.status()?.problem?.code, 'missing-key');
  const site = prepareSite(store, config);
  const html = reportPage(site, site.latest, { root: '', isIndex: true });
  assert.ok(html.includes('아직 확정된 측정 주의 자료가 없습니다'));
  assert.ok(html.includes('API 키가 설정되지 않아'));
  rmSync(dir, { recursive: true, force: true });
});

test('API가 401로 거부하면 수집은 오류를 기록하고 끝난다', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'genrank-401-'));
  const store = new Store(dir);
  const fetchImpl = (async () =>
    new Response(JSON.stringify({ error: 'unknown key', code: 'UNAUTHORIZED' }), { status: 401 })) as unknown as typeof fetch;
  const r = await runCollect({ apiKey: 'bad', store, cfg: config, fetchImpl, clock: { now: () => 0, sleep: async () => {} } });
  assert.equal(r.state, 'error');
  assert.equal(store.status()?.problem?.code, 'api-error');
  rmSync(dir, { recursive: true, force: true });
});
