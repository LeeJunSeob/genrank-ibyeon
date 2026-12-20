import { copyFileSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildCard } from '../cards/build.ts';
import type { Config } from '../config.ts';
import { loadWeek } from '../data/load.ts';
import { buildReport, leaderChanges } from '../detect/index.ts';
import type { Store } from '../store/store.ts';
import { aboutPage, archivePage, cardPage, reportPage, type Site, type WeekBuild } from './pages.ts';
import { themeCss, type ThemeId } from './theme.ts';

const ASSET_DIR = join(dirname(fileURLToPath(import.meta.url)), 'assets');

export function prepareSite(store: Store, cfg: Config): Site {
  const weeks: WeekBuild[] = [];
  for (const week of store.weeks()) {
    const data = loadWeek(store, week);
    if (!data.categories) continue; // 첫 단계도 받지 못한 주는 건너뛴다
    const report = buildReport(data, cfg);
    weeks.push({
      week,
      data,
      cards: report.cards.map((s) => buildCard(s, data, cfg)),
      candidates: report.all.length,
      leaderChanges: leaderChanges(data),
    });
  }
  return {
    cfg,
    example: store.dataset().example,
    status: store.status(),
    weeks,
    latest: weeks[weeks.length - 1] ?? null,
    theme: 'a',
  };
}

function write(out: string, rel: string, content: string): void {
  const p = join(out, rel);
  mkdirSync(dirname(p), { recursive: true });
  writeFileSync(p, content, 'utf8');
}

export function writeSite(base: Site, out: string, theme: ThemeId): { pages: number } {
  const site: Site = { ...base, theme };
  rmSync(out, { recursive: true, force: true });
  mkdirSync(join(out, 'assets'), { recursive: true });
  write(out, 'assets/style.css', themeCss(theme));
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
