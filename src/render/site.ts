import { copyFileSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildCard } from '../cards/build.ts';
import type { Config } from '../config.ts';
import { loadWeek, type WeekData } from '../data/load.ts';
import { buildReport } from '../detect/index.ts';
import { backingReport, closeRaces } from '../detect/backing.ts';
import { leaderBoard } from '../detect/leaders.ts';
import { uniqueCardIds } from '../detect/score.ts';
import type { Store } from '../store/store.ts';
import { aboutPage, archivePage, cardPage, reportPage, type Site, type WeekBuild } from './pages.ts';
import { siteCss } from './style.ts';

const ASSET_DIR = join(dirname(fileURLToPath(import.meta.url)), 'assets');

// 한 주의 자료로 리포트(카드)를 만든다.
export function buildWeek(data: WeekData, cfg: Config): WeekBuild {
  const report = buildReport(data, cfg);
  const leaders = leaderBoard(data);
  const ids = uniqueCardIds(report.cards.map((s) => s.anomaly));
  return {
    week: data.week,
    data,
    cards: report.cards.map((s, i) => ({ ...buildCard(s, data, cfg), id: ids[i] })),
    candidates: report.all.length,
    eligible: report.eligible.length,
    leaders,
    backing: backingReport(data, leaders, cfg.site.surfaceLabels),
    watch: closeRaces(data, leaders, cfg.watch.maxGap, cfg.watch.limit),
  };
}

// 저장소의 모든 측정 주로 사이트 자료를 만든다. 저장소가 비었거나 없으면 주 목록이 빈 사이트가 된다.
export function prepareSite(store: Store, cfg: Config): Site {
  const weeks = store
    .weeks()
    .map((week) => loadWeek(store, week))
    .filter((data) => data.categories !== null) // 첫 단계도 받지 못한 주는 건너뛴다
    .map((data) => buildWeek(data, cfg));
  return {
    cfg,
    example: store.dataset().example,
    status: store.status(),
    weeks,
    latest: weeks[weeks.length - 1] ?? null,
  };
}

function write(out: string, rel: string, content: string): void {
  const p = join(out, rel);
  mkdirSync(dirname(p), { recursive: true });
  writeFileSync(p, content, 'utf8');
}

export function writeSite(site: Site, out: string): { pages: number } {
  rmSync(out, { recursive: true, force: true });
  mkdirSync(join(out, 'assets'), { recursive: true });
  write(out, 'assets/style.css', siteCss());
  copyFileSync(join(ASSET_DIR, 'app.js'), join(out, 'assets', 'app.js'));
  write(out, '.nojekyll', '');

  let pages = 0;
  write(out, 'index.html', reportPage(site, site.latest, { root: '', isIndex: true }));
  write(out, 'archive.html', archivePage(site));
  write(out, 'about.html', aboutPage(site));
  pages += 3;
  for (const wb of site.weeks) {
    write(out, `weeks/${wb.week}/index.html`, reportPage(site, wb, { root: '../../', isIndex: false }));
    pages++;
    for (const card of wb.cards) {
      write(out, `weeks/${wb.week}/cards/${card.id}.html`, cardPage(site, card));
      pages++;
    }
  }
  return { pages };
}
