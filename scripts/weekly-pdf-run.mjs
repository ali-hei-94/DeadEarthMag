// Automatic run of the weekly PDF build.
// It builds the three PDFs for the ISO week that the most recent Saturday 17:00 UTC belongs to, so a run that
// starts late (for example on Sunday morning) still builds the week that just ended, not the new one.
//
//   node scripts/weekly-pdf-run.mjs             build only
//   node scripts/weekly-pdf-run.mjs --publish   build, then upload the PDFs to the host and mark the issue READY
//                                               (the host cron sends it on Sunday 09:00 UTC). This is what the Windows task runs.
//   add --force to build and publish again although this week was already published
//
// With --publish a week that was published once is skipped (dist-pdf/.published-<week>), so the Windows task can
// repeat every hour on Saturday night until the build works, and then stops by itself.
// Everything is written to dist-pdf/weekly-pdf.log. Other arguments are passed on to scripts/weekly-pdf.mjs.
// Exit code 0 = done (or already done); 1 = the week is not ready or the build / upload failed (see the log).
import { spawnSync } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isoWeekOf } from './weekly-pdf/load-week.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const logFile = join(root, 'dist-pdf', 'weekly-pdf.log');
mkdirSync(dirname(logFile), { recursive: true });
const log = (line) => appendFileSync(logFile, `${new Date().toISOString()}  ${line}\n`);

/** The latest Saturday 17:00 UTC (20:00 in Turkey) that is not in the future. */
function lastSaturdayRun(now) {
  const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 17, 0, 0));
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 1) % 7));
  if (d > now) d.setUTCDate(d.getUTCDate() - 7);
  return d;
}

const argv = process.argv.slice(2);
const publish = argv.includes('--publish');
const force = argv.includes('--force');
const extra = argv.filter((a) => a !== '--publish' && a !== '--force');

let week;
if (extra.includes('--week')) week = extra[extra.indexOf('--week') + 1];
else {
  const { year, week: w } = isoWeekOf(lastSaturdayRun(new Date()));
  week = `${year}-W${String(w).padStart(2, '0')}`;
  extra.push('--week', week);
}

const marker = join(root, 'dist-pdf', `.published-${week}`);
if (publish && !force && existsSync(marker)) {
  log(`skip: ${week} was already published`);
  process.exit(0);
}

const run = (script, args) => {
  log(`start: node ${script} ${args.join(' ')}`);
  const r = spawnSync(process.execPath, [script, ...args], { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  for (const line of `${r.stdout ?? ''}${r.stderr ?? ''}`.split(/\r?\n/).filter(Boolean)) log(`  ${line}`);
  return r.status === 0;
};

if (!run('scripts/weekly-pdf.mjs', extra)) {
  log('FAILED: the PDFs were not built');
  process.exit(1);
}
log('done: all PDFs built');
if (!publish) process.exit(0);

if (!run('scripts/weekly-pdf-publish.mjs', ['--week', week, '--ready'])) {
  log('FAILED: the upload did not finish (it is tried again at the next run)');
  process.exit(1);
}
writeFileSync(marker, new Date().toISOString());
log(`done: ${week} is on the host and READY, the host sends it on Sunday 09:00 UTC`);
