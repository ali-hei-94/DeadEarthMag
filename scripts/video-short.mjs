// Builds one YouTube Short (1080x1920) of one news story in one language.
//   node scripts/video-short.mjs video/audio/shorts/2026-10-26-intelligence en
// Needs (made by the other video scripts): <story>/mix.<lang>.mp3, <story>/timeline.<lang>.json, <story>/headline.json,
//   the footage in video/footage/shorts/, the poster social-kit/categories/<category>/<date>/poster-<lang>-short-1080x1920.jpg
// Writes: video/renders/Short/<Category>/<date>/S-<category letter>-<date>-<lang>.mp4 (e.g. S-D-2026-10-27-en.mp4; owner's naming, 2026-10-27) and cover.<lang>.jpg (the poster, for the YouTube thumbnail)
//
// LAYOUT (rules owner, 2026-10-25; the same rules apply to the long videos):
//   - the footage is turned to black and white and brought into ONE range of dark and light, whatever the clip was
//   - the clips are mixed with slow cross-dissolves, no hard cuts
//   - the poster is the YouTube cover (cover.<lang>.jpg, set as the thumbnail when the video is uploaded; scripts/youtube-upload.mjs does it).
//     Since 2026-10-31 (owner) it is also the first frame of a Short: 0.1 s, then it fades into the footage in 0.5 s (NO_COVER=1: not).
//     The sound is not delayed; the cover also travels inside the file as the MP4 cover picture
//   - logo + DEADEARTH MAGAZINE + website + slogan sit centred at the top, fading in at the start and out at the end
//   - the headline: big, bold, one brand colour (sand), centred, fading in and out while the voice speaks
//   - the end: the footage dims, the brand card fades in at the closing hit, everything fades to black
//   - everything is centred (no left/right alignment), so Persian and Arabic need no other layout
import sharp from 'sharp';
import { readFileSync, writeFileSync, mkdirSync, existsSync, copyFileSync, rmSync } from 'node:fs';
import { resolve, join, basename } from 'node:path';
import { createRequire } from 'node:module';
import { spawn, spawnSync } from 'node:child_process';

const require = createRequire(resolve('video/package.json'));
const ffmpeg = require('ffmpeg-static');

// ---- settings ------------------------------------------------------------------------------------
const W = 1080, H = 1920, FPS = 30;
const CREAM = '#f8fae5', SAND = '#b19470';          // brand colours (site tokens)
// STYLE=v2 (owner, 2026-12-14, plan video/PLAN-2026-12-style-test.md): the new look of the 6-week test. The old look stays the default (the control).
// v2 = half colour (COLOR=0.5 keeps half of the footage's own colour), no equalizer, footage cut into 3-5 s shots at normal speed with a slow push-in
// and 0.4 s dissolves, a small headline only at the start and before the end, one big key figure per beat (<story>/figures.json) with progress dots,
// and the spoken sentences on the screen, two lines at a time, inside a thin frame (<story>/screen.<lang>.txt, see below).
// Use it with the light sound: SOUND=light node scripts/video-mix.mjs ... (or STYLE=v2 there). MIX_TAG=name reads mix/timeline files with that tag; OUT_SUFFIX=-name adds it to the video's name.
const V2 = process.env.STYLE === 'v2';
const TAG = process.env.MIX_TAG ? '.' + process.env.MIX_TAG : '';
const COLOR_K = +(process.env.COLOR ?? 0.5);          // v2: share of the footage's own colour that is kept (0 = black and white, 1 = full colour)
const XF = +(process.env.XF || (V2 ? 0.4 : 1.0));    // cross-dissolve between clips, seconds (XF=0.6 env: only when the clips are a little too short for the voice)
let ORDER = ['001', '002', '005', '003', '004'];  // default; a story's own order is in <story>/clips.json { "order": [...] }
const BALANCE = !!process.env.BALANCE, BAL_AVG = +(process.env.BAL_AVG || 62), SHADE_K = BALANCE ? +(process.env.SHADE_K || 0.5) : 1;   // balanced tone: see clips below
const LOW_T = 20, HIGH_T = 138, MAX_GAIN = 2.4;     // the one range every clip is brought to (video levels 16..235)
const FONT = 'assets/fonts-src/';
const SITE = 'deadearthmag.com';

// One font family for every word on the picture (owner, 2026-10-25): Liberation Serif in English.
// Persian and Arabic follow the same path with the families of the poster (scripts/media-news-poster.mjs):
// Estedad (fa) and Noto Kufi Arabic (ar), the same family for the headline, the name, the site and the slogan.
const FACE = {
  // ls = letter spacing on/off (never in Persian or Arabic: it breaks the joined letters), bs = size of the small text,
  // headPx / headGap = headline size and line gap (the scales are the ones of the posters: fa 0.86, ar 0.82)
  en: { ls: 1, bs: 1, bold: ['Liberation Serif', FONT + 'LiberationSerif-Bold.ttf'], body: ['Liberation Serif', FONT + 'LiberationSerif-Regular.ttf'],
        name: 'DEADEARTH MAGAZINE', headPx: 152, headGap: -14 },
  fa: { ls: 0, bs: 1, bold: ['Estedad', FONT + 'Estedad-Bold.ttf'], body: ['Estedad', FONT + 'Estedad-Regular.ttf'],
        name: null, headPx: 131, headGap: -26 },
  // Kufi-400 has no Latin letters (the website address would fall back to another font), Kufi-700 has: use it for the address
  ar: { ls: 0, bs: 0.92, bold: ['Noto Kufi Arabic', FONT + 'Kufi-700.ttf'], body: ['Noto Kufi Arabic', FONT + 'Kufi-400.ttf'],
        site: ['Noto Kufi Arabic', FONT + 'Kufi-700.ttf'], siteWeight: 'bold', name: null, headPx: 125, headGap: -34 },
};

// ---- arguments -------------------------------------------------------------------------------------
const story = resolve(process.argv[2] || '');
const lang = process.argv[3] || 'en';
if (!process.argv[2] || !existsSync(story) || !FACE[lang]) {
  console.error('Usage: node scripts/video-short.mjs <story folder under video/audio/shorts> <lang>   (en, fa, ar)');
  process.exit(1);
}
let FOOT = 'shorts', PAN = {}, RANGE = {};   // clips.json may also say { "dir": "long" } (take the clips from video/footage/long/, landscape ones are cropped to portrait) and { "pan": { "035": 0.45 } } (where the portrait crop sits in a landscape clip, 0 = left edge, 1 = right edge, default 0.5 = middle)
const clipsJson = process.env.CLIPS_JSON ? resolve(process.env.CLIPS_JSON) : join(story, 'clips.json');   // CLIPS_JSON=path: another list of clips for a test render
if (existsSync(clipsJson)) { const cj = JSON.parse(readFileSync(clipsJson, 'utf8')); ORDER = cj.order; FOOT = cj.dir || 'shorts'; PAN = cj.pan || {}; RANGE = cj.range || {}; }   // { "range": { "097": [0, 30] } }: only that part (seconds) of the clip may be used
const storyName = basename(story);                                 // 2026-10-26-intelligence
const date = storyName.slice(0, 10), category = storyName.slice(11);
// the weekly Short of the Saturday blog (folder <date>-weekly) takes its poster from social-kit/blog/<date>/ and is named S-W-<date>-<lang>.mp4 (S = Short, W = weekly)
const poster = resolve(category === 'weekly' ? 'social-kit/blog' : 'social-kit/categories', ...(category === 'weekly' ? [] : [category]), date, `poster-${lang}-short-${W}x${H}.jpg`);
const tl = JSON.parse(readFileSync(join(story, `timeline.${lang}${TAG}.json`), 'utf8'));
const lines = JSON.parse(readFileSync(join(story, 'headline.json'), 'utf8'))[lang];
const meta = JSON.parse(readFileSync(`i18n/${lang}.json`, 'utf8')).meta;
const slogan = meta.slogan;
const audio = join(story, `mix.${lang}${TAG}.mp3`);
if (!existsSync(audio)) { console.error('missing: ' + audio); process.exit(1); }
if (!existsSync(poster)) console.warn('no poster yet (' + poster + '): the video is made without cover.' + lang + '.jpg');
// renders are sorted as video/renders/Short/<Category>/<date> (the weekly Short of the blog goes to Short/Blog/<date>)
const folder = category === 'weekly' ? 'Blog' : category[0].toUpperCase() + category.slice(1);
const out = resolve('video/renders/Short', folder, date); mkdirSync(out, { recursive: true });
const tmp = resolve('video/.tmp-short'); mkdirSync(tmp, { recursive: true });

const run = (args) => spawnSync(ffmpeg, args, { encoding: 'utf8', maxBuffer: 1 << 28 });
const dur = (f) => { const m = /Duration: (\d+):(\d+):([\d.]+)/.exec(run(['-i', f]).stderr); return +m[1] * 3600 + +m[2] * 60 + +m[3]; };

// ---- the footage: lengths, share of the time, levels ---------------------------------------------------
const body = tl.total;                               // the footage runs from the first frame to the end (no poster frames)
const clipFile = (n) => /\.\w+$/.test(n) ? resolve(`video/footage/${FOOT}/${n}`) : resolve(`video/footage/${FOOT}/${n}.${existsSync(resolve(`video/footage/${FOOT}/${n}.mp4`)) ? 'mp4' : 'mov'}`);   // footage comes as .mp4 or .mov
const lens = ORDER.map((n) => (RANGE[n] ? RANGE[n][1] - RANGE[n][0] + 0.25 : dur(clipFile(n))));   // a clip with a range counts only for that part
const want = body + (ORDER.length - 1) * XF;         // sum of the clip lengths used (the dissolves overlap)
function share(caps, total) {                        // equal shares, a short clip gives its surplus to the others
  const d = caps.map(() => 0); let left = total, open = caps.map((_, i) => i);
  while (open.length) {
    const each = left / open.length, small = open.filter((i) => caps[i] < each);
    if (!small.length) { open.forEach((i) => { d[i] = each; }); break; }
    small.forEach((i) => { d[i] = caps[i]; left -= caps[i]; });
    open = open.filter((i) => !small.includes(i));
  }
  return d;
}
const caps = lens.map((l) => l - 0.25);
// v2 (owner, 2026-12-18): footage that has hard cuts inside it (a clip made of several scenes) must never put a shot over a cut = a jump from one scene to the next
const cutsOf = (file) => [...(run(['-hide_banner', '-i', file, '-vf', "scale=320:-1,select='gt(scene,0.25)',showinfo", '-f', 'null', '-']).stderr || '').matchAll(/pts_time:([\d.]+)/g)].map((m) => +m[1]);
const segsOf = ORDER.map((n, i) => {                                // the parts of each clip between its cuts (a little away from the cut on both sides)
  const rs = RANGE[n] ? RANGE[n][0] : 0, re = rs + caps[i];
  if (!V2) return [[rs, re]];
  const cuts = cutsOf(clipFile(n)).filter((t) => t > rs + 0.3 && t < re - 0.3);
  if (cuts.length) console.log(`${n}: cuts at ${cuts.map((t) => t.toFixed(2)).join(', ')} s - the shots keep away from them`);
  const b = [rs, ...cuts, re], out = [];
  for (let q = 0; q + 1 < b.length; q++) out.push([b[q] + (q ? 0.1 : 0), b[q + 1] - (q + 2 < b.length ? 0.15 : 0)]);
  return out;
});
let used = share(caps, want), SLOW = 1;
// v2: shots of about SHOT seconds (3-5) at normal speed; each clip gives its share of them, spread over its length
const SHOT = +(process.env.SHOT || 4), OS = 1.5, ZIN = 0.08;       // OS = the picture is made 1.5x bigger before the push-in (smooth, no jitter)
let shotPlan = null;
if (V2) {
  const nShots = Math.ceil((body - XF) / (SHOT - XF));
  const sLen = (body + (nShots - 1) * XF) / nShots;                // exact length: the dissolves add up to the video length
  const maxFor = (slow) => segsOf.map((sg) => sg.reduce((t, [x, y]) => t + Math.max(0, Math.floor((y - x) / (sLen / slow) + 1e-9)), 0));
  let slow = 1;
  while (maxFor(slow).reduce((a, b) => a + b, 0) < nShots && slow < 1.6) slow += 0.01;
  const maxK = maxFor(slow);
  if (maxK.reduce((a, b) => a + b, 0) < nShots || slow > +(process.env.SLOW_MAX || 1) + 1e-9) {
    const have = caps.reduce((a, b) => a + b, 0), need = nShots * sLen;
    console.error(`the footage is too short for the v2 shots: ${have.toFixed(1)} s of clips, about ${need.toFixed(1)} s needed (${nShots} shots of ${sLen.toFixed(2)} s). Add clips, or SLOW_MAX=${slow.toFixed(2)}`); process.exit(1);
  }
  SLOW = slow; if (SLOW > 1.005) console.log('shots slowed down to ' + (100 / SLOW).toFixed(1) + ' % speed');
  const sumCap = caps.reduce((a, b) => a + b, 0), k = caps.map((c, i) => Math.min(maxK[i], Math.floor((nShots * c) / sumCap)));
  while (k.reduce((a, b) => a + b, 0) < nShots) {                  // the rest goes to the clips with the most room left
    let bi = -1; caps.forEach((c, i) => { if (k[i] < maxK[i] && (bi < 0 || (maxK[i] - k[i]) * c > (maxK[bi] - k[bi]) * caps[bi])) bi = i; });
    k[bi]++;
  }
  shotPlan = { nShots, sLen, k };
} else if (used.reduce((a, b) => a + b, 0) < want - 0.01) {
  // a little short: play every clip in full, all slightly slower (SLOW_MAX env, e.g. 1.08 = at most 8 % slower); the default is no slow-down
  SLOW = want / caps.reduce((a, b) => a + b, 0);
  if (SLOW > +(process.env.SLOW_MAX || 1)) { console.error('the clips are too short for this video (need them ' + SLOW.toFixed(3) + 'x slower; SLOW_MAX=' + (process.env.SLOW_MAX || 1) + ')'); process.exit(1); }
  used = caps; console.log('clips slowed down to ' + (100 / SLOW).toFixed(1) + ' % speed');
}

function levels(file, start, len) {                  // 10th and 90th percentile of the luma, mean over the part used
  const r = run(['-ss', String(start), '-t', String(len), '-i', file, '-vf', 'fps=3,format=yuv420p,signalstats,metadata=print:file=-', '-f', 'null', '-']);
  const txt = (r.stdout || '') + (r.stderr || '');
  const pick = (k) => { const v = [...txt.matchAll(new RegExp(`lavfi\\.signalstats\\.${k}=([\\d.]+)`, 'g'))].map((m) => +m[1]); return v.reduce((a, b) => a + b, 0) / v.length; };
  return { lo: pick('YLOW'), hi: pick('YHIGH'), avg: pick('YAVG') };
}

function clipTone(n, file, start, len) {
  const { lo, hi, avg } = levels(file, start, len);
  const gain = Math.min(MAX_GAIN, (HIGH_T - LOW_T) / Math.max(12, hi - lo));
  // BALANCE=1 (owner, 2026-12-09, footage already dark space): no stretching and no extra darkening; a gentle gamma brings every clip to the same average tone
  const gamma = Math.min(1.25, Math.max(0.72, Math.log((BAL_AVG - 16) / 219) / Math.log(Math.max(1, avg - 16) / 219)));
  return { n, file, start, len, lo, hi, avg, gain, gamma };
}
let clips;
if (!V2) {
  clips = ORDER.map((n, i) => {
    const file = clipFile(n), len = used[i];
    const start = (RANGE[n] ? RANGE[n][0] : 0) + Math.max(0, (lens[i] - len) / 2);    // take the middle of a long clip (of the allowed part)
    return clipTone(n, file, start, len);
  });
} else {
  clips = [];                                                      // v2: the shots, in the order of the clips
  const srcLen = shotPlan.sLen / SLOW;
  ORDER.forEach((n, i) => {
    const kk = shotPlan.k[i]; if (!kk) return;
    const file = clipFile(n), rs = RANGE[n] ? RANGE[n][0] : 0, avail = caps[i];
    const tone = clipTone(n, file, rs, avail);                     // one tone for the whole clip, so its shots match
    const sg = segsOf[i].map(([x, y]) => ({ x, y, cap: Math.max(0, Math.floor((y - x) / srcLen + 1e-9)), m: 0 }));   // shots per part: by room, none over a cut
    for (let j = 0; j < kk; j++) { let bi = -1; sg.forEach((q, t) => { if (q.m < q.cap && (bi < 0 || (q.cap - q.m) * (q.y - q.x) > (sg[bi].cap - sg[bi].m) * (sg[bi].y - sg[bi].x))) bi = t; }); sg[bi].m++; }
    sg.forEach((q) => { for (let j = 0; j < q.m; j++) clips.push({ ...tone, start: q.x + (q.m === 1 ? (q.y - q.x - srcLen) / 2 : (j * (q.y - q.x - srcLen)) / (q.m - 1)), len: srcLen }); });
  });
  console.log(`v2: ${clips.length} shots of ${shotPlan.sLen.toFixed(2)} s from ${ORDER.length} clips`);
}

// ---- the layers drawn in code (PNG, transparent, full frame) ----------------------------------------------
const f = FACE[lang];
const brand = f.name || meta.siteName;               // en: DEADEARTH MAGAZINE; fa / ar: the site name of i18n ("DeadEarth" stays in Latin letters)
async function text(markup, { font, px, color, alpha = '100%', spacing = 0, width = 1000, lineGap = 0, weight = 'normal' }) {
  const size = Math.round((px * 72) / 96 * 1024);
  const m = `<span font_family="${font[0]}" font_weight="${weight}" size="${size}" foreground="${color}" alpha="${alpha}" letter_spacing="${spacing * 1024}">${markup}</span>`;
  return sharp({ text: { text: m, fontfile: font[1], width, dpi: 96, align: 'centre', rgba: true, spacing: lineGap } }).png().toBuffer();
}
const dims = async (b) => { const m = await sharp(b).metadata(); return { w: m.width, h: m.height }; };
async function stack(items) {                        // items: [{ buf, gap }] centred one under the other; returns the layers and the height
  let y = 0; const layers = [];
  for (const it of items) { const d = await dims(it.buf); layers.push({ input: it.buf, left: Math.round((W - d.w) / 2), top: Math.round(y) }); y += d.h + (it.gap ?? 0); }
  return { layers, height: y };
}
const frame = (layers, top) => sharp({ create: { width: W, height: H, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
  .composite(layers.map((l) => ({ ...l, top: l.top + top }))).png();
const logoSvg = readFileSync('brand/logo-cream.svg');
const logo = (h) => sharp(logoSvg, { density: 300 }).resize({ height: h }).png().toBuffer();

// top block: logo, name, website, slogan (small, always there)
const top = await stack([
  { buf: await logo(108), gap: 30 },
  { buf: await text(brand, { font: f.bold, weight: 'bold', px: 36 * f.bs, color: CREAM, spacing: 9 * f.ls }), gap: 18 },
  { buf: await text(SITE, { font: f.site || f.body, weight: f.siteWeight, px: 32, color: SAND, spacing: 3 }), gap: 28 },
  { buf: await text(slogan, { font: f.body, px: 33 * f.bs, color: CREAM, alpha: '94%', spacing: f.ls }) },
]);
await frame(top.layers, 190).toFile(join(tmp, 'top.png'));

// headline: big, bold, sand; shrunk only if a line would touch the edges
// and made smaller step by step when the wrapped words would be taller than HEAD_MAX (long Arabic or Persian lines)
const HS = V2 ? 0.46 : 1, HCY = V2 ? 650 : 1010;   // v2: a small headline high up (shown only at the start and before the end); the big words are the key figures
const HEAD_MAX = V2 ? 260 : 650;
let hs;
let KS = [1, 0.9, 0.8, 0.72, 0.64, 0.58];
if (category === 'weekly' && process.env.ONE_ROW === '1') {   // OFF by default: the weekly Shorts already posted on social media keep their original headline wrapping
  // weekly Short (owner, 2026-11-05): each sentence of the headline stays on ONE row ("Replace, don't add." must not leave "add." alone on a row).
  // Take the largest size, down to x0.72, at which every sentence fits the width; if none does (a very long Arabic line) the normal wrapping below applies.
  for (const k of [1, 0.95, 0.9, 0.85, 0.8, 0.76, 0.74, 0.72]) {
    let fits = true;
    for (const l of lines) {
      const d = await dims(await text(l, { font: f.bold, weight: 'bold', px: Math.round(f.headPx * k), color: SAND, width: 4000 }));
      if (d.w > W - 150) { fits = false; break; }
    }
    if (fits) { KS = [k]; break; }
  }
}
for (const k of KS) {
  const head = [];
  for (const l of lines) {
    // a long line wraps by itself at the margins (so "62 gas generators." becomes two lines at this size)
    let b = await text(l, { font: f.bold, weight: 'bold', px: Math.round(f.headPx * k * HS), color: SAND, width: W - 150, lineGap: Math.round(f.headGap * k * HS) });
    const d = await dims(b);
    if (d.w > W - 150) b = await sharp(b).resize({ width: W - 150 }).png().toBuffer();
    head.push({ buf: b, gap: Math.round(30 * HS) });   // clear air between the two sentences, also when one wraps to two lines
  }
  hs = await stack(head);
  if (hs.height <= HEAD_MAX) { if (k < 1) console.log(`headline: long words, size x${k}`); break; }
}
// the words are drawn on a canvas with empty room above and below (PAD), so the blur of the halo fades out
// by itself instead of being cut by a straight line at the top or the bottom of the words
const PAD = 120;
const wordsCanvas = await sharp({ create: { width: W, height: Math.ceil(hs.height) + 2 * PAD, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
  .composite(hs.layers.map((l) => ({ ...l, top: l.top + PAD }))).png().toBuffer();
// soft halo behind the words: pure black, made from the blurred outline of the words (blurring the coloured words
// and darkening them left a reddish-brown rim)
const haloAlpha = await sharp(wordsCanvas).extractChannel('alpha').blur(V2 ? 9 : 20).png().toBuffer();
const shadow = await sharp({ create: { width: W, height: Math.ceil(hs.height) + 2 * PAD, channels: 3, background: '#000' } }).joinChannel(haloAlpha).png().toBuffer();
const headTop = Math.round(HCY - hs.height / 2) - PAD;
const clipTop = Math.max(0, -headTop);   // only if the padded canvas ever sticks out of the frame
const crop = (b) => (clipTop ? sharp(b).extract({ left: 0, top: clipTop, width: W, height: Math.ceil(hs.height) + 2 * PAD - clipTop }).png().toBuffer() : b);
await sharp({ create: { width: W, height: H, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
  .composite([{ input: await crop(shadow), top: headTop + clipTop, left: 0 }, { input: await crop(shadow), top: headTop + clipTop, left: 0 }, { input: await crop(wordsCanvas), top: headTop + clipTop, left: 0 }])
  .png().toFile(join(tmp, 'head.png'));

// end card: the same block, bigger, in the middle
const end = await stack([
  { buf: await logo(230), gap: 54 },
  { buf: await text(brand, { font: f.bold, weight: 'bold', px: 56 * f.bs, color: CREAM, spacing: 13 * f.ls }), gap: 26 },
  { buf: await text(SITE, { font: f.site || f.body, weight: f.siteWeight, px: 46, color: SAND, spacing: 4 }), gap: 44 },
  { buf: await text(slogan, { font: f.body, px: 46 * f.bs, color: CREAM, alpha: '92%', spacing: f.ls, width: 900, lineGap: 8 }) },
]);
await frame(end.layers, Math.round(H / 2 - end.height / 2 - 40)).toFile(join(tmp, 'end.png'));

// soft darkening: top for the logo, bottom for the words, a little all over
const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}"><defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1">
  <stop offset="0" stop-color="#000" stop-opacity="${+(0.66*SHADE_K).toFixed(3)}"/><stop offset="0.27" stop-color="#000" stop-opacity="${+(0.24*SHADE_K).toFixed(3)}"/>
  <stop offset="0.42" stop-color="#000" stop-opacity="${+(0.42*SHADE_K).toFixed(3)}"/><stop offset="0.58" stop-color="#000" stop-opacity="${+(0.46*SHADE_K).toFixed(3)}"/>
  <stop offset="0.78" stop-color="#000" stop-opacity="${+(0.54*SHADE_K).toFixed(3)}"/><stop offset="1" stop-color="#000" stop-opacity="${+(0.74*SHADE_K).toFixed(3)}"/></linearGradient></defs><rect width="${W}" height="${H}" fill="url(#g)"/></svg>`;
await sharp(Buffer.from(svg)).png().toFile(join(tmp, 'shade.png'));

// equalizer: slim rounded bars along the bottom, drawn here from the real spectrum of the finished sound.
// The mask makes them strong at the base and melt away upward (light and shadowy).
const EQ_H = V2 ? 170 : 230, EQ_Y = 1510 - EQ_H, BARS = 56, SLOT = W / BARS, BW = 10;
const eqMask = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${EQ_H}"><defs>
  <linearGradient id="m" x1="0" y1="1" x2="0" y2="0"><stop offset="0" stop-color="#fff"/><stop offset="0.55" stop-color="#fff" stop-opacity="0.55"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient></defs>
  <rect width="${W}" height="${EQ_H}" fill="#000"/><rect width="${W}" height="${EQ_H}" fill="url(#m)"/></svg>`;
await sharp(Buffer.from(eqMask)).greyscale().png().toFile(join(tmp, 'eqmask.png'));

function fft(re, im) {                                // plain radix-2 FFT, in place
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1; for (; j & bit; bit >>= 1) j ^= bit; j ^= bit;
    if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const a = (-2 * Math.PI) / len, wr = Math.cos(a), wi = Math.sin(a), h = len >> 1;
    for (let i = 0; i < n; i += len) {
      let cr = 1, ci = 0;
      for (let j = 0; j < h; j++) {
        const x = i + j, y = x + h, vr = re[y] * cr - im[y] * ci, vi = re[y] * ci + im[y] * cr;
        re[y] = re[x] - vr; im[y] = im[x] - vi; re[x] += vr; im[x] += vi;
        const t = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = t;
      }
    }
  }
}

async function equalizer(file, frames, outFile) {
  const pcmBuf = spawnSync(ffmpeg, ['-v', 'error', '-i', file, '-ac', '1', '-ar', '16000', '-f', 'f32le', '-'], { maxBuffer: 1 << 28 }).stdout;
  const pcm = new Float32Array(pcmBuf.buffer.slice(pcmBuf.byteOffset, pcmBuf.byteOffset + pcmBuf.length - (pcmBuf.length % 4)));
  const N = 1024, SRATE = 16000, hann = Float32Array.from({ length: N }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N));
  const edge = (i) => 90 * (7500 / 90) ** (i / BARS), binHz = SRATE / N;
  const db = [];
  for (let k = 0; k < frames; k++) {                  // spectrum of every video frame, in dB, BARS log-spaced bands
    const c = Math.round((k / FPS) * SRATE), re = new Float64Array(N), im = new Float64Array(N);
    for (let i = 0; i < N; i++) re[i] = (pcm[c - N / 2 + i] || 0) * hann[i];
    fft(re, im);
    const row = [];
    for (let b = 0; b < BARS; b++) {
      const lo = Math.floor(edge(b) / binHz), hi = Math.max(lo + 1, Math.ceil(edge(b + 1) / binHz));
      let s = 0; for (let q = lo; q < hi; q++) s += Math.hypot(re[q], im[q]);
      row.push(20 * Math.log10(s / (hi - lo) + 1e-6));
    }
    db.push(row);
  }
  const sorted = db.flat().sort((a, b) => a - b), ref = sorted[Math.floor(sorted.length * 0.97)];
  const RANGE = 40, prev = new Float32Array(BARS);
  const frame = new Uint8Array(W * EQ_H);
  const ff = spawn(ffmpeg, ['-y', '-f', 'rawvideo', '-pix_fmt', 'gray', '-s', `${W}x${EQ_H}`, '-r', String(FPS), '-i', '-',
    '-c:v', 'libx264', '-crf', '10', '-pix_fmt', 'yuv420p', outFile], { stdio: ['pipe', 'ignore', 'ignore'] });
  const done = new Promise((res) => ff.on('close', res));
  for (let k = 0; k < frames; k++) {
    const raw = db[k].map((d) => Math.min(1, Math.max(0, (d - (ref - RANGE)) / RANGE) ** 1.5));
    const sm = raw.map((v, i) => 0.25 * (raw[i - 1] ?? v) + 0.5 * v + 0.25 * (raw[i + 1] ?? v));
    frame.fill(0);
    for (let b = 0; b < BARS; b++) {
      prev[b] = Math.max(sm[b], prev[b] * 0.86);      // quick up, slow down: calm movement
      const h = Math.round(5 + prev[b] * (EQ_H - 16)), x0 = Math.round(b * SLOT + (SLOT - BW) / 2), r = BW / 2;
      for (let y = EQ_H - h; y < EQ_H; y++) {
        for (let x = 0; x < BW; x++) {
          const dy = y - (EQ_H - h + r), dx = x + 0.5 - r;
          if (dy > 0 || dx * dx + dy * dy <= r * r) frame[y * W + x0 + x] = 255;   // round top
        }
      }
    }
    if (!ff.stdin.write(frame)) await new Promise((res) => ff.stdin.once('drain', res));
  }
  ff.stdin.end(); await done;
}
await equalizer(audio, Math.ceil(tl.total * FPS), join(tmp, 'eqbars.mp4'));   // v2: the same equalizer, but hanging from the very top edge (owner, 2026-12-14)

// ---- v2 layers: key figures with dots, and the spoken sentences in a thin frame ----------------------------------
// <story>/figures.json  { "figures": [ { "text": "0.002 mL", "para": 1 }, { "text": "11 mL", "para": 2 }, ... ] }   up to 3-4 figures, the same in all languages
//    (text: at most 8 characters, Latin digits + unit, taken from the article; para: the paragraph of narration.<lang>.txt where it starts to show)
// <story>/screen.<lang>.txt  the narration as it is WRITTEN on the screen (digits, "CO2e"): same paragraphs and the same number of sentences as narration.<lang>.txt
//    (if it is missing, the spoken text itself is shown)
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const BOX_X = 110, BOX_W = 860, BOX_Y = 1290, BOX_H = 112;            // the frame; kept inside the safe zone (above y 1500, left of the YouTube buttons)
let figs = [], boxList = null;
if (V2) {
  const splitPars = (t) => t.split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean).map((p) => p.split(/(?<=[.!?؟]["”»)]?)\s+/).map((s) => s.trim()).filter(Boolean));
  const spoken = splitPars(readFileSync(join(story, `narration.${lang}.txt`), 'utf8'));
  const sp = spoken.flat(), parOf = spoken.flatMap((p, pi) => p.map(() => pi));
  const scrFile = join(story, `screen.${lang}.txt`);
  let screen = existsSync(scrFile) ? splitPars(readFileSync(scrFile, 'utf8')).flat() : null;
  if (screen && screen.length !== sp.length) { console.warn(`screen.${lang}.txt has ${screen.length} sentences, the narration ${sp.length}: the spoken text is shown instead`); screen = null; }
  if (!screen) { if (!existsSync(scrFile)) console.warn(`no screen.${lang}.txt: the spoken text is shown`); screen = sp; }

  // when is each sentence spoken: the share of its characters, snapped to the real pauses of the voice file
  const rawMp3 = join(story, `narration.${lang}.mp3`), dRaw = dur(rawMp3), rawStart = tl.voiceEnd - dRaw;
  const sd = run(['-i', rawMp3, '-af', 'silencedetect=noise=-38dB:d=0.25', '-f', 'null', '-']).stderr;
  const sil = []; let s0 = null;
  for (const m of sd.matchAll(/silence_start: ([\d.]+)|silence_end: ([\d.]+) \| silence_duration: ([\d.]+)/g)) {
    if (m[1] !== undefined) s0 = +m[1]; else if (s0 !== null) { sil.push({ s: s0, e: +m[2], d: +m[3], c: (s0 + +m[2]) / 2 }); s0 = null; }
  }
  const lens2 = sp.map((s) => s.length), totalCh = lens2.reduce((a, b) => a + b, 0);
  const starts = [0], ends = []; let prevT = 0, prevCum = 0, cum = 0;
  for (let i = 0; i < sp.length - 1; i++) {
    cum += lens2[i];
    const est = prevT + ((dRaw - prevT) * (cum - prevCum)) / (totalCh - prevCum);
    let best = null, bs = Infinity;
    for (const q of sil) { if (q.c <= prevT + 0.6) continue; const dist = Math.abs(q.c - est); if (dist > 1.6) continue; const sc = dist - 1.5 * Math.min(1, q.d); if (sc < bs) { bs = sc; best = q; } }
    ends.push(best ? best.s : est); starts.push(best ? best.e : est);
    prevT = starts[i + 1]; prevCum = cum;
  }
  ends.push(dRaw);

  // a number takes longer to say than to read ("2026" = "twenty twenty-six"): digits weigh more when the time of a chunk is shared out
  const spokenWeight = (s) => [...s].reduce((a, c, i) => a + (/[0-9٠-٩۰-۹]/.test(c) ? 4.5 : c === "." && /\d/.test(s[i - 1] || "") && /\d/.test(s[i + 1] || "") ? 4 : 1), 0);
  // ONE line, TYPED letter by letter as the voice says it (owner, 2026-12-14/15). A full line is cleared and the next words start a new line.
  // Every step is cut from ONE picture of the whole line, so the letters already typed never move (no jumping up and down).
  // LTR text starts at the left edge of the text area, RTL text ends at its right edge. The band is full width, 90% dark, lines only at top and bottom.
  const subFont = f.site || f.body, subW = f.siteWeight || 'normal', SUBPX = { en: 50, fa: 44, ar: 40 }[lang], LW = BOX_W - 80, RTL = lang !== 'en';
  const subText = (s, w = 4000) => text(esc(s), { font: subFont, weight: subW, px: SUBPX, color: CREAM, width: w, lineGap: 10 });
  const wid = async (s) => (await dims(await subText(s))).w;
  async function wrap(words) {                                          // lines as lists of words, each line fits one row
    const ls = []; let cur = [];
    for (const w of words) { if (cur.length && (await wid([...cur, w].join(' '))) > LW) { ls.push(cur); cur = [w]; } else cur.push(w); }
    if (cur.length) ls.push(cur); return ls;
  }
  const frameSvg = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${BOX_H}"><rect x="0" y="0" width="${W}" height="${BOX_H}" fill="#000" fill-opacity="0.9"/><rect x="0" y="0" width="${W}" height="2" fill="#f8fae5" fill-opacity="0.8"/><rect x="0" y="${BOX_H - 2}" width="${W}" height="2" fill="#f8fae5" fill-opacity="0.8"/></svg>`);
  const frameBase = await sharp(frameSvg).png().toBuffer();
  await sharp({ create: { width: W, height: BOX_H, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } }).png().toFile(join(tmp, 'blank.png'));
  let segs = []; let n = 0;                                             // { file, from }: what the band shows from that second
  segs.push({ file: 'blank.png', from: 0 });
  const sentStart = [];
  for (let i = 0; i < sp.length; i++) {
    const a = rawStart + (i === 0 ? 0 : starts[i]), e = rawStart + ends[i];
    sentStart.push(a);
    const words = screen[i].split(/\s+/).filter(Boolean), ls = await wrap(words);
    const chW = (c, s, j) => (/[0-9٠-٩۰-۹]/.test(c) ? 4.5 : c === '.' && /\d/.test(s[j - 1] || '') && /\d/.test(s[j + 1] || '') ? 4 : /[,;:،؛]/.test(c) ? 4 : 1);
    const lineStr = ls.map((l) => l.join(' ')), tot = lineStr.reduce((x, s) => x + [...s].reduce((q, c, j) => q + chW(c, s, j), 0) + 1, 0);
    let acc = 0;
    for (const s of lineStr) {
      // a bar '|' is drawn with the line and cut off again: it reaches from the highest to the lowest letter, so every line has the same height and sits at the same place
      const g = await subText('|' + s), gd = await dims(g), cut = Math.max(0, gd.w - (await wid(s)));
      const fd = { w: gd.w - cut, h: gd.h }, full = await sharp(g).extract({ left: RTL ? 0 : cut, top: 0, width: fd.w, height: fd.h }).png().toBuffer(), chars = [...s];
      const top = Math.max(0, Math.round((BOX_H - fd.h) / 2)), x0 = RTL ? BOX_X + BOX_W - 40 - fd.w : BOX_X + 40;
      let prefix = '';
      for (let j = 0; j < chars.length; j++) {
        prefix += chars[j];
        const from = a + ((e - a) * acc) / tot; acc += chW(chars[j], s, j);
        if (chars[j] === ' ' && j < chars.length - 1) continue;        // a space alone shows nothing new
        const pw = j === chars.length - 1 ? fd.w : Math.min(fd.w, await wid(prefix));
        if (pw < 1) continue;
        const part = await sharp(full).extract({ left: RTL ? fd.w - pw : 0, top: 0, width: pw, height: fd.h }).png().toBuffer();
        const file = `w-${String(n++).padStart(5, '0')}.png`;
        await sharp(frameBase).composite([{ input: part, left: Math.max(0, Math.round(RTL ? x0 + fd.w - pw : x0)), top }]).png().toFile(join(tmp, file));
        segs.push({ file, from });
      }
      acc += 1;
    }
  }
  segs.push({ file: 'blank.png', from: rawStart + dRaw });
  // steps closer than one frame: keep only the last of them (the times must not drift)
  segs = segs.filter((s, i) => i === segs.length - 1 || segs[i + 1].from - s.from >= 1 / FPS);
  const lines2 = [];
  segs.forEach((s, i) => { const to = i + 1 < segs.length ? segs[i + 1].from : tl.total; lines2.push(`file '${join(tmp, s.file).replace(/\\/g, '/').replace(/'/g, "'\\''")}'`, `duration ${Math.max(0.001, to - s.from).toFixed(4)}`); });
  lines2.push(lines2[lines2.length - 2]);                               // the concat list needs the last file once more
  writeFileSync(join(tmp, 'box.txt'), lines2.join('\n') + '\n');
  boxList = join(tmp, 'box.txt');
  console.log(`screen text: ${sp.length} sentences, ${segs.length} typed steps`);

  // the key figures, one per beat
  const figFile = join(story, 'figures.json');
  if (!existsSync(figFile)) { console.error('missing: ' + figFile + '  (v2 needs the key figures: { "figures": [ { "text": "0.002 mL", "para": 1 }, ... ] })'); process.exit(1); }
  const fl = JSON.parse(readFileSync(figFile, 'utf8')).figures;
  const FIG_CY = 905, DOT_Y = 1085;
  const parStart = (p) => sentStart[parOf.indexOf(p - 1)] ?? 0;
  for (let k = 0; k < fl.length; k++) {
    let fb = await text(esc(fl[k].text), { font: f.bold, weight: 'bold', px: 250, color: SAND, width: 3000 });
    let d = await dims(fb);
    if (d.w > W - 240) { fb = await sharp(fb).resize({ width: W - 240 }).png().toBuffer(); d = await dims(fb); }
    const blank = { create: { width: W, height: H, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } };
    const words = await sharp(blank).composite([{ input: fb, left: Math.round((W - d.w) / 2), top: Math.round(FIG_CY - d.h / 2) }]).png().toBuffer();
    const ha = await sharp(words).extractChannel('alpha').blur(14).png().toBuffer();
    const sh = await sharp({ create: { width: W, height: H, channels: 3, background: '#000' } }).joinChannel(ha).png().toBuffer();
    const dots = fl.map((_, j) => { const cx = W / 2 + (j - (fl.length - 1) / 2) * 48; return j === k ? `<circle cx="${cx}" cy="${DOT_Y}" r="9" fill="${SAND}"/>` : `<circle cx="${cx}" cy="${DOT_Y}" r="8" fill="none" stroke="#f8fae5" stroke-opacity="0.55" stroke-width="3"/>`; }).join('');
    const dotsSvg = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">${dots}</svg>`);
    await sharp(blank).composite([{ input: sh }, { input: sh }, { input: words }, { input: dotsSvg }]).png().toFile(join(tmp, `fig${k}.png`));
    figs.push({ text: fl[k].text, from: k === 0 ? 0.3 : parStart(fl[k].para) - 0.05 });
  }
  figs.forEach((q, k) => { q.to = k + 1 < figs.length ? figs[k + 1].from + 0.35 : tl.closeStart - 0.3; });
  console.log('key figures: ' + figs.map((q) => `${q.text} @${q.from.toFixed(1)}s`).join(', '));
}

// ---- the picture: ffmpeg ------------------------------------------------------------------------------------
const T = tl.total, fade = (st, d) => `fade=t=in:st=${st.toFixed(3)}:d=${d}:alpha=1`, fadeOut = (st, d) => `fade=t=out:st=${st.toFixed(3)}:d=${d}:alpha=1`;
const inputs = [];
for (const c of clips) inputs.push('-ss', c.start.toFixed(3), '-t', c.len.toFixed(3), '-i', c.file);
// FASTIN (v2, default on): a still picture is read ONE time and repeated inside the filter graph (same pixels, no PNG decode on every frame; FASTIN=0 = the old way)
const FASTIN = V2 && process.env.FASTIN !== '0';   // ON (2026-12-18): checked on the exact Persian render graph, the first 6 s give the same frames as the old way (frame hashes equal)
const still = (p) => FASTIN ? inputs.push('-framerate', String(FPS), '-i', p) : inputs.push('-loop', '1', '-framerate', String(FPS), '-t', String(T), '-i', p);
const rep = (i, fmt) => FASTIN ? `[${i}:v]format=${fmt},loop=loop=-1:size=1:start=0,setpts=N,trim=end=${T}` : `[${i}:v]format=${fmt}`;
for (const p of ['shade', 'top', 'head', 'end', 'eqmask']) still(join(tmp, `${p}.png`));
inputs.push('-i', join(tmp, 'eqbars.mp4'));
if (V2) { figs.forEach((q, k) => still(join(tmp, `fig${k}.png`))); inputs.push('-f', 'concat', '-safe', '0', '-i', boxList); }
inputs.push('-i', audio);
const iShade = clips.length, iTop = iShade + 1, iHead = iShade + 2, iEnd = iShade + 3;
const iEqMask = iShade + 4, iEqBars = iShade + 5;                                  // v1 (the equalizer)
const iFig0 = iShade + 6, iBox = iFig0 + figs.length;                              // v2 (the key figures, the framed text)
const iAudio = V2 ? iBox + 1 : iShade + 6, iCover = iAudio + 1;
// the cover is the very first frame (so the Shorts shelf and the platforms pick it up) and fades into the footage; the sound is not delayed (owner, 2026-10-31)
const COVER_HOLD = 0.1, COVER_FADE = 0.5;
const withCover = existsSync(poster) && !process.env.NO_COVER;
if (withCover) inputs.push('-loop', '1', '-framerate', String(FPS), '-t', String(COVER_HOLD + COVER_FADE + 0.5), '-i', poster);

const g = [];
clips.forEach((c, i) => {   // black and white, one range of dark and light, 1080x1920, no sound
  const expr = BALANCE ? `clip(16+219*pow(clip((val-16)/219,0,1),${c.gamma.toFixed(3)}),16,235)` : `clip((val-${c.lo.toFixed(1)})*${c.gain.toFixed(3)}+${LOW_T},16,235)`;
  if (V2) {   // a shot: bigger picture, slow push-in 1.00 -> 1.08, the same tone range, half of the colour
    const OW = W * OS, OH = H * OS, nf = Math.round(shotPlan.sLen * FPS), ck = `128+(val-128)*${COLOR_K}`;
    // smooth motion (owner, 2026-12-16): the frame rate is converted by blending neighbour frames (no repeated frames = no hitching),
    // and the push-in is a sub-pixel perspective warp with cubic sampling (zoompan rounds to whole pixels = jumping)
    const Zx = `(1+${ZIN}*min(on/${nf}\\,1))`;
    const psp = `perspective=x0='W/2-W/2/${Zx}':y0='H/2-H/2/${Zx}':x1='W/2+W/2/${Zx}':y1='H/2-H/2/${Zx}':x2='W/2-W/2/${Zx}':y2='H/2+H/2/${Zx}':x3='W/2+W/2/${Zx}':y3='H/2+H/2/${Zx}':eval=frame:interpolation=cubic`;
    g.push(`[${i}:v]setpts=PTS*${SLOW.toFixed(5)},framerate=fps=${FPS}:interp_start=0:interp_end=255:scene=100,crop=w='min(iw\\,ih*${W}/${H})':h='min(ih\\,iw*${H}/${W})':x='(iw-ow)*${PAN[c.n] ?? 0.5}':y='(ih-oh)/2',scale=${OW}:${OH}:flags=lanczos,setsar=1,`
      + `${psp},scale=${W}:${H}:flags=lanczos,setsar=1,format=yuv420p,lutyuv=y='${expr}':u='${ck}':v='${ck}',format=yuv420p,setpts=PTS-STARTPTS,settb=1/15360[c${i}]`);
    return;
  }
  g.push(`[${i}:v]setpts=PTS*${SLOW.toFixed(5)},fps=${FPS},scale=${W}:${H}:force_original_aspect_ratio=increase,crop=${W}:${H}:'min(max(iw*${PAN[c.n] ?? 0.5}-${W / 2}\\,0)\\,iw-${W})':0,setsar=1,format=yuv420p,lutyuv=y='${expr}':u=128:v=128,format=yuv420p,setpts=PTS-STARTPTS[c${i}]`);
});
let acc = 'c0', sum = clips[0].len * SLOW;
for (let i = 1; i < clips.length; i++) {
  const off = sum - i * XF;
  g.push(`[${acc}][c${i}]xfade=transition=fade:duration=${XF}:offset=${off.toFixed(3)}[x${i}]`);
  acc = `x${i}`; sum += clips[i].len * SLOW;
}
const card = tl.hitClose + 0.15;                      // the end card comes in with the closing hit
if (V2) {
  g.push(
    `[${acc}]format=yuv420p[body]`,
    `${rep(iShade, 'yuva420p')}[shade]`,
    `color=c=black:s=${W}x${H}:r=${FPS}:d=${T},format=yuva420p,${fade(tl.closeStart, 1.4)},colorchannelmixer=aa=0.5[dim]`,
    `${rep(iTop, 'yuva420p')},${fade(0.4, 0.9)},${fadeOut(tl.closeStart - 0.3, 0.6)}[top]`,
    // the small headline: the first 3 seconds, and again in the last 5 seconds of the voice
    `${rep(iHead, 'yuva420p')},split=2[hA][hB]`,
    `[hA]${fade(0.3, 0.5)},${fadeOut(2.9, 0.5)}[head1]`,
    `[hB]${fade(tl.voiceEnd - 5, 0.5)},${fadeOut(tl.voiceEnd - 0.9, 0.5)}[head2]`,
    `${rep(iEnd, 'yuva420p')},${fade(card, 1.0)}[end]`,
    ...figs.map((q, k) => `${rep(iFig0 + k, 'yuva420p')},${fade(q.from, 0.35)},${fadeOut(q.to - 0.35, 0.35)}[fig${k}]`),
    `[${iBox}:v]fps=${FPS},format=yuva420p,${fade(tl.voiceStart, 0.4)},${fadeOut(tl.voiceEnd - 0.4, 0.4)}[box]`,
    // the equalizer hangs from the top edge: the same bars, turned upside down (owner, 2026-12-14)
    `[${iEqBars}:v]fps=${FPS},format=gray,setsar=1[eqraw]`, `${rep(iEqMask, 'gray')}[eqm]`,
    `[eqraw][eqm]blend=all_mode=multiply,gblur=sigma=2.2,format=gray,lut=y='if(lt(val,24),0,(val-24)*255/231)',vflip[eqg]`,
    `color=c=0xf8fae5:s=${W}x${EQ_H}:r=${FPS}:d=${T},format=rgba[eqc]`,
    `[eqc][eqg]alphamerge,colorchannelmixer=aa=0.4,${fade(0.6, 1.0)}[eq]`,
    `[body][shade]overlay=0:0:format=auto[b]`, `[b][dim]overlay=0:0:format=auto[c0]`, `[c0][eq]overlay=0:0:format=auto[ce]`,
    `[ce][top]overlay=0:0:format=auto[l0]`, `[l0][head1]overlay=0:0:format=auto[l1]`, `[l1][head2]overlay=0:0:format=auto[l2]`,
  );
  let cur = 'l2';
  figs.forEach((q, k) => { g.push(`[${cur}][fig${k}]overlay=0:0:format=auto[m${k}]`); cur = `m${k}`; });
  g.push(`[${cur}][box]overlay=0:${BOX_Y}:format=auto[mb]`, `[mb][end]overlay=0:0:format=auto[f]`,
    ...(withCover ? [`[${iCover}:v]scale=${W}:${H},format=yuva420p,${fadeOut(COVER_HOLD, COVER_FADE)}[cov]`, `[f][cov]overlay=0:0:format=auto:eof_action=pass[g2]`] : [`[f]null[g2]`]),
    `[g2]format=yuv420p,fade=t=out:st=${(T - 1.5).toFixed(3)}:d=1.5[v]`);
} else g.push(
  `[${acc}]format=yuv420p[body]`,
  `[${iShade}:v]format=yuva420p[shade]`,
  `color=c=black:s=${W}x${H}:r=${FPS}:d=${T},format=yuva420p,${fade(tl.closeStart, 1.4)},colorchannelmixer=aa=0.5[dim]`,
  `[${iTop}:v]format=yuva420p,${fade(tl.hitOpen + 0.5, 0.9)},${fadeOut(tl.closeStart - 0.3, 0.6)}[top]`,
  `[${iHead}:v]format=yuva420p,${fade(tl.voiceStart + 0.4, 0.8)},${fadeOut(tl.voiceEnd - 0.9, 0.8)}[head]`,
  `[${iEnd}:v]format=yuva420p,${fade(card, 1.0)}[end]`,
  // the equalizer follows the real sound (voice and music): light, a little blurred, and only a third as bright as the words
  `[${iEqBars}:v]fps=${FPS},format=gray,setsar=1[eqraw]`,
  `[${iEqMask}:v]format=gray[eqm]`,
  // anything near black becomes fully transparent, so no faint box is left around the bars
  `[eqraw][eqm]blend=all_mode=multiply,gblur=sigma=2.2,format=gray,lut=y='if(lt(val,24),0,(val-24)*255/231)'[eqg]`,
  `color=c=0xf8fae5:s=${W}x${EQ_H}:r=${FPS}:d=${T},format=rgba[eqc]`,
  `[eqc][eqg]alphamerge,colorchannelmixer=aa=0.3,${fade(tl.hitOpen + 0.6, 1.0)},split[eq][eqr]`,
  // a faint blurred reflection under the base line: the bars stand on soft water, not on a hard edge
  `[eqr]vflip,crop=${W}:110:0:0,gblur=sigma=5,colorchannelmixer=aa=0.4[eqrf]`,
  `[body][shade]overlay=0:0:format=auto[b]`, `[b][dim]overlay=0:0:format=auto[c0]`,
  // NO_EQ=1 and DBG_T=6 make quick test renders
  process.env.NO_EQ ? `[c0]null[c];[eq]nullsink;[eqrf]nullsink` : `[c0][eq]overlay=0:${EQ_Y}:format=auto[c1]`,
  ...(process.env.NO_EQ ? [] : [`[c1][eqrf]overlay=0:${EQ_Y + EQ_H}:format=auto[c]`]), `[c][top]overlay=0:0:format=auto[d]`, `[d][head]overlay=0:0:format=auto[e]`, `[e][end]overlay=0:0:format=auto[f]`,
  ...(withCover ? [`[${iCover}:v]scale=${W}:${H},format=yuva420p,${fadeOut(COVER_HOLD, COVER_FADE)}[cov]`, `[f][cov]overlay=0:0:format=auto:eof_action=pass[g2]`] : [`[f]null[g2]`]),
  `[g2]format=yuv420p,fade=t=out:st=${(T - 1.5).toFixed(3)}:d=1.5[v]`,
);
const mp4 = process.env.DBG_T ? join(out, `dbg${process.env.NO_EQ ? "-noeq" : ""}${V2 ? '-v2' : ''}.mp4`) : join(out, `S-${category[0].toUpperCase()}-${date}-${lang}${process.env.OUT_SUFFIX || ''}.mp4`);
const r = run(['-y', ...inputs, '-filter_complex', g.join(';'), '-map', '[v]', '-map', `${iAudio}:a`, '-t', String(process.env.DBG_T || T), '-r', String(FPS),
  '-c:v', 'libx264', '-preset', process.env.PRESET || 'slow', '-crf', process.env.TG ? '20' : (process.env.CRF || '18'), '-maxrate', process.env.MAXRATE || '6500k', '-bufsize', '13000k', '-x264-params', 'aq-mode=3:aq-strength=1.1:deblock=-1,-1', '-profile:v', 'high', '-level', '4.2',
  // TG=1: Telegram bots upload at most 50 MB; cap the video rate so a 100 s Short stays about 42 MB (owner, 2026-11-27)
  ...(process.env.TG ? ['-maxrate', (process.env.TG_RATE || 3200) + 'k', '-bufsize', (process.env.TG_RATE || 3200) * 2 + 'k'] : []),
  '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart', mp4]);
if (r.status !== 0) { console.error(r.stderr.split('\n').slice(-25).join('\n')); process.exit(1); }
if (existsSync(poster)) {
  copyFileSync(poster, join(out, `cover.${lang}.jpg`));
  // the cover also travels inside the file (MP4 cover picture, no re-encode), for players and platforms that show it; it is not a frame of the video
  const withCover = join(out, '.tmp-cover.mp4');
  if (run(['-y', '-i', mp4, '-i', poster, '-map', '0', '-map', '1', '-c', 'copy', '-disposition:v:1', 'attached_pic', '-movflags', '+faststart', '-f', 'mp4', withCover]).status === 0) copyFileSync(withCover, mp4);
  rmSync(withCover, { force: true });
}
rmSync(tmp, { recursive: true, force: true });
console.log(clips.map((c) => `${c.n}: ${c.len.toFixed(1)} s from ${c.start.toFixed(1)}  levels ${c.lo.toFixed(0)}..${c.hi.toFixed(0)}  gain x${c.gain.toFixed(2)}`).join('\n'));
console.log(`${lang}: ${T.toFixed(1)} s -> ${mp4}`);
