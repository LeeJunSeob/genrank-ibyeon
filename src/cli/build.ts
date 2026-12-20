// 저장한 응답(또는 예시 데이터)으로 정적 사이트를 만든다.
// 예: node src/cli/build.ts --source=fixtures --theme=b --out=dist-b

import { resolve } from 'node:path';
import { config } from '../config.ts';
import { prepareSite, writeSite } from '../render/site.ts';
import type { ThemeId } from '../render/theme.ts';
import { Store } from '../store/store.ts';
import { argString, parseArgs } from '../util/args.ts';

const args = parseArgs(process.argv.slice(2));
const source = argString(args, 'source', 'data');
const theme = argString(args, 'theme', 'a') as ThemeId;
if (!['a', 'b', 'c'].includes(theme)) {
  console.error(`--theme은 a, b, c 가운데 하나입니다: ${theme}`);
  process.exit(1);
}
const defaultOut = source === 'fixtures' ? `dist-${theme}` : 'dist';
const out = resolve(argString(args, 'out', defaultOut));

const store = new Store(resolve(source));
const site = prepareSite(store, config);
const { pages } = writeSite(site, out, theme);

const latest = site.latest;
console.log(
  [
    `시안 ${theme}, 자료 ${source}${site.example ? '(예시 데이터)' : ''}`,
    `측정 주 ${site.weeks.map((w) => w.week).join(', ') || '없음'}`,
    latest ? `최신 ${latest.week}: 후보 ${latest.candidates}건, 카드 ${latest.cards.length}장` : '최신 주 없음',
    `${pages}쪽을 ${out}에 썼습니다.`,
  ].join('\n'),
);
