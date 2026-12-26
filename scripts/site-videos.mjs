// Links every article to its YouTube videos, for the video box on the article pages (src/components/VideoEmbed.astro).
//   node scripts/site-videos.mjs
// Writes config/youtube-videos.json  { "news/<category>/<slug>": { en, fa, ar }, "blog/<slug>": { en, fa, ar } }
// and the cover pictures public/assets/video/<video id>.webp (the box shows the cover; nothing is loaded from YouTube until a visitor presses play).
// The article files are only read, never changed. Run it after each upload (after `youtube-polish.mjs videos --apply`), then build the site.
// Where the ids come from: uploaded.json in video/renders/Short/<Category>/<date>/ and video/renders/Long/<date>-<slug>/; the 6 videos that were made
// in Studio before the API existed are listed below.
import { readFileSync, writeFileSync, existsSync, readdirSync, mkdirSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { statSync } from 'node:fs';
const dirs = (p) => readdirSync(p).filter((n) => statSync(join(p, n)).isDirectory());
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const sharp = require('sharp');

const STUDIO = {
  '2026-10-26/intelligence': { en: '7cVCTlGjFMU', fa: 'HbFsFiz71mk', ar: '-5LhQ81WyKk' },
  '2026-10-27/decentralized': { en: 'k4e_sgxutSI', fa: 'X44tKESLoiQ', ar: '5Uchf2cHr4w' },
};
const cap = (s) => s[0].toUpperCase() + s.slice(1);
const idsOf = (f) => Object.fromEntries(Object.entries(JSON.parse(readFileSync(f, 'utf8'))).map(([l, v]) => [l, v.id]));

/** { ids, cover(lang) } of the Short of one day and category, or null */
function shortOf(date, cat) {
  const dir = resolve('video/renders/Short', cap(cat), date);
  const f = join(dir, 'uploaded.json');
  const ids = existsSync(f) ? idsOf(f) : STUDIO[`${date}/${cat}`];
  if (!ids) return null;
  return { ids, cover: (l) => join(dir, `cover.${l}.jpg`) };
}
function longOf(date, slug) {
  const dir = resolve('video/renders/Long', `${date}-${slug}`);
  const f = join(dir, 'uploaded.json');
  if (!existsSync(f)) return null;
  return { ids: idsOf(f), cover: (l) => join(dir, `cover.${l}.jpg`) };
}

const front = (file) => /^---\r?\n([\s\S]*?)\r?\n---/.exec(readFileSync(file, 'utf8'))?.[1] ?? '';
const CATS = JSON.parse(readFileSync('config/site.json', 'utf8')).categories.map((c) => c.slug);
const map = {};
const covers = [];   // [video id, file, long?]

// news: content/news/<yyyy>/<mm>/<dd>/<category>-<slug>.<lang>.md
const news = resolve('content/news');
for (const y of dirs(news)) for (const m of dirs(join(news, y))) for (const d of dirs(join(news, y, m))) {
  const date = `${y}-${m}-${d}`;
  const seen = new Set();
  for (const f of readdirSync(join(news, y, m, d))) {
    const base = f.replace(/\.(en|fa|ar)\.md$/, '');
    if (base === f || seen.has(base)) continue;
    seen.add(base);
    const cat = CATS.find((c) => base.startsWith(`${c}-`));
    if (!cat) continue;
    const v = shortOf(date, cat);
    if (!v) { console.log(`no video for ${date} ${cat}`); continue; }
    map[`news/${cat}/${base.slice(cat.length + 1)}`] = v.ids;
    for (const [l, id] of Object.entries(v.ids)) covers.push([id, v.cover(l), false]);
  }
}
// blog: content/blog/<yyyy>/<week>/<slug>.<lang>.md; the video folder is named by the day of publishAt
const blog = resolve('content/blog');
for (const y of dirs(blog)) for (const w of dirs(join(blog, y))) {
  const seen = new Set();
  for (const f of readdirSync(join(blog, y, w))) {
    const slug = f.replace(/\.(en|fa|ar)\.md$/, '');
    if (slug === f || seen.has(slug)) continue;
    seen.add(slug);
    const date = /publishAt:\s*"?(\d{4}-\d\d-\d\d)/.exec(front(join(blog, y, w, f)))?.[1];
    const v = date && longOf(date, slug);
    if (!v) { console.log(`no video for blog ${slug}`); continue; }
    map[`blog/${slug}`] = v.ids;
    for (const [l, id] of Object.entries(v.ids)) covers.push([id, v.cover(l), true]);
  }
}
writeFileSync('config/youtube-videos.json', JSON.stringify(map, null, 2) + '\n');
console.log(`config/youtube-videos.json: ${Object.keys(map).length} articles`);

mkdirSync('public/assets/video', { recursive: true });
let made = 0;
for (const [id, file, long] of covers) {
  const out = `public/assets/video/${id}.webp`;
  if (existsSync(out) || !existsSync(file)) continue;
  await sharp(file).resize({ width: long ? 960 : 540 }).webp({ quality: 78 }).toFile(out);
  made++;
}
console.log(`${made} cover pictures written (public/assets/video/)`);
