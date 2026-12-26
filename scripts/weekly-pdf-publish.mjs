/**
 * Puts the week's three PDFs on the host, where scripts/send-newsletter.php picks them up.
 *
 *   npm run pdf:publish -- --week 2026-W44            uploads en.pdf, fa.pdf, ar.pdf (nothing is sent: no READY file yet)
 *   npm run pdf:publish -- --week 2026-W44 --ready    uploads them and adds the READY file: the host's Sunday job may now send them
 *   npm run pdf:publish -- --week 2026-W44 --unready  removes READY (stops a send that has not started)
 *   add --dry-run to see what would happen without touching the host
 *
 * They go to <DEPLOY_SCRIPTS_DIR>/issues/<week>/ (the folder next to send-newsletter.php, closed to the web).
 * Reads the connection from .env.deploy, like the deploy. Refuses a week with a missing or SAMPLE PDF.
 */
import { Client } from 'basic-ftp';
import { existsSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { editionNumber } from './weekly-pdf/load-week.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const argv = process.argv.slice(2);
const flag = (n) => argv.includes(n);
const week = argv[argv.indexOf('--week') + 1];
const READY = flag('--ready');
const UNREADY = flag('--unready');
const DRY = flag('--dry-run');
const LANGS = ['en', 'fa', 'ar'];

const fail = (msg) => {
  console.error(msg);
  process.exit(1);
};
if (!/^\d{4}-W\d{2}$/.test(week ?? '')) fail('Give the week, for example: npm run pdf:publish -- --week 2026-W44');
if (READY && UNREADY) fail('Use --ready or --unready, not both.');

function readEnvFile(file) {
  const out = {};
  if (!existsSync(file)) return out;
  for (const line of readFileSync(file, 'utf8').split(/\r?\n/)) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/.exec(line);
    if (m && !line.trim().startsWith('#')) out[m[1]] = m[2].replace(/^(['"])(.*)\1$/, '$2');
  }
  return out;
}
const env = { ...readEnvFile(path.join(ROOT, '.env.deploy')), ...process.env };
const flagOn = (v, dflt) => (v === undefined || v === '' ? dflt : /^(1|true|yes|on)$/i.test(String(v)));
const scriptsDir = (env.DEPLOY_SCRIPTS_DIR || '').replace(/\/+$/, '');
if (!env.DEPLOY_HOST || !env.DEPLOY_USER || !env.DEPLOY_PASSWORD) fail('Missing DEPLOY_HOST / DEPLOY_USER / DEPLOY_PASSWORD in .env.deploy.');
if (!scriptsDir) fail('DEPLOY_SCRIPTS_DIR is not set in .env.deploy: that is the folder that holds send-newsletter.php.');

const remoteDir = `${scriptsDir}/issues/${week}`;
const files = LANGS.map((l) => ({ lang: l, local: path.join(ROOT, 'dist-pdf', `DeadEarth-Weekly-${week}-${l}.pdf`), remote: `${remoteDir}/${l}.pdf` }));

if (!UNREADY) {
  for (const f of files) {
    if (!existsSync(f.local)) fail(`Missing ${path.relative(ROOT, f.local)}. Build the week first: npm run pdf:weekly -- --week ${week}`);
    f.size = statSync(f.local).size;
    if (f.size < 20_000) fail(`${path.relative(ROOT, f.local)} is too small to be a real PDF.`);
  }
}

console.log(`Issue ${week} -> ${remoteDir}`);
if (UNREADY) console.log('  remove READY');
else {
  for (const f of files) console.log(`  ${f.lang}.pdf  (${(f.size / 1024).toFixed(0)} KB)`);
  console.log(READY ? '  add READY: the host may send this issue' : '  no READY file: nothing will be sent yet');
}
if (DRY) {
  console.log('Dry run: the host was not touched.');
  process.exit(0);
}

const client = new Client(60_000);
try {
  await client.access({
    host: env.DEPLOY_HOST,
    port: Number(env.DEPLOY_PORT || 21),
    user: env.DEPLOY_USER,
    password: env.DEPLOY_PASSWORD,
    secure: /^implicit$/i.test(env.DEPLOY_SECURE ?? '') ? 'implicit' : flagOn(env.DEPLOY_SECURE, true),
    secureOptions: { rejectUnauthorized: !flagOn(env.DEPLOY_ALLOW_BAD_CERT, false), servername: env.DEPLOY_HOST },
  });
  if (UNREADY) {
    await client.remove(`${remoteDir}/READY`, true).catch(() => {});
    console.log('READY removed (if it was there).');
  } else {
    await client.ensureDir(remoteDir);
    // a new upload of the same week must not be sent half-way: READY is removed first, the PDFs are replaced, READY comes back last
    await client.remove(`${remoteDir}/READY`, true).catch(() => {});
    for (const f of files) {
      const tmp = `${f.remote}.tmp`;
      await client.uploadFrom(f.local, tmp);
      const got = await client.size(tmp).catch(() => -1);
      if (got !== f.size) throw new Error(`${f.lang}.pdf: size mismatch after upload (${got} on the host, ${f.size} here)`);
      await client.remove(f.remote, true).catch(() => {});
      await client.rename(tmp, f.remote);
      console.log(`uploaded ${f.lang}.pdf`);
    }
    // the number of the edition (Week 1, 2, ...): the sender names the attached files with it
    const number = editionNumber(Number(week.slice(0, 4)), Number(week.slice(6)));
    await client.uploadFrom(Readable.from([Buffer.from(String(number))]), `${remoteDir}/NUMBER`);
    console.log(`edition number ${number} written.`);
    if (READY) {
      await client.uploadFrom(Readable.from([Buffer.from('ready\n')]), `${remoteDir}/READY`);
      console.log('READY added.');
    }
  }
} catch (e) {
  fail(`Failed: ${e?.message ?? e}`);
} finally {
  client.close();
}
