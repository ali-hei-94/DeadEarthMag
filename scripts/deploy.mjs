/**
 * Deploy: puts the built site on the host by FTP and uploads ONLY what changed since the last deploy.
 *
 *   npm run deploy         builds the site, then uploads the changes (one deploy at a time: a second one waits, see .release-cache/deploy.lock)
 *   npm run deploy:dry     builds, then lists what would be uploaded / removed (changes nothing on the host)
 *   npm run deploy:check   tests the connection and the folder on the host (changes nothing)
 *   npm run deploy:only    uploads the existing dist/ without building first
 *   add --force            uploads everything again (ignores what the host already has)
 *   add --no-schedule      skips the staging of scheduled articles (below)
 *
 * Scheduled articles: an article whose publishAt is in the future is not in the live site. After the live upload, the deploy
 * builds the site once for every such time ("as it will look then", DEADEARTH_NOW), and uploads only the files that would
 * change into <DEPLOY_SCRIPTS_DIR>/releases/<id>/. scripts/publish-releases.php (a cron job on the host, every 10 minutes)
 * puts them on the site when the time comes, so nobody has to deploy at that moment and no computer has to be on.
 *   --test-release=<ISO time>   stages a harmless test file (release-test.txt) for that time, to test the host's cron job
 *
 * How it knows what changed: every upload is recorded (path + SHA-256 of the file) in `.deploy-manifest.json` in the
 * site folder on the host. Next time, files with the same fingerprint are skipped; changed and new files are uploaded;
 * files that were uploaded before and no longer exist are removed. Files the deploy never uploaded (private folders,
 * host files, cgi-bin) are never touched.
 *
 * Safety:
 *  - each file is uploaded under a temporary name and then renamed, so visitors never get a half-written file;
 *  - pictures, scripts and styles go first, the pages after them, `.htaccess` and `index.php` last;
 *  - after the upload the site is opened (home page, a language page, the sitemap). If the new .htaccess makes the site
 *    answer with a server error (5xx), the previous .htaccess is put back automatically.
 *
 * The connection details live in `.env.deploy` (never in the project's git, never in a chat); see `.env.deploy.example`.
 */
import { Client } from 'basic-ftp';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { createReadStream, existsSync, readFileSync, readdirSync, statSync, writeFileSync, mkdirSync, rmSync, unlinkSync } from 'node:fs';
import YAML from 'yaml';
import { Readable, Writable } from 'node:stream';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = process.env.DEPLOY_PROJECT_DIR ? path.resolve(process.env.DEPLOY_PROJECT_DIR) : path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'); // (the variable is for tests)
const args = new Set(process.argv.slice(2));
const DRY = args.has('--dry-run');
const CHECK = args.has('--check');
const FORCE = args.has('--force');
const NO_SCHEDULE = args.has('--no-schedule');
const TEST_RELEASE = (process.argv.slice(2).find((a) => a.startsWith('--test-release=')) || '').slice('--test-release='.length);
const MANIFEST = '.deploy-manifest.json';

// ---------------------------------------------------------------- settings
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
const flag = (v, dflt) => (v === undefined || v === '' ? dflt : /^(1|true|yes|on)$/i.test(String(v)));

const cfg = {
  host: env.DEPLOY_HOST,
  port: Number(env.DEPLOY_PORT || 21),
  user: env.DEPLOY_USER,
  password: env.DEPLOY_PASSWORD,
  // true = FTP with TLS (FTPS, recommended), "implicit" = FTPS on port 990, false = plain FTP (password in the clear!)
  secure: /^implicit$/i.test(env.DEPLOY_SECURE ?? '') ? 'implicit' : flag(env.DEPLOY_SECURE, true),
  allowBadCert: flag(env.DEPLOY_ALLOW_BAD_CERT, false),
  // the site folder on the host; "/" means the FTP account already lands inside the site folder (kept as an empty prefix)
  rootGiven: Boolean(env.DEPLOY_ROOT),
  root: (env.DEPLOY_ROOT || '').replace(/\/+$/, ''),
  scriptsDir: (env.DEPLOY_SCRIPTS_DIR || '').replace(/\/+$/, ''),
  siteUrl: (env.DEPLOY_SITE_URL || JSON.parse(readFileSync(path.join(ROOT, 'config/site.json'), 'utf8')).url).replace(/\/+$/, ''),
  smoke: flag(env.DEPLOY_SMOKE_TEST, true),
};

// ---------------------------------------------------------------- what to upload
function walk(dir, base = dir, out = []) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) walk(full, base, out);
    else if (e.isFile()) out.push({ local: full, rel: path.relative(base, full).split(path.sep).join('/') });
  }
  return out;
}

const sha256 = (file) =>
  new Promise((resolve, reject) => {
    const h = createHash('sha256');
    createReadStream(file).on('data', (d) => h.update(d)).on('error', reject).on('end', () => resolve(h.digest('hex')));
  });

/** the order of upload: what pages need first (pictures, scripts, styles), then the pages, then the server files */
const rank = (remote) => {
  const name = remote.split('/').pop();
  if (name === '.htaccess' || name === 'index.php') return 3;
  if (/\.(html|json|xml|txt)$/i.test(name)) return 2;
  return 1;
};

async function localFiles(distDir) {
  const dist = distDir || path.join(ROOT, 'dist');
  if (!existsSync(path.join(dist, 'index.html'))) throw new Error('dist/ is empty: run "npm run build" first (npm run deploy does it for you).');
  const files = walk(dist).map((f) => ({ ...f, remote: `${cfg.root}/${f.rel}` }));
  const api = path.join(ROOT, 'api');
  // api/: the PHP files, the country lists (geo/*.bin) and the .htaccess that closes api/_lib to the web; plus the wallet addresses the admin panel watches
  if (existsSync(api)) for (const f of walk(api)) if (/\.(php|bin)$/.test(f.rel) || f.rel.endsWith('/.htaccess')) files.push({ ...f, remote: `${cfg.root}/api/${f.rel}` });
  const donate = path.join(ROOT, 'config/donate.json');
  if (existsSync(donate)) files.push({ local: donate, rel: 'donate.json', remote: `${cfg.root}/api/_lib/donate.json` });
  // the social links of the site, for the footer of the e-mails (api/_lib/subscribers.php)
  const siteJson = path.join(ROOT, 'config/site.json');
  if (existsSync(siteJson)) files.push({ local: siteJson, rel: 'site.json', remote: `${cfg.root}/api/_lib/site.json` });
  // the command-line scripts (Telegram posting, the weekly e-mail) go into the folder above the public one when it is set
  for (const name of ['telegram-post.php', 'social-post.php', 'facts-post.php', 'video-post.php', 'send-newsletter.php', 'admin-collect.php', 'publish-releases.php', 'newsletter-tick.php', 'indexnow.php']) {
    const local = path.join(ROOT, 'scripts', name);
    if (cfg.scriptsDir && existsSync(local)) files.push({ local, rel: name, remote: `${cfg.scriptsDir}/${name}` });
  }
  // the scripts folder may sit inside the public folder (an FTP account that lands in it cannot go higher): closed to the web either way
  const deny = path.join(ROOT, 'scripts/deny.htaccess');
  if (cfg.scriptsDir && existsSync(deny)) files.push({ local: deny, rel: 'deny.htaccess', remote: `${cfg.scriptsDir}/.htaccess` });
  for (const f of files) {
    f.sha = await sha256(f.local);
    f.size = statSync(f.local).size;
  }
  return files.sort((a, b) => rank(a.remote) - rank(b.remote) || a.remote.localeCompare(b.remote));
}

// ---------------------------------------------------------------- connection
const dirOf = (p) => p.slice(0, p.lastIndexOf('/')) || '/';
const log = (s = '') => console.log(s);

async function connect() {
  const c = new Client(60_000);
  await c.access({
    host: cfg.host,
    port: cfg.port,
    user: cfg.user,
    password: cfg.password,
    secure: cfg.secure,
    secureOptions: { rejectUnauthorized: !cfg.allowBadCert, servername: cfg.host },
  });
  return c;
}

function need(...keys) {
  const map = { DEPLOY_HOST: cfg.host, DEPLOY_USER: cfg.user, DEPLOY_PASSWORD: cfg.password, DEPLOY_ROOT: cfg.rootGiven };
  const missing = keys.filter((k) => !map[k]);
  if (missing.length) {
    throw new Error(`Missing in .env.deploy: ${missing.join(', ')}. Copy .env.deploy.example to .env.deploy and fill it in.`);
  }
}

async function readManifest(client) {
  const remote = `${cfg.root}/${MANIFEST}`;
  // ask for the size first: a missing file is answered on the control connection (550). Some hosts cut the data
  // connection instead when a download is asked for a file that is not there.
  try {
    await client.size(remote);
  } catch (e) {
    // "no such file" (550, or 450/551 on some servers): this is the first deploy. Anything else (a dropped connection) is a real error.
    if (e && typeof e.code === 'number' && e.code >= 400) return { files: {}, found: false };
    throw e;
  }
  const chunks = [];
  const sink = new Writable({ write(chunk, _e, cb) { chunks.push(chunk); cb(); } });
  await client.downloadTo(sink, remote);
  try {
    const m = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    return { files: m && typeof m.files === 'object' && m.files ? m.files : {}, found: true };
  } catch {
    return { files: {}, found: false };
  }
}

async function writeManifest(client, files) {
  const body = JSON.stringify({ version: 1, deployedAt: new Date().toISOString(), files }, null, 1);
  await putStream(client, Readable.from([Buffer.from(body)]), `${cfg.root}/${MANIFEST}`);
}

const ensured = new Set();
async function ensureDir(client, dir) {
  if (ensured.has(dir)) return;
  await client.ensureDir(dir);
  ensured.add(dir);
}

async function replace(client, from, to) {
  try {
    await client.rename(from, to);
  } catch {
    await client.remove(to, true).catch(() => {}); // some servers will not rename over an existing file
    await client.rename(from, to);
  }
}

/** upload under a temporary name, then rename into place */
async function putStream(client, source, remote) {
  await ensureDir(client, dirOf(remote));
  const tmp = `${remote}.deploytmp`;
  await client.uploadFrom(source, tmp);
  await replace(client, tmp, remote);
}

async function putFile(client, f) {
  await ensureDir(client, dirOf(f.remote));
  const tmp = `${f.remote}.deploytmp`;
  await client.uploadFrom(f.local, tmp);
  const got = await client.size(tmp).catch(() => -1);
  if (got !== f.size) throw new Error(`size mismatch after upload (${got} on the host, ${f.size} here)`);
  await replace(client, tmp, f.remote);
}

// ---------------------------------------------------------------- the site answers after the upload?
async function smokeTest() {
  const urls = ['/', '/en/', '/fa/', '/sitemap.xml'].map((p) => cfg.siteUrl + p);
  const rows = [];
  for (const u of urls) {
    try {
      const r = await fetch(u, { redirect: 'follow', signal: AbortSignal.timeout(20_000) });
      rows.push({ u, status: r.status });
    } catch (e) {
      rows.push({ u, status: 0, error: e?.cause?.code || e?.message || 'no answer' });
    }
  }
  return rows;
}

// ---------------------------------------------------------------- scheduled articles
/** the publishAt times (ISO, to the second) of the articles that are not live yet, earliest first */
function scheduledTimes() {
  const out = new Set();
  for (const dir of ['content/news', 'content/blog', 'content/facts']) {
    const base = path.join(ROOT, dir);
    if (!existsSync(base)) continue;
    for (const f of walk(base)) {
      if (!/\.[a-z]{2}\.md$/.test(f.rel)) continue;
      const block = /^---\r?\n([\s\S]*?)\r?\n---/.exec(readFileSync(f.local, 'utf8'));
      if (!block) continue;
      let fm;
      try { fm = YAML.parse(block[1]) ?? {}; } catch { continue; }
      if (fm.draft === true) continue;
      const at = new Date(String(fm.publishAt ?? ''));
      if (!Number.isNaN(at.getTime()) && at.getTime() > Date.now()) out.add(at.toISOString().replace(/\.\d{3}Z$/, 'Z'));
    }
  }
  return [...out].sort();
}

const releaseId = (iso) => iso.replace(/[-:]/g, ''); // 2026-10-24T09:00:00Z -> 20261024T090000Z

/** builds the site; with outDir it goes to that folder, so the live dist/ is never touched (other sessions may build at the same time) */
function buildSite(iso, outDir) {
  const bin = path.join(ROOT, 'node_modules/astro/bin/astro.mjs');
  const env2 = { ...process.env };
  delete env2.DEADEARTH_NOW;
  if (iso) env2.DEADEARTH_NOW = iso;
  const r = spawnSync(process.execPath, [bin, 'build', ...(outDir ? ['--outDir', outDir] : [])], { cwd: ROOT, env: env2, encoding: 'utf8' });
  if (r.status !== 0) throw new Error('the build' + (iso ? ' for ' + iso : '') + ' failed:\n' + (r.stderr || r.stdout || '').slice(-900));
}

async function readRemoteText(client, remote) {
  try {
    await client.size(remote);
  } catch {
    return null;
  }
  const chunks = [];
  const sink = new Writable({ write(chunk, _e, cb) { chunks.push(chunk); cb(); } });
  await client.downloadTo(sink, remote);
  return Buffer.concat(chunks).toString('utf8');
}

const rel = (remote) => remote.slice(cfg.root.length + 1);
const inRoot = (remote) => remote.startsWith(cfg.root + '/');

/** upload one staged release: its files first, release.json last (the host ignores a folder without it) */
async function uploadRelease(client, release) {
  const dir = cfg.scriptsDir + '/releases/' + release.id;
  for (const f of release.files) {
    // the host sometimes drops the control connection in the middle of a long run: connect again and retry the file (3 tries)
    for (let attempt = 1; ; attempt++) {
      try {
        await putFile(client, { local: f.local, size: f.size, remote: dir + '/files/' + rel(f.remote) });
        break;
      } catch (e) {
        if (attempt === 3) throw new Error(`${rel(f.remote)} (${(f.size / 1048576).toFixed(1)} MB): ${e.message}`);
        log(`  (${rel(f.remote)}: ${String(e.message).split(/\r?\n/)[0]}, connecting again)`);
        try { client.close(); } catch { /* already closed */ }
        await new Promise((r) => setTimeout(r, 3_000));
        client = await connect();
        ensured.clear();
      }
    }
  }
  const body = JSON.stringify({
    version: 1,
    id: release.id,
    at: release.at,
    files: release.files.map((f) => ({ path: rel(f.remote), sha: f.sha, size: f.size })),
    removed: release.removed.map(rel),
    manifestAfter: release.after,
  }, null, 1);
  await putStream(client, Readable.from([Buffer.from(body)]), dir + '/release.json');
  return client; // the connection in use now (a new one when the host dropped the old one)
}

/** warns when the host's cron job for publish-releases.php does not seem to run */
async function cronCheck(client) {
  const text = await readRemoteText(client, cfg.scriptsDir + '/releases.lastrun').catch(() => null);
  const last = text ? new Date(text.trim()) : null;
  if (!last || Number.isNaN(last.getTime())) {
    log('WARNING: the host has not run scripts/publish-releases.php yet. Add the cron job (every 10 minutes) or the staged articles will NOT appear by themselves. See the README: "Scheduled publishing".');
    return false;
  }
  const mins = Math.round((Date.now() - last.getTime()) / 60000);
  if (mins > 20) {
    log('WARNING: the host last ran publish-releases.php ' + mins + ' minutes ago. The cron job should run every 10 minutes.');
    return false;
  }
  log('Host cron OK: publish-releases.php ran ' + mins + ' minute(s) ago.');
  return true;
}

/** builds the site for every future publishAt and stages what would change; the snapshots are built in .release-cache/snap, never in dist/ */
async function stageScheduled(client, files) {
  if (NO_SCHEDULE) return;
  if (!cfg.scriptsDir) {
    log('Scheduled articles are not staged: DEPLOY_SCRIPTS_DIR is not set in .env.deploy.');
    return;
  }
  const times = scheduledTimes();
  if (!DRY) await client.removeDir(cfg.scriptsDir + '/releases').catch(() => {}); // old plans out, the current plan in
  ensured.clear();
  if (!times.length) {
    log('Scheduled articles: none.');
    return;
  }
  log('Scheduled articles: ' + times.length + ' release time(s): ' + times.join(', '));
  let prev = Object.fromEntries(files.map((f) => [f.remote, f.sha]));
  let staged = 0;
  let live = client; // replaced by a new connection when the host drops this one during a build
  const snap = path.join(ROOT, '.release-cache', 'snap-' + process.pid); // one folder per run: two deploys never share it
  try {
    for (const iso of times) {
      let list = null;
      for (let attempt = 1; attempt <= 3 && !list; attempt++) {
        try {
          rmSync(snap, { recursive: true, force: true });
          buildSite(iso, snap);
          list = (await localFiles(snap)).filter((f) => inRoot(f.remote));
        } catch (e) {
          if (attempt === 3) throw e;
          log('  (the build was disturbed, trying again: ' + String(e.message).split(/\r?\n/)[0] + ')');
          await new Promise((r) => setTimeout(r, 10_000));
        }
      }
      const nowMap = Object.fromEntries(list.map((f) => [f.remote, f.sha]));
      const changed = list.filter((f) => prev[f.remote] !== f.sha);
      const removed = Object.keys(prev).filter((r) => inRoot(r) && !(r in nowMap));
      if (!changed.length && !removed.length) {
        log('  ' + iso + ': nothing changes.');
        continue;
      }
      const after = { ...prev, ...nowMap };
      for (const r of removed) delete after[r];
      log('  ' + iso + ': ' + changed.length + ' file(s) to add or change, ' + removed.length + ' to remove' + (DRY ? '' : ' (uploading to the host)'));
      if (!DRY) {
        // the build above takes a minute or more with the connection idle: the host may have dropped it meanwhile
        try {
          await live.pwd();
        } catch {
          try { live.close(); } catch { /* already closed */ }
          live = await connect();
          ensured.clear();
        }
        live = await uploadRelease(live, { id: releaseId(iso), at: iso, files: changed, removed, after });
      }
      staged++;
      prev = after;
    }
  } finally {
    rmSync(snap, { recursive: true, force: true });
  }
  if (staged && !DRY) {
    log('Staged ' + staged + ' release(s) on the host. They publish themselves at their time.');
    await cronCheck(live);
  }
  if (live !== client) live.close();
}

/** a harmless test: stages release-test.txt for a given time, to try the host's cron job without touching the site */
async function testRelease(client) {
  const at = new Date(TEST_RELEASE);
  if (Number.isNaN(at.getTime())) throw new Error('--test-release needs an ISO time, for example --test-release=2026-10-23T21:30:00Z');
  const iso = at.toISOString().replace(/\.\d{3}Z$/, 'Z');
  const dir = path.join(ROOT, '.release-cache');
  mkdirSync(dir, { recursive: true });
  const local = path.join(dir, 'release-test.txt');
  writeFileSync(local, 'release test ok ' + iso + '\n');
  const sha = await sha256(local);
  const manifest = await readManifest(client);
  const remote = cfg.root + '/release-test.txt';
  await client.removeDir(cfg.scriptsDir + '/releases').catch(() => {});
  ensured.clear();
  await uploadRelease(client, {
    id: releaseId(iso), at: iso,
    files: [{ local, remote, sha, size: statSync(local).size }],
    removed: [],
    after: { ...manifest.files, [remote]: sha },
  });
  log('Test release staged for ' + iso + '. When the host cron has run after that time, ' + cfg.siteUrl + '/release-test.txt shows the text. The next normal deploy removes the file again.');
  await cronCheck(client);
}

// ---------------------------------------------------------------- one deploy at a time
// Several Claude sessions work in this project and each may deploy. A deploy builds into dist/ and reads it while it uploads,
// so two at once break each other (dist/ empty, files vanishing). The lock makes the second one wait.
const LOCK = path.join(ROOT, '.release-cache', 'deploy.lock');
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };
async function takeLock() {
  mkdirSync(path.dirname(LOCK), { recursive: true });
  const t0 = Date.now();
  for (;;) {
    try {
      writeFileSync(LOCK, String(process.pid), { flag: 'wx' });
      return;
    } catch {
      let other = 0;
      try { other = Number(readFileSync(LOCK, 'utf8')); } catch { /* released just now */ }
      if (!other || !alive(other) || other === process.pid) { try { unlinkSync(LOCK); } catch { /* gone */ } continue; }
      if (Date.now() - t0 > 600_000) throw new Error('another deploy (process ' + other + ') has been running for 10 minutes. Wait for it, then run this again.');
      if (Date.now() - t0 < 1000) log('Another deploy is running (process ' + other + '). Waiting for it to finish...');
      await new Promise((r) => setTimeout(r, 5000));
    }
  }
}
const dropLock = () => { try { if (Number(readFileSync(LOCK, 'utf8')) === process.pid) unlinkSync(LOCK); } catch { /* not ours */ } };

/** IndexNow: tells Bing (and Yandex, Naver, Seznam) which language pages this deploy changed. Google does not use it. The proof of
 *  ownership is the file <key>.txt in public/ (deployed with the site). A staged article is announced by the host when it goes live
 *  (scripts/indexnow.php), not here. A failure only prints a line: it never fails the deploy. */
async function pingIndexNow(paths) {
  try {
    const keyFile = existsSync(path.join(ROOT, 'dist')) ? readdirSync(path.join(ROOT, 'dist')).find((f) => /^[a-f0-9]{32}\.txt$/.test(f)) : undefined;
    if (!keyFile) return;
    const key = keyFile.slice(0, -4);
    if (readFileSync(path.join(ROOT, 'dist', keyFile), 'utf8').trim() !== key) return;
    const site = cfg.siteUrl.replace(/\/$/, '');
    const urls = [...new Set(paths.flatMap((p) => {
      const m = /^((?:en|fa|ar)(?:\/[^/]+)*)\/index\.html$/.exec(p) ?? (/^(?:en|fa|ar)\/index\.html$/.test(p) ? [p, p.slice(0, 2)] : null);
      return m && !p.includes('search-index') ? [`${site}/${m[1]}/`] : [];
    }))].slice(0, 200);
    if (!urls.length) return;
    const res = await fetch('https://api.indexnow.org/indexnow', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
      body: JSON.stringify({ host: new URL(site).hostname, key, keyLocation: `${site}/${keyFile}`, urlList: urls }),
      signal: AbortSignal.timeout(15000),
    });
    log(`IndexNow: ${urls.length} page(s) announced to Bing & co. (answer ${res.status}).`);
  } catch (e) {
    log(`IndexNow: not sent (${e.message}). The deploy itself is fine.`);
  }
}

// ---------------------------------------------------------------- main
async function main() {
  if (!CHECK) {
    await takeLock();
    process.on('exit', dropLock);
    if (args.has('--build')) {
      // the build runs inside the lock, so no other deploy can empty dist/ while this one uploads it
      const r = spawnSync(process.platform === 'win32' ? 'npm.cmd' : 'npm', ['run', 'build'], { cwd: ROOT, stdio: 'inherit', shell: process.platform === 'win32' });
      if (r.status !== 0) throw new Error('the build failed (see above)');
    }
  }
  if (TEST_RELEASE) {
    need('DEPLOY_HOST', 'DEPLOY_USER', 'DEPLOY_PASSWORD', 'DEPLOY_ROOT');
    if (!cfg.scriptsDir) throw new Error('DEPLOY_SCRIPTS_DIR is not set in .env.deploy.');
    const c = await connect();
    try { await testRelease(c); } finally { c.close(); }
    return;
  }
  const files = await localFiles();
  const totalMb = (files.reduce((n, f) => n + f.size, 0) / 1048576).toFixed(1);
  log(`Site: ${files.length} files, ${totalMb} MB to keep on the host.`);

  if (!cfg.host && DRY) {
    log('(No connection settings yet: this is everything a first deploy would upload.)');
    return;
  }
  need('DEPLOY_HOST', 'DEPLOY_USER', 'DEPLOY_PASSWORD', 'DEPLOY_ROOT');
  if (cfg.secure === false) log('WARNING: plain FTP sends the password unprotected. Use DEPLOY_SECURE=true if the host allows FTPS.');

  let client = await connect();
  try {
    if (CHECK) {
      log(`Connected to ${cfg.host} as ${cfg.user}. Working folder on login: ${await client.pwd()}`);
      await ensureDir(client, cfg.root || '/');
      const probe = `${cfg.root}/.deploy-probe`;
      await putStream(client, Readable.from([Buffer.from('ok')]), probe);
      await client.remove(probe);
      const list = await client.list(cfg.root || '/');
      log(`${cfg.root || '/'} is writable. It holds ${list.length} item(s): ${list.slice(0, 12).map((x) => x.name).join(', ')}${list.length > 12 ? ', ...' : ''}`);
      const m = await readManifest(client);
      log(m.found ? `Last deploy recorded ${Object.keys(m.files).length} files.` : 'No earlier deploy found: the first deploy will upload everything.');
      return;
    }

    const manifest = FORCE ? { files: {}, found: false } : await readManifest(client);
    const old = manifest.files;
    const changed = files.filter((f) => old[f.remote] !== f.sha);
    const keep = new Set(files.map((f) => f.remote));
    const removed = Object.keys(old).filter((r) => !keep.has(r));

    log(`${manifest.found ? 'Earlier deploy found.' : FORCE ? 'Forced: uploading everything.' : 'No earlier deploy: this is the first upload.'}`);
    log(`To upload: ${changed.length} (new or changed). Unchanged: ${files.length - changed.length}. To remove: ${removed.length}.`);
    const show = (label, list) => list.slice(0, 40).forEach((x) => log(`  ${label} ${x}`));
    show('+', changed.map((f) => f.remote.replace(cfg.root + '/', '')));
    show('-', removed.map((r) => r.replace(cfg.root + '/', '')));
    if (changed.length > 40 || removed.length > 40) log('  ...');
    if (DRY) {
      await stageScheduled(client, files);
      return;
    }
    if (!changed.length && !removed.length) {
      log('Nothing to do: the host is already up to date.');
      await stageScheduled(client, files);
      return;
    }

    const next = { ...old };
    let htaccessBackedUp = false;
    let n = 0;
    try {
      for (const f of changed) {
        if (f.remote === `${cfg.root}/.htaccess` && old[f.remote]) {
          // keep the working one until the new one has been tried
          await client.remove(`${cfg.root}/.htaccess.prev`, true).catch(() => {});
          await client.rename(f.remote, `${cfg.root}/.htaccess.prev`).catch(() => {});
          htaccessBackedUp = true;
        }
        let done = false;
        for (let attempt = 1; attempt <= 3 && !done; attempt++) {
          try {
            await putFile(client, f);
            done = true;
          } catch (e) {
            if (attempt === 3) throw new Error(`${f.remote}: ${e.message}`);
            client.close();
            client = await connect(); // the connection dropped: reconnect and try this file again
            ensured.clear();
          }
        }
        next[f.remote] = f.sha;
        n++;
        if (n % 25 === 0) log(`  ...${n}/${changed.length}`);
      }
      for (const r of removed) {
        await client.remove(r, true).catch(() => {});
        delete next[r];
      }
    } finally {
      // what was uploaded stays recorded even if something failed half-way, so the next run continues from there
      if (htaccessBackedUp && next[`${cfg.root}/.htaccess`] === old[`${cfg.root}/.htaccess`]) {
        // the new .htaccess did not get there: put the old one back
        await replace(client, `${cfg.root}/.htaccess.prev`, `${cfg.root}/.htaccess`).catch(() => {});
        htaccessBackedUp = false;
      }
      await writeManifest(client, next).catch((e) => log(`Could not save the deploy record: ${e.message}`));
    }
    log(`Uploaded ${n}, removed ${removed.length}.`);
    await pingIndexNow(changed.map((f) => f.remote.replace(cfg.root + '/', '')));

    if (cfg.smoke) {
      log(`Checking ${cfg.siteUrl} ...`);
      const rows = await smokeTest();
      for (const r of rows) log(`  ${r.status || 'NO ANSWER'}  ${r.u}${r.error ? '  (' + r.error + ')' : ''}`);
      const broken = rows.some((r) => r.status >= 500);
      if (broken && htaccessBackedUp) {
        await replace(client, `${cfg.root}/.htaccess.prev`, `${cfg.root}/.htaccess`).catch(() => {});
        delete next[`${cfg.root}/.htaccess`]; // so the next deploy tries the new one again
        await writeManifest(client, next).catch(() => {});
        log('The site answered with a server error. The previous .htaccess was put back. Tell Claude: the new .htaccess has a problem on this host.');
        process.exitCode = 1;
      } else if (broken) {
        log('The site answers with a server error (5xx). Check the host error log.');
        process.exitCode = 1;
      } else if (rows.every((r) => r.status === 0)) {
        log('The site did not answer at all (the domain may not point to this host yet). The files are uploaded.');
      } else {
        await client.remove(`${cfg.root}/.htaccess.prev`, true).catch(() => {});
        log('Done.');
      }
    } else {
      log('Done.');
    }
    if (!process.exitCode) await stageScheduled(client, files);
  } finally {
    client.close();
  }
}

main().catch((e) => {
  console.error(`\nDeploy stopped: ${e.message}`);
  process.exit(1);
});
