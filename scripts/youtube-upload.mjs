// Uploads the finished Shorts of one story (or the long videos of the Saturday blog) to YouTube, schedules them and puts them in the playlists:
// Shorts -> daily-news playlists, long videos (L-<date>-<lang>.mp4, folder <date>-<slug>) -> weekly playlists (created when they do not exist yet).
//   node scripts/youtube-upload.mjs video/renders/Short/Decentralized/2026-10-27 2026-10-27T09:30:00Z [--langs en,fa,ar] [--dry] [--force]
// Needs video/secrets/token.json (run scripts/youtube-auth.mjs once) and, in the render folder,
// S-<category letter>-<date>-<lang>.mp4, cover.<lang>.jpg and youtube.<lang>.json (from scripts/video-youtube-meta.mjs).
// Videos are uploaded private with a publish time (YouTube then makes them public by itself). Note: while the API project is
// not audited by Google, YouTube may lock API uploads to private and ignore the publish time; the script reports what it finds.
import { readFileSync, writeFileSync, existsSync, statSync, rmSync } from 'node:fs';
import { resolve, join, basename, dirname } from 'node:path';
import { api, accessToken } from './youtube-api.mjs';

const args = process.argv.slice(2);
const flag = (n) => args.includes(n);
const val = (n) => (args.includes(n) ? args[args.indexOf(n) + 1] : null);
const [dirArg, whenArg] = args.filter((a) => !a.startsWith('--') && a !== val('--langs') && a !== val('--adopt'));
if (!dirArg || !whenArg || Number.isNaN(Date.parse(whenArg))) {
  console.error('Usage: node scripts/youtube-upload.mjs <render folder> <publish time, ISO UTC, e.g. 2026-10-27T09:30:00Z> [--langs en,fa,ar] [--dry] [--force] [--adopt en=<video id>]');
  process.exit(1);
}
const dir = resolve(dirArg), when = new Date(whenArg).toISOString();
if (Date.parse(when) < Date.now() + 15 * 60_000) { console.error('the publish time must be at least 15 minutes from now'); process.exit(1); }
const langs = (val('--langs') || 'en,fa,ar').split(',');
const NEWS = /^[0-9]{4}-W[0-9]{2}-news$/.test(basename(dir));   // the weekly NEWS roundup (video/renders/Long/<year-Wnn>-news, files N-<year-Wnn>-<lang>.mp4)
const FACTS = /^[0-9]{4}-W[0-9]{2}-facts$/.test(basename(dir));   // the FACTS long video of a week (video/renders/Long/<year-Wnn>-facts, files F-<year-Wnn>-<lang>.mp4), own playlist "Facts" (owner, 2026-11-27)
const LONG = NEWS || FACTS || existsSync(join(dir, `L-${basename(dir).slice(0, 10)}-en.mp4`));   // a folder with L-<date>-<lang>.mp4 holds long videos
const WEEKLY = LONG || basename(dirname(dir)) === 'Blog';   // the weekly Short of the Saturday article goes to the WEEKLY playlist, with the long video it points to
const PLAYLIST = FACTS ? { en: 'Facts', fa: 'واقعیت‌ها', ar: 'حقائق' } : WEEKLY ? { en: 'DeadEarth Weekly', fa: 'هفتگی DeadEarth', ar: 'DeadEarth الأسبوعي' } : { en: 'DeadEarth Daily News', fa: 'خبرهای روزانه DeadEarth', ar: 'أخبار DeadEarth اليومية' };
const CATEGORY_NEWS = '25';
// Shorts sit in video/renders/Short/<Category>/<date>; the file letter is the category's first letter (the weekly Short folder "Blog" is W)
const folderName = basename(dirname(dir));
const LETTER = folderName === 'Blog' ? 'W' : folderName[0].toUpperCase();
const logFile = join(dir, 'uploaded.json');
const done = existsSync(logFile) ? JSON.parse(readFileSync(logFile, 'utf8')) : {};

const plan = langs.map((lang) => {
  const files = { video: join(dir, NEWS || FACTS ? `${NEWS ? 'N' : 'F'}-${basename(dir).slice(0, 8)}-${lang}.mp4` :`${LONG ? 'L' : 'S-' + LETTER}-${basename(dir).slice(0, 10)}-${lang}.mp4`), cover: join(dir, `cover.${lang}.jpg`), meta: join(dir, `youtube.${lang}.json`) };
  for (const f of Object.values(files)) if (!existsSync(f)) { console.error('missing: ' + f); process.exit(1); }
  const meta = JSON.parse(readFileSync(files.meta, 'utf8'));
  if (done[lang] && !flag('--force')) { console.error(`${lang} is already uploaded (${done[lang].url}); use --force to upload again`); process.exit(1); }
  return { lang, files, meta };
});

console.log(`Story: ${basename(dir)} | publish at ${when} (UTC)`);
for (const p of plan) console.log(`  ${p.lang}: ${p.meta.title}  [${(statSync(p.files.video).size / 1e6).toFixed(1)} MB] -> playlist "${PLAYLIST[p.lang]}"${LONG ? ' (long video)' : ''}`);
if (flag('--dry')) { console.log('dry run: nothing sent'); process.exit(0); }

const playlists = (await api('playlists', { query: { part: 'snippet', mine: 'true', maxResults: '50' } })).items;
const TITLES = FACTS
  ? { en: 'One fact about the Earth, with its source, every day.', fa: 'هر روز یک واقعیت درباره‌ی زمین، همراه با منبع.', ar: 'كل يوم حقيقة عن الأرض، مع مصدرها.' }
  : { en: 'Every Saturday: one longer piece about technology and the Earth.', fa: 'هر شنبه: یک نوشته‌ی بلندتر درباره‌ی تکنولوژی و زمین.', ar: 'كل سبت: مقال أطول عن التكنولوجيا والأرض.' };
async function playlistId(lang) {
  const p = playlists.find((x) => x.snippet.title === PLAYLIST[lang]);
  if (p) return p.id;
  if (!LONG) throw new Error(`playlist not found: ${PLAYLIST[lang]}`);
  const made = await api('playlists', { method: 'POST', query: { part: 'snippet,status' }, body: { snippet: { title: PLAYLIST[lang], description: TITLES[lang], defaultLanguage: lang }, status: { privacyStatus: 'public' } } });
  playlists.push({ id: made.id, snippet: { title: PLAYLIST[lang] } });
  console.log(`  ${lang}: playlist "${PLAYLIST[lang]}" created (public)`);
  return made.id;
}

// --adopt en=<id>: that video is already on YouTube (an upload that finished but whose reply was lost); only playlist, cover and record are done
const adopt = Object.fromEntries((val('--adopt') || '').split(',').filter(Boolean).map((x) => x.split('=')));

// the file goes up in chunks; after a broken connection YouTube is asked how much it has and the upload goes on from there
const CHUNK = 8 * 1024 * 1024;
const resumeAt = (r) => { const m = /bytes=0-(\d+)/.exec(r.headers.get('range') || ''); return m ? +m[1] + 1 : 0; };
async function sendChunks(url, bytes, tag, pos = 0) {
  let fails = 0;
  for (;;) {
    const end = Math.min(pos + CHUNK, bytes.length);
    try {
      const r = await fetch(url, { method: 'PUT', redirect: 'manual', headers: { 'Content-Type': 'video/mp4', 'Content-Length': String(end - pos), 'Content-Range': `bytes ${pos}-${end - 1}/${bytes.length}` }, body: bytes.subarray(pos, end) });
      if (r.status === 200 || r.status === 201) { console.log(`  ${tag}: 100%`); return r.json(); }
      if (r.status === 308) { pos = resumeAt(r); fails = 0; console.log(`  ${tag}: ${(pos / 1e6).toFixed(0)} of ${(bytes.length / 1e6).toFixed(0)} MB at ${new Date().toISOString().slice(11, 19)} UTC`); continue; }
      throw new Error(`${r.status} ${await r.text()}`);
    } catch (e) {
      if (++fails > 40) throw e;   // the session address is saved (.session.<lang>.json), so a later run goes on from here
      console.log(`  upload hiccup (${e.cause?.code || e.message}); asking where to go on, try ${fails}`);
      await new Promise((res) => setTimeout(res, 3000 * fails));
      const q = await fetch(url, { method: 'PUT', redirect: 'manual', headers: { 'Content-Length': '0', 'Content-Range': `bytes */${bytes.length}` } }).catch(() => null);
      if (q && (q.status === 200 || q.status === 201)) return q.json();
      if (q && q.status === 308) pos = resumeAt(q);
    }
  }
}

async function upload({ lang, files, meta }) {
  const body = {
    snippet: { title: meta.title, description: meta.description, tags: meta.tags, categoryId: CATEGORY_NEWS, defaultLanguage: lang, defaultAudioLanguage: lang },
    status: { privacyStatus: 'private', publishAt: when, selfDeclaredMadeForKids: false, embeddable: true, publicStatsViewable: true, containsSyntheticMedia: false },
  };
  let v;
  if (adopt[lang]) v = (await api('videos', { query: { part: 'status', id: adopt[lang] } })).items[0];
  else {
  const bytes = readFileSync(files.video);
  const sessionFile = join(dir, `.session.${lang}.json`);
  let location = null, from = 0;
  if (existsSync(sessionFile)) {   // an earlier run was cut: ask YouTube how much of the file it already has
    const saved = JSON.parse(readFileSync(sessionFile, 'utf8'));
    const q = await fetch(saved.location, { method: 'PUT', redirect: 'manual', headers: { 'Content-Length': '0', 'Content-Range': `bytes */${bytes.length}` } }).catch(() => null);
    if (q && q.status === 308) { location = saved.location; from = resumeAt(q); console.log(`  ${lang}: going on from ${(from / 1e6).toFixed(0)} MB of the earlier upload`); }
  }
  if (!location) {
    const start = await fetch('https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status', {
      method: 'POST',
      headers: { Authorization: `Bearer ${await accessToken()}`, 'Content-Type': 'application/json; charset=UTF-8', 'X-Upload-Content-Type': 'video/mp4', 'X-Upload-Content-Length': String(bytes.length) },
      body: JSON.stringify(body),
    });
    if (!start.ok) throw new Error(`${lang}: start failed ${start.status} ${await start.text()}`);
    location = start.headers.get('location');
    writeFileSync(sessionFile, JSON.stringify({ location }) + '\n');
  }
  v = await sendChunks(location, bytes, lang, from);
  rmSync(sessionFile, { force: true });
  }
  const out = { id: v.id, url: LONG ? `https://youtu.be/${v.id}` : `https://youtube.com/shorts/${v.id}`, privacy: v.status?.privacyStatus, publishAt: v.status?.publishAt || null };
  console.log(`  ${lang}: uploaded ${out.url} (${out.privacy}, publishAt ${out.publishAt})`);

  await api('playlistItems', { method: 'POST', query: { part: 'snippet' }, body: { snippet: { playlistId: await playlistId(lang), resourceId: { kind: 'youtube#video', videoId: v.id } } } });
  console.log(`  ${lang}: added to "${PLAYLIST[lang]}"`);

  const th = await fetch(`https://www.googleapis.com/upload/youtube/v3/thumbnails/set?videoId=${v.id}`, {
    method: 'POST', headers: { Authorization: `Bearer ${await accessToken()}`, 'Content-Type': 'image/jpeg' }, body: readFileSync(files.cover),
  });
  console.log(th.ok ? `  ${lang}: cover set as thumbnail` : `  ${lang}: thumbnail not set (${th.status}); set it again with thumbnails.set`);
  return out;
}

for (const p of plan) {
  done[p.lang] = await upload(p);
  writeFileSync(logFile, JSON.stringify(done, null, 2) + '\n');
}
console.log('Done. Record saved in ' + logFile);
