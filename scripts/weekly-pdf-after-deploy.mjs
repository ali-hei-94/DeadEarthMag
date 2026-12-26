// Runs at the end of `npm run deploy`: when the current ISO week has its Saturday article (staged the night before, like the daily news),
// it builds the week's three PDFs, puts them on the host and marks the issue READY. The host sends them by itself on Sunday from
// 09:00 UTC (scripts/newsletter-tick.php), so the computer does not have to be on at the weekend.
//
//   - Nothing to do (quietly) while the week has no Saturday article yet, or when this week's PDFs are already on the host and no
//     article of the week was edited since (the marker dist-pdf/.published-<week> is newer than every article file of the week).
//   - An article edited after the PDFs were uploaded -> the PDFs are built and uploaded again at the next deploy.
//   - A problem (a missing story, a draft, Chrome missing) never fails the deploy: it is written to dist-pdf/weekly-pdf.log and printed here.
//
//   node scripts/weekly-pdf-after-deploy.mjs [--week 2026-W45] [--check]     --check only says what it would do
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isoWeekOf, mondayOf } from './weekly-pdf/load-week.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const argv = process.argv.slice(2);
const check = argv.includes('--check');
const say = (line) => console.log(`[weekly PDF] ${line}`);

let year;
let week;
if (argv.includes('--week')) {
  const m = /^(\d{4})-W(\d{2})$/.exec(argv[argv.indexOf('--week') + 1] ?? '');
  if (!m) {
    say('--week needs a value like 2026-W45');
    process.exit(0);
  }
  year = Number(m[1]);
  week = Number(m[2]);
} else {
  ({ year, week } = isoWeekOf(new Date()));
}
const name = `${year}-W${String(week).padStart(2, '0')}`;
const pad = (n) => String(n).padStart(2, '0');

// the files that make the week: five news folders (Monday to Friday) and the blog folder of the week
const monday = mondayOf(year, week);
const dirs = [0, 1, 2, 3, 4].map((i) => {
  const d = new Date(monday.getTime() + i * 86400000);
  return join(root, 'content', 'news', String(d.getUTCFullYear()), pad(d.getUTCMonth() + 1), pad(d.getUTCDate()));
});
const blogDir = [`W${pad(week)}`, pad(week), `W${week}`].map((n) => join(root, 'content', 'blog', String(year), n)).find(existsSync);
const mdIn = (dir) => (dir && existsSync(dir) ? readdirSync(dir).filter((f) => /\.(en|fa|ar)\.md$/.test(f)).map((f) => join(dir, f)) : []);

if (!mdIn(blogDir).length) {
  say(`${name}: no Saturday article yet, so no PDFs yet (they are made at the first deploy after the Saturday article is added).`);
  process.exit(0);
}

const newest = Math.max(...[...dirs, blogDir].flatMap(mdIn).map((f) => statSync(f).mtimeMs));
const marker = join(root, 'dist-pdf', `.published-${name}`);
if (existsSync(marker) && statSync(marker).mtimeMs >= newest) {
  say(`${name}: the PDFs are already on the host and no article of the week changed since. Nothing to do.`);
  process.exit(0);
}

if (check) {
  say(`${name}: would build the PDFs and upload them READY (host sends Sunday 09:00 UTC).`);
  process.exit(0);
}

say(`${name}: building the three PDFs and uploading them (the host sends them on Sunday 09:00 UTC)...`);
const r = spawnSync(process.execPath, ['scripts/weekly-pdf-run.mjs', '--publish', '--force', '--week', name], { cwd: root, stdio: 'inherit' });
if (r.status === 0) say(`${name}: done. The issue is READY on the host.`);
else say(`${name}: NOT done (a story or a language may be missing, or Chrome failed). Details: dist-pdf/weekly-pdf.log. The deploy itself was fine; run "npm run deploy" again after fixing it.`);
process.exit(0);
