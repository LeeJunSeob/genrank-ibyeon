// 매주 수집. GitHub Actions 예약 작업과 로컬에서 같은 명령을 쓴다.
// 키는 환경 변수 GENRANK_API_KEY(로컬은 .env)에서만 읽는다.
// 예: node src/cli/collect.ts --data=data

import { appendFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { runCollect } from '../collect/run.ts';
import { config, withOverrides } from '../config.ts';
import { Store } from '../store/store.ts';
import { argString, parseArgs } from '../util/args.ts';
import { loadDotenv } from '../util/env.ts';

loadDotenv();
const args = parseArgs(process.argv.slice(2));
const store = new Store(resolve(argString(args, 'data', 'data')));
const say = (line: string) => console.log(line);

const result = await runCollect({ apiKey: process.env.GENRANK_API_KEY, store, cfg: withOverrides(config, process.env), say });

const summary: Record<string, string> = {
  'no-completed-week': '새로 확정된 측정 주가 없습니다.',
  'up-to-date': '이번 확정 주는 이미 모두 받았습니다.',
  complete: '이번 확정 주 수집을 마쳤습니다.',
  partial: '이번 확정 주를 일부만 받았습니다. 다음 실행에서 이어 받습니다.',
  'missing-key': '키가 없어 수집하지 않았습니다.',
  error: '오류로 수집을 멈췄습니다. 화면에 안내 문구를 남깁니다.',
};
say(summary[result.state]);
if (result.state === 'up-to-date' && result.requests > 0) say(`빠진 자료(카드 후보의 답변 원문, 첫 주의 1위 대조용 순위표)를 ${result.requests}건 보충했습니다.`);

if (process.env.GITHUB_OUTPUT) {
  appendFileSync(process.env.GITHUB_OUTPUT, `state=${result.state}\n`);
}
