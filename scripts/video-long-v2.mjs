// Builds one YouTube long video (1920x1080) of the Saturday blog in one language, in the NEW look (v2) of the Shorts, turned to the wide frame.
//   node scripts/video-long-v2.mjs video/audio/long/2026-12-19-harmonious-earth en
// The old long look stays in scripts/video-long.mjs.
// Needs: <story>/mix.<lang>[.<tag>].mp3 + timeline.<lang>[.<tag>].json, <story>/narration.<lang>.txt + narration.<lang>.mp3, <story>/headline.json,
//   the footage in video/footage/long/  (<story>/clips.json { "order": [...], "all": [...], "range": { "033": [from, to] } }; "all" = clips that are used in full first, e.g. the new ones),
//   the cover social-kit/blog/<date>/youtube-cover-<lang>-wide-1280x720.jpg, optional <story>/figures.json ({ "figures": [ { "text": "175x", "para": 2 } ] }; an essay has none)
// Writes: video/renders/Long/<story>/L-<date>-<lang>.mp4 and cover.<lang>.jpg
//
// LOOK (the one of scripts/video-short.mjs STYLE=v2, owner rules 2026-12-14..18, turned to 16:9 on 2026-12-18):
//   half colour (COLOR=0.5), footage cut into ~4 s shots at normal speed (a slight slow-down only if the clips are short) with a slow push-in and 0.4 s dissolves,
//   the equalizer hangs from the top edge, logo + name + site + slogan below it, a small headline while the voice announces the title and again before the end,
//   the spoken text TYPED letter by letter in ONE line inside a full-width band (90% black, thin cream lines at top and bottom): the text area is the MIDDLE THIRD
//   of the screen (640 px), the left third and the right third of the band stay empty (owner, 2026-12-18),
//   the cover is the first frame for 0.1 s, the end card comes with the closing sound.
// Env: MIX_TAG, COLOR, XF, SHOT, OVERSIZE (before the push-in, default 1.5), SLOW_MAX, PRESET, CRF, MAXRATE, DBG_T (quick test render of the first seconds), PLAN_ONLY=1 (only the footage check), NO_COVER
import sharp from 'sharp';
import { readFileSync, writeFileSync, readdirSync, mkdirSync, existsSync, copyFileSync, rmSync, statSync } from 'node:fs';
import { resolve, join, basename } from 'node:path';
import { createRequire } from 'node:module';
import { spawn, spawnSync } from 'node:child_process';

const require = createRequire(resolve('video/package.json'));
const ffmpeg = require('ffmpeg-static');

// ---- settings ------------------------------------------------------------------------------------
const W = 1920, H = 1080, FPS = 30;
const CREAM = '#f8fae5', SAND = '#b19470';          // brand colours (site tokens)
const TAG = process.env.MIX_TAG ? '.' + process.env.MIX_TAG : '';
const COLOR_K = +(process.env.COLOR ?? 0.5);          // share of the footage's own colour that is kept (0 = black and white, 1 = full colour)
const XF = +(process.env.XF || 0.4);                  // cross-dissolve between shots, seconds
const SHOT = +(process.env.SHOT || 4), OVS = +(process.env.OVERSIZE || 1.5), ZIN = 0.08;   // OVS = the picture is made bigger before the push-in (smooth, no jitter). NOT named OS: Windows has an env variable OS=Windows_NT
const SLOW_MAX = +(process.env.SLOW_MAX || 1.25);
const DBG = +(process.env.DBG_T || 0);
const LOW_T = 20, HIGH_T = 138, MAX_GAIN = 2.4;     // the one range every clip is brought to (video levels 16..235)
const FONT = 'assets/fonts-src/';
const SITE = 'deadearthmag.com';

const FACE = {
  en: { ls: 1, bs: 1, bold: ['Liberation Serif', FONT + 'LiberationSerif-Bold.ttf'], body: ['Liberation Serif', FONT + 'LiberationSerif-Regular.ttf'],
        name: 'DEADEARTH MAGAZINE', headPx: 152, headGap: -14 },
  fa: { ls: 0, bs: 1, bold: ['Estedad', FONT + 'Estedad-Bold.ttf'], body: ['Estedad', FONT + 'Estedad-Regular.ttf'],
        name: null, headPx: 131, headGap: -26 },
  ar: { ls: 0, bs: 0.92, bold: ['Noto Kufi Arabic', FONT + 'Kufi-700.ttf'], body: ['Noto Kufi Arabic', FONT + 'Kufi-400.ttf'],
        site: ['Noto Kufi Arabic', FONT + 'Kufi-700.ttf'], siteWeight: 'bold', name: null, headPx: 125, headGap: -34 },
};

// ---- arguments -------------------------------------------------------------------------------------
const story = resolve(process.argv[2] || '');
const lang = process.argv[3] || 'en';
if (!process.argv[2] || !existsSync(story) || !FACE[lang]) {
  console.error('Usage: node scripts/video-long-v2.mjs <story folder under video/audio/long> <lang>   (en, fa, ar)');
  process.exit(1);
}
const footageDir = resolve('video/footage/long');
let ORDER = readdirSync(footageDir).filter((n) => /^\d+\.(mp4|mov)$/i.test(n)).sort().map((n) => n.replace(/\.\w+$/, ''));
let RANGE = {}, ALL = [];
if (existsSync(join(story, 'clips.json'))) { const cj = JSON.parse(readFileSync(join(story, 'clips.json'), 'utf8')); ORDER = cj.order; RANGE = cj.range || {}; ALL = cj.all || []; }
const storyName = basename(story);                                 // 2026-12-19-harmonious-earth
const date = storyName.slice(0, 10);
const cover = resolve('social-kit/blog', date, `youtube-cover-${lang}-wide-1280x720.jpg`);
const tl = JSON.parse(readFileSync(join(story, `timeline.${lang}${TAG}.json`), 'utf8'));
const lines = JSON.parse(readFileSync(join(story, 'headline.json'), 'utf8'))[lang];
const meta = JSON.parse(readFileSync(`i18n/${lang}.json`, 'utf8')).meta;
const slogan = meta.slogan;
const audio = join(story, `mix.${lang}${TAG}.mp3`);
if (!existsSync(audio)) { console.error('missing: ' + audio); process.exit(1); }
if (!existsSync(cover)) console.warn('no cover yet (' + cover + '): the video is made without cover.' + lang + '.jpg');
const out = resolve('video/renders/Long', storyName); mkdirSync(out, { recursive: true });
const tmp = resolve(`video/.tmp-long-${lang}`); rmSync(tmp, { recursive: true, force: true }); mkdirSync(tmp, { recursive: true });

const run = (args) => spawnSync(ffmpeg, args, { encoding: 'utf8', maxBuffer: 1 << 28 });
const dur = (f) => { const m = /Duration: (\d+):(\d+):([\d.]+)/.exec(run(['-i', f]).stderr); return +m[1] * 3600 + +m[2] * 60 + +m[3]; };

// ---- the footage: lengths, cuts, shots ----------------------------------------------------------------
const body = tl.total;                               // the footage runs from the first frame to the end
const clipFile = (n) => join(footageDir, `${n}.${existsSync(join(footageDir, `${n}.mp4`)) ? 'mp4' : 'mov'}`);
const cacheFile = join(story, '.footage-cache.json');   // cuts and tone of a clip do not change: the next language reads them from here
const cache = existsSync(cacheFile) ? JSON.parse(readFileSync(cacheFile, 'utf8')) : {};
const keyOf = (n, extra = '') => { const st = statSync(clipFile(n)); return `${n}|${st.size}|${Math.round(st.mtimeMs)}${extra}`; };
const lens = ORDER.map((n) => (RANGE[n] ? RANGE[n][1] - RANGE[n][0] + 0.25 : dur(clipFile(n))));   // a clip with a range counts only for that part
const caps = lens.map((l) => l - 0.25);
// footage that has hard cuts inside it must never put a shot over a cut = a jump from one scene to the next
const cutsOf = (n) => {
  const key = keyOf(n, '|cuts'); if (cache[key]) return cache[key];
  return (cache[key] = [...(run(['-hide_banner', '-i', clipFile(n), '-vf', "scale=320:-1,select='gt(scene,0.25)',showinfo", '-f', 'null', '-']).stderr || '').matchAll(/pts_time:([\d.]+)/g)].map((m) => +m[1]));
};
const segsOf = ORDER.map((n, i) => {                                // the parts of each clip between its cuts (a little away from the cut on both sides)
  const rs = RANGE[n] ? RANGE[n][0] : 0, re = rs + caps[i];
  const cuts = cutsOf(n).filter((t) => t > rs + 0.3 && t < re - 0.3);
  if (cuts.length) console.log(`${n}: cuts at ${cuts.map((t) => t.toFixed(2)).join(', ')} s - the shots keep away from them`);
  const b = [rs, ...cuts, re], o = [];
  for (let q = 0; q + 1 < b.length; q++) o.push([b[q] + (q ? 0.1 : 0), b[q + 1] - (q + 2 < b.length ? 0.15 : 0)]);
  return o;
});
writeFileSync(cacheFile, JSON.stringify(cache));

const nShots = Math.ceil((body - XF) / (SHOT - XF));
const sLen = (body + (nShots - 1) * XF) / nShots;                  // exact length: the dissolves add up to the video length
const maxFor = (slow) => segsOf.map((sg) => sg.reduce((t, [x, y]) => t + Math.max(0, Math.floor((y - x) / (sLen / slow) + 1e-9)), 0));
let SLOW = 1;
while (maxFor(SLOW).reduce((a, b) => a + b, 0) < nShots && SLOW < 1.6) SLOW += 0.01;
const maxK = maxFor(SLOW);
const have = caps.reduce((a, b) => a + b, 0), need = nShots * sLen - (nShots - 1) * XF;
console.log(`${lang}: voice ${body.toFixed(1)} s -> ${nShots} shots of ${sLen.toFixed(2)} s, footage ${have.toFixed(1)} s of ${ORDER.length} clips, needed ${need.toFixed(1)} s at normal speed -> speed ${(100 / SLOW).toFixed(1)} %`);
if (maxK.reduce((a, b) => a + b, 0) < nShots || SLOW > SLOW_MAX + 1e-9) {
  console.error(`the footage is too short for the shots: ${have.toFixed(1)} s of clips, about ${need.toFixed(1)} s needed. Add clips, or SLOW_MAX=${SLOW.toFixed(2)}`); process.exit(1);
}
if (SLOW > 1.005) console.log('shots slowed down to ' + (100 / SLOW).toFixed(1) + ' % speed');
// who gets how many shots: the clips of "all" (the new footage) are used up to their room first, the others share the rest by the length of their footage
const pri = ORDER.map((n) => ALL.includes(n));
const k = ORDER.map(() => 0);
let priRoom = 0; pri.forEach((p, i) => { if (p) priRoom += maxK[i]; });
const sumRest = caps.reduce((a, c, i) => a + (pri[i] ? 0 : c), 0);
if (priRoom >= nShots) {                                           // the new footage alone is enough: share the shots among it by length
  const sumPri = caps.reduce((a, c, i) => a + (pri[i] ? c : 0), 0);
  caps.forEach((c, i) => { if (pri[i]) k[i] = Math.min(maxK[i], Math.floor((nShots * c) / sumPri)); });
} else {
  pri.forEach((p, i) => { if (p) k[i] = maxK[i]; });
  const left = nShots - priRoom;
  caps.forEach((c, i) => { if (!pri[i]) k[i] = Math.min(maxK[i], Math.floor((left * c) / Math.max(sumRest, 1e-9))); });
}
while (k.reduce((a, b) => a + b, 0) < nShots) {                    // the rest goes to the clips with the most room left
  let bi = -1; caps.forEach((c, i) => { if (k[i] < maxK[i] && (bi < 0 || (maxK[i] - k[i]) * c > (maxK[bi] - k[bi]) * caps[bi])) bi = i; });
  if (bi < 0) break; k[bi]++;
}
console.log('shots per clip: ' + ORDER.map((n, i) => `${n}:${k[i]}/${maxK[i]}`).join(' '));
if (process.env.PLAN_ONLY) process.exit(0);

function levels(file, start, len) {                  // 10th and 90th percentile of the luma, mean over the part used
  const r = run(['-ss', String(start), '-t', String(len), '-i', file, '-vf', 'fps=3,scale=640:-2,format=yuv420p,signalstats,metadata=print:file=-', '-f', 'null', '-']);
  const txt = (r.stdout || '') + (r.stderr || '');
  const pick = (q) => { const v = [...txt.matchAll(new RegExp(`lavfi\\.signalstats\\.${q}=([\\d.]+)`, 'g'))].map((m) => +m[1]); return v.reduce((a, b) => a + b, 0) / v.length; };
  return { lo: pick('YLOW'), hi: pick('YHIGH') };
}
function clipTone(n, file, start, len) {
  const key = keyOf(n, `|tone|${start.toFixed(2)}|${len.toFixed(2)}`);
  const { lo, hi } = cache[key] || (cache[key] = levels(file, start, len));
  const gain = Math.min(MAX_GAIN, (HIGH_T - LOW_T) / Math.max(12, hi - lo));
  return { n, file, start, len, lo, hi, gain };
}
let clips = [];                                                    // the shots, in the order of the clips
const srcLen = sLen / SLOW;
const wantShots = DBG ? Math.ceil((DBG - XF) / (sLen - XF)) + 1 : Infinity;
ORDER.forEach((n, i) => {
  const kk = k[i]; if (!kk || clips.length >= wantShots) return;
  const file = clipFile(n), rs = RANGE[n] ? RANGE[n][0] : 0, avail = caps[i];
  const tone = clipTone(n, file, rs, avail);                       // one tone for the whole clip, so its shots match
  const sg = segsOf[i].map(([x, y]) => ({ x, y, cap: Math.max(0, Math.floor((y - x) / srcLen + 1e-9)), m: 0 }));   // shots per part: by room, none over a cut
  for (let j = 0; j < kk; j++) { let bi = -1; sg.forEach((q, t) => { if (q.m < q.cap && (bi < 0 || (q.cap - q.m) * (q.y - q.x) > (sg[bi].cap - sg[bi].m) * (sg[bi].y - sg[bi].x))) bi = t; }); sg[bi].m++; }
  sg.forEach((q) => { for (let j = 0; j < q.m; j++) clips.push({ ...tone, start: q.x + (q.m === 1 ? (q.y - q.x - srcLen) / 2 : (j * (q.y - q.x - srcLen)) / (q.m - 1)), len: srcLen }); });
});
if (DBG) clips = clips.slice(0, wantShots);
writeFileSync(cacheFile, JSON.stringify(cache));
console.log(`v2: ${clips.length} shots of ${sLen.toFixed(2)} s from ${ORDER.length} clips`);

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
const blank = { create: { width: W, height: H, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } };
const frame = (layers, top) => sharp(blank).composite(layers.map((l) => ({ ...l, top: l.top + top }))).png();
const logoSvg = readFileSync('brand/logo-cream.svg');
const logo = (h) => sharp(logoSvg, { density: 300 }).resize({ height: h }).png().toBuffer();

// top block: logo, name, website, slogan (small, always there), below the equalizer that hangs from the top edge
const EQ_H = 140, TOP_Y = EQ_H + 24;
const top = await stack([
  { buf: await logo(84), gap: 22 },
  { buf: await text(brand, { font: f.bold, weight: 'bold', px: 30 * f.bs, color: CREAM, spacing: 8 * f.ls }), gap: 14 },
  { buf: await text(SITE, { font: f.site || f.body, weight: f.siteWeight, px: 27, color: SAND, spacing: 3 }), gap: 20 },
  { buf: await text(slogan, { font: f.body, px: 28 * f.bs, color: CREAM, alpha: '94%', spacing: f.ls }) },
]);
await frame(top.layers, TOP_Y).toFile(join(tmp, 'top.png'));

// headline: small, bold, sand (v2); made smaller step by step if the words would be too wide or too tall
const HS = 0.46, HCY = TOP_Y + top.height + 96, HEAD_MAX = 260;
let hs;
for (const kk of [1, 0.9, 0.8, 0.72, 0.64, 0.58]) {
  const head = [];
  for (const l of lines) {
    let b = await text(l, { font: f.bold, weight: 'bold', px: Math.round(f.headPx * kk * HS), color: SAND, width: W - 300, lineGap: Math.round(f.headGap * kk * HS) });
    const d = await dims(b);
    if (d.w > W - 300) b = await sharp(b).resize({ width: W - 300 }).png().toBuffer();
    head.push({ buf: b, gap: Math.round(30 * HS) });
  }
  hs = await stack(head);
  if (hs.height <= HEAD_MAX) { if (kk < 1) console.log(`headline: long words, size x${kk}`); break; }
}
const PAD = 120;                                      // the words sit on a canvas with empty room around them, so the blur of the halo fades out by itself
const wordsCanvas = await sharp({ create: { width: W, height: Math.ceil(hs.height) + 2 * PAD, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
  .composite(hs.layers.map((l) => ({ ...l, top: l.top + PAD }))).png().toBuffer();
const haloAlpha = await sharp(wordsCanvas).extractChannel('alpha').blur(9).png().toBuffer();   // pure black halo from the blurred outline
const shadow = await sharp({ create: { width: W, height: Math.ceil(hs.height) + 2 * PAD, channels: 3, background: '#000' } }).joinChannel(haloAlpha).png().toBuffer();
const headTop = Math.round(HCY - hs.height / 2) - PAD;
await sharp(blank).composite([{ input: shadow, top: headTop, left: 0 }, { input: shadow, top: headTop, left: 0 }, { input: wordsCanvas, top: headTop, left: 0 }])
  .png().toFile(join(tmp, 'head.png'));

// end card: the same block, bigger, in the middle
const end = await stack([
  { buf: await logo(190), gap: 44 },
  { buf: await text(brand, { font: f.bold, weight: 'bold', px: 52 * f.bs, color: CREAM, spacing: 12 * f.ls }), gap: 22 },
  { buf: await text(SITE, { font: f.site || f.body, weight: f.siteWeight, px: 40, color: SAND, spacing: 4 }), gap: 36 },
  { buf: await text(slogan, { font: f.body, px: 40 * f.bs, color: CREAM, alpha: '92%', spacing: f.ls, width: 1300, lineGap: 8 }) },
]);
await frame(end.layers, Math.round(H / 2 - end.height / 2 - 20)).toFile(join(tmp, 'end.png'));

// soft darkening: top for the logo, bottom for the words, a little all over
const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}"><defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1">
  <stop offset="0" stop-color="#000" stop-opacity="0.62"/><stop offset="0.3" stop-color="#000" stop-opacity="0.26"/>
  <stop offset="0.5" stop-color="#000" stop-opacity="0.36"/><stop offset="0.75" stop-color="#000" stop-opacity="0.48"/>
  <stop offset="1" stop-color="#000" stop-opacity="0.7"/></linearGradient></defs><rect width="${W}" height="${H}" fill="url(#g)"/></svg>`;
await sharp(Buffer.from(svg)).png().toFile(join(tmp, 'shade.png'));

// equalizer: slim rounded bars, drawn from the real spectrum of the finished sound; here they hang from the top edge (turned upside down in the picture graph)
const BARS = 96, SLOT = W / BARS, BW = 10;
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
  const pcmBuf = spawnSync(ffmpeg, ['-v', 'error', '-i', file, '-ac', '1', '-ar', '16000', '-f', 'f32le', '-'], { maxBuffer: 1 << 29 }).stdout;
  const pcm = new Float32Array(pcmBuf.buffer.slice(pcmBuf.byteOffset, pcmBuf.byteOffset + pcmBuf.length - (pcmBuf.length % 4)));
  const N = 1024, SRATE = 16000, hann = Float32Array.from({ length: N }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N));
  const edge = (i) => 90 * (7500 / 90) ** (i / BARS), binHz = SRATE / N;
  const db = [];
  for (let q = 0; q < frames; q++) {                  // spectrum of every video frame, in dB, BARS log-spaced bands
    const c = Math.round((q / FPS) * SRATE), re = new Float64Array(N), im = new Float64Array(N);
    for (let i = 0; i < N; i++) re[i] = (pcm[c - N / 2 + i] || 0) * hann[i];
    fft(re, im);
    const row = [];
    for (let b = 0; b < BARS; b++) {
      const lo = Math.floor(edge(b) / binHz), hi = Math.max(lo + 1, Math.ceil(edge(b + 1) / binHz));
      let s = 0; for (let z = lo; z < hi; z++) s += Math.hypot(re[z], im[z]);
      row.push(20 * Math.log10(s / (hi - lo) + 1e-6));
    }
    db.push(row);
  }
  const sorted = db.flat().sort((a, b) => a - b), ref = sorted[Math.floor(sorted.length * 0.97)];
  const RNG = 40, prev = new Float32Array(BARS);
  const buf = new Uint8Array(W * EQ_H);
  const ff = spawn(ffmpeg, ['-y', '-f', 'rawvideo', '-pix_fmt', 'gray', '-s', `${W}x${EQ_H}`, '-r', String(FPS), '-i', '-',
    '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '10', '-pix_fmt', 'yuv420p', outFile], { stdio: ['pipe', 'ignore', 'ignore'] });
  const done = new Promise((res) => ff.on('close', res));
  for (let q = 0; q < frames; q++) {
    const raw = db[q].map((d) => Math.min(1, Math.max(0, (d - (ref - RNG)) / RNG) ** 1.5));
    const sm = raw.map((v, i) => 0.25 * (raw[i - 1] ?? v) + 0.5 * v + 0.25 * (raw[i + 1] ?? v));
    buf.fill(0);
    for (let b = 0; b < BARS; b++) {
      prev[b] = Math.max(sm[b], prev[b] * 0.86);      // quick up, slow down: calm movement
      const h = Math.round(5 + prev[b] * (EQ_H - 16)), x0 = Math.round(b * SLOT + (SLOT - BW) / 2), r = BW / 2;
      for (let y = EQ_H - h; y < EQ_H; y++) {
        for (let x = 0; x < BW; x++) {
          const dy = y - (EQ_H - h + r), dx = x + 0.5 - r;
          if (dy > 0 || dx * dx + dy * dy <= r * r) buf[y * W + x0 + x] = 255;   // round top
        }
      }
    }
    if (!ff.stdin.write(buf)) await new Promise((res) => ff.stdin.once('drain', res));
  }
  ff.stdin.end(); await done;
}
await equalizer(audio, Math.ceil((DBG ? Math.min(tl.total, DBG + 1) : tl.total) * FPS), join(tmp, 'eqbars.mp4'));
console.log('equalizer done');

// ---- the spoken sentences in a thin frame, typed letter by letter -------------------------------------------------
// The band is full width, 90% black, with thin lines at top and bottom. The TEXT sits only in the middle third of the screen (the left and right thirds stay empty).
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const BOX_W = Math.round(W / 3), BOX_X = Math.round((W - BOX_W) / 2), BOX_H = 112, BOX_Y = 796;
const strip = (s) => s.replace(/[\u064B-\u0650\u0652\u0670]/g, '');   // the vowel marks that help the voice (kasra, fatha ...) are not shown on the screen; shadda stays
const splitPars = (t) => t.split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean).map((p) => p.split(/(?<=[.!?؟]["”»)]?)\s+/).map((s) => s.trim()).filter(Boolean));
const spoken = splitPars(strip(readFileSync(join(story, `narration.${lang}.txt`), 'utf8')));
const sp = spoken.flat(), parOf = spoken.flatMap((p, pi) => p.map(() => pi));
const scrFile = join(story, `screen.${lang}.txt`);
let screen = existsSync(scrFile) ? splitPars(readFileSync(scrFile, 'utf8')).flat() : null;
if (screen && screen.length !== sp.length) { console.warn(`screen.${lang}.txt has ${screen.length} sentences, the narration ${sp.length}: the spoken text is shown instead`); screen = null; }
if (!screen) screen = sp;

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
let segs = [{ file: 'blank.png', from: 0 }], n = 0;                   // { file, from }: what the band shows from that second
const sentStart = [], LIMIT = DBG ? DBG + 3 : Infinity;
for (let i = 0; i < sp.length; i++) {
  const a = rawStart + (i === 0 ? 0 : starts[i]), e = rawStart + ends[i];
  sentStart.push(a);
  if (a > LIMIT) continue;
  const words = strip(screen[i]).split(/\s+/).filter(Boolean), ls = await wrap(words);
  const chW = (c, s, j) => (/[0-9٠-٩۰-۹]/.test(c) ? 4.5 : c === '.' && /\d/.test(s[j - 1] || '') && /\d/.test(s[j + 1] || '') ? 4 : /[,;:،؛]/.test(c) ? 4 : 1);
  const lineStr = ls.map((l) => l.join(' ')), tot = lineStr.reduce((x, s) => x + [...s].reduce((q, c, j) => q + chW(c, s, j), 0) + 1, 0);
  let acc = 0;
  for (const s of lineStr) {
    // a bar '|' is drawn with the line and cut off again: it reaches from the highest to the lowest letter, so every line has the same height and sits at the same place
    const g = await subText('|' + s), gd = await dims(g), cut = Math.max(0, gd.w - (await wid(s)));
    const fd = { w: gd.w - cut, h: gd.h }, full = await sharp(g).extract({ left: RTL ? 0 : cut, top: 0, width: fd.w, height: fd.h }).png().toBuffer(), chars = [...s];
    const topY = Math.max(0, Math.round((BOX_H - fd.h) / 2)), x0 = RTL ? BOX_X + BOX_W - 40 - fd.w : BOX_X + 40;
    let prefix = '';
    for (let j = 0; j < chars.length; j++) {
      prefix += chars[j];
      const from = a + ((e - a) * acc) / tot; acc += chW(chars[j], s, j);
      if (chars[j] === ' ' && j < chars.length - 1) continue;        // a space alone shows nothing new
      const pw = j === chars.length - 1 ? fd.w : Math.min(fd.w, await wid(prefix));
      if (pw < 1) continue;
      const part = await sharp(full).extract({ left: RTL ? fd.w - pw : 0, top: 0, width: pw, height: fd.h }).png().toBuffer();
      const file = `w-${String(n++).padStart(5, '0')}.png`;
      await sharp(frameBase).composite([{ input: part, left: Math.max(0, Math.round(RTL ? x0 + fd.w - pw : x0)), top: topY }]).png().toFile(join(tmp, file));
      segs.push({ file, from });
    }
    acc += 1;
  }
}
segs.push({ file: 'blank.png', from: rawStart + dRaw });
segs = segs.filter((s, i) => i === segs.length - 1 || segs[i + 1].from - s.from >= 1 / FPS);   // steps closer than one frame: keep only the last of them
const lines2 = [];
segs.forEach((s, i) => { const to = i + 1 < segs.length ? segs[i + 1].from : tl.total; lines2.push(`file '${join(tmp, s.file).replace(/\\/g, '/').replace(/'/g, "'\\''")}'`, `duration ${Math.max(0.001, to - s.from).toFixed(4)}`); });
lines2.push(lines2[lines2.length - 2]);                               // the concat list needs the last file once more
writeFileSync(join(tmp, 'box.txt'), lines2.join('\n') + '\n');
const boxList = join(tmp, 'box.txt');
console.log(`screen text: ${sp.length} sentences, ${segs.length} typed steps`);

// the title shows while the voice announces it (the sentence that starts the 2nd paragraph), and again before the end
const annIdx = parOf.indexOf(1), annA = annIdx >= 0 ? sentStart[annIdx] : 6, annE = annIdx >= 0 ? rawStart + ends[annIdx] : 12;
const headEnd = annE + 1.6;

// optional key figures (an essay has none): <story>/figures.json, shown from the paragraph they belong to
const figs = [];
const figFile = join(story, 'figures.json');
if (existsSync(figFile)) {
  const fl = JSON.parse(readFileSync(figFile, 'utf8')).figures;
  const FIG_CY = 540, DOT_Y = 640;
  const parStart = (p) => sentStart[parOf.indexOf(p - 1)] ?? 0;
  for (let q = 0; q < fl.length; q++) {
    let fb = await text(esc(fl[q].text), { font: f.bold, weight: 'bold', px: 250, color: SAND, width: 3000 });
    let d = await dims(fb);
    if (d.w > W - 480) { fb = await sharp(fb).resize({ width: W - 480 }).png().toBuffer(); d = await dims(fb); }
    const words = await sharp(blank).composite([{ input: fb, left: Math.round((W - d.w) / 2), top: Math.round(FIG_CY - d.h / 2) }]).png().toBuffer();
    const ha = await sharp(words).extractChannel('alpha').blur(14).png().toBuffer();
    const sh = await sharp({ create: { width: W, height: H, channels: 3, background: '#000' } }).joinChannel(ha).png().toBuffer();
    const dots = fl.map((_, j) => { const cx = W / 2 + (j - (fl.length - 1) / 2) * 48; return j === q ? `<circle cx="${cx}" cy="${DOT_Y}" r="9" fill="${SAND}"/>` : `<circle cx="${cx}" cy="${DOT_Y}" r="8" fill="none" stroke="#f8fae5" stroke-opacity="0.55" stroke-width="3"/>`; }).join('');
    const dotsSvg = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">${dots}</svg>`);
    await sharp(blank).composite([{ input: sh }, { input: sh }, { input: words }, { input: dotsSvg }]).png().toFile(join(tmp, `fig${q}.png`));
    figs.push({ text: fl[q].text, from: q === 0 ? 0.3 : parStart(fl[q].para) - 0.05 });
  }
  figs.forEach((q, i) => { q.to = i + 1 < figs.length ? figs[i + 1].from + 0.35 : tl.closeStart - 0.3; });
  console.log('key figures: ' + figs.map((q) => `${q.text} @${q.from.toFixed(1)}s`).join(', '));
}

// ---- the picture: ffmpeg ------------------------------------------------------------------------------------
const T = tl.total, fade = (st, d) => `fade=t=in:st=${st.toFixed(3)}:d=${d}:alpha=1`, fadeOut = (st, d) => `fade=t=out:st=${st.toFixed(3)}:d=${d}:alpha=1`;
const inputs = [];
for (const c of clips) inputs.push('-ss', c.start.toFixed(3), '-t', c.len.toFixed(3), '-i', c.file);
// a still picture is read ONE time and repeated inside the filter graph (same pixels, no PNG decode on every frame)
const still = (p) => inputs.push('-framerate', String(FPS), '-i', p);
const rep = (i, fmt) => `[${i}:v]format=${fmt},loop=loop=-1:size=1:start=0,setpts=N,trim=end=${T}`;
for (const p of ['shade', 'top', 'head', 'end', 'eqmask']) still(join(tmp, `${p}.png`));
inputs.push('-i', join(tmp, 'eqbars.mp4'));
figs.forEach((q, i) => still(join(tmp, `fig${i}.png`)));
inputs.push('-f', 'concat', '-safe', '0', '-i', boxList);
inputs.push('-i', audio);
const iShade = clips.length, iTop = iShade + 1, iHead = iShade + 2, iEnd = iShade + 3, iEqMask = iShade + 4, iEqBars = iShade + 5;
const iFig0 = iShade + 6, iBox = iFig0 + figs.length, iAudio = iBox + 1, iCover = iAudio + 1;
// the cover is the very first frame (so the platforms pick it up) and fades into the footage; the sound is not delayed (owner, 2026-10-31)
const COVER_HOLD = 0.1, COVER_FADE = 0.5;
const withCover = existsSync(cover) && !process.env.NO_COVER;
if (withCover) inputs.push('-loop', '1', '-framerate', String(FPS), '-t', String(COVER_HOLD + COVER_FADE + 0.5), '-i', cover);

const g = [];
const OW = Math.round((W * OVS) / 2) * 2, OH = Math.round((H * OVS) / 2) * 2, nf = Math.round(sLen * FPS), ck = `128+(val-128)*${COLOR_K}`;
clips.forEach((c, i) => {   // a shot: bigger picture, slow push-in 1.00 -> 1.08, the same tone range, half of the colour
  const expr = `clip((val-${c.lo.toFixed(1)})*${c.gain.toFixed(3)}+${LOW_T},16,235)`;
  // smooth motion: the frame rate is converted by blending neighbour frames (no repeated frames = no hitching),
  // and the push-in is a sub-pixel perspective warp with cubic sampling (zoompan rounds to whole pixels = jumping)
  const Zx = `(1+${ZIN}*min(on/${nf}\\,1))`;
  const psp = `perspective=x0='W/2-W/2/${Zx}':y0='H/2-H/2/${Zx}':x1='W/2+W/2/${Zx}':y1='H/2-H/2/${Zx}':x2='W/2-W/2/${Zx}':y2='H/2+H/2/${Zx}':x3='W/2+W/2/${Zx}':y3='H/2+H/2/${Zx}':eval=frame:interpolation=cubic`;
  g.push(`[${i}:v]setpts=PTS*${SLOW.toFixed(5)},framerate=fps=${FPS}:interp_start=0:interp_end=255:scene=100,format=yuv420p,crop=w='min(iw\\,ih*${W}/${H})':h='min(ih\\,iw*${H}/${W})':x='(iw-ow)/2':y='(ih-oh)/2',scale=${OW}:${OH}:flags=lanczos,setsar=1,`
    + `${psp},scale=${W}:${H}:flags=lanczos,setsar=1,format=yuv420p,lutyuv=y='${expr}':u='${ck}':v='${ck}',format=yuv420p,setpts=PTS-STARTPTS,settb=1/15360[c${i}]`);
});
let acc = 'c0', sum = clips[0].len * SLOW;
for (let i = 1; i < clips.length; i++) {
  const off = sum - i * XF;
  g.push(`[${acc}][c${i}]xfade=transition=fade:duration=${XF}:offset=${off.toFixed(3)}[x${i}]`);
  acc = `x${i}`; sum += clips[i].len * SLOW;
}
const card = tl.hitClose + 0.15;                      // the end card comes in with the closing sound
g.push(
  `[${acc}]format=yuv420p[body]`,
  `${rep(iShade, 'yuva420p')}[shade]`,
  `color=c=black:s=${W}x${H}:r=${FPS}:d=${T},format=yuva420p,${fade(tl.closeStart, 1.4)},colorchannelmixer=aa=0.5[dim]`,
  `${rep(iTop, 'yuva420p')},${fade(0.4, 0.9)},${fadeOut(tl.closeStart - 0.3, 0.6)}[top]`,
  // the small headline: while the voice announces the title, and again in the last 5 seconds of the voice
  `${rep(iHead, 'yuva420p')},split=2[hA][hB]`,
  `[hA]${fade(0.4, 0.6)},${fadeOut(headEnd - 0.6, 0.6)}[head1]`,
  `[hB]${fade(tl.voiceEnd - 5, 0.5)},${fadeOut(tl.voiceEnd - 0.9, 0.5)}[head2]`,
  `${rep(iEnd, 'yuva420p')},${fade(card, 1.0)}[end]`,
  ...figs.map((q, i) => `${rep(iFig0 + i, 'yuva420p')},${fade(q.from, 0.35)},${fadeOut(q.to - 0.35, 0.35)}[fig${i}]`),
  `[${iBox}:v]fps=${FPS},format=yuva420p,${fade(tl.voiceStart, 0.4)},${fadeOut(tl.voiceEnd - 0.4, 0.4)}[box]`,
  // the equalizer hangs from the top edge: the same bars, turned upside down
  `[${iEqBars}:v]fps=${FPS},format=gray,setsar=1[eqraw]`, `${rep(iEqMask, 'gray')}[eqm]`,
  `[eqraw][eqm]blend=all_mode=multiply,gblur=sigma=2.2,format=gray,lut=y='if(lt(val,24),0,(val-24)*255/231)',vflip[eqg]`,
  `color=c=0xf8fae5:s=${W}x${EQ_H}:r=${FPS}:d=${T},format=rgba[eqc]`,
  `[eqc][eqg]alphamerge,colorchannelmixer=aa=0.4,${fade(tl.hitOpen + 0.4, 1.0)}[eq]`,
  `[body][shade]overlay=0:0:format=auto[b]`, `[b][dim]overlay=0:0:format=auto[c0]`, `[c0][eq]overlay=0:0:format=auto[ce]`,
  `[ce][top]overlay=0:0:format=auto[l0]`, `[l0][head1]overlay=0:0:format=auto[l1]`, `[l1][head2]overlay=0:0:format=auto[l2]`,
);
let cur = 'l2';
figs.forEach((q, i) => { g.push(`[${cur}][fig${i}]overlay=0:0:format=auto[m${i}]`); cur = `m${i}`; });
g.push(`[${cur}][box]overlay=0:${BOX_Y}:format=auto[mb]`, `[mb][end]overlay=0:0:format=auto[f]`,
  ...(withCover ? [`[${iCover}:v]scale=${W}:${H},format=yuva420p,${fadeOut(COVER_HOLD, COVER_FADE)}[cov]`, `[f][cov]overlay=0:0:format=auto:eof_action=pass[g2]`] : [`[f]null[g2]`]),
  `[g2]format=yuv420p,fade=t=out:st=${(T - 1.5).toFixed(3)}:d=1.5[v]`);
const graphFile = join(tmp, 'graph.txt');
writeFileSync(graphFile, g.join(';\n') + '\n');    // the graph is long (one chain per shot): it goes through a file, not the command line

const mp4 = DBG ? join(out, `dbg-long-v2-${lang}.mp4`) : join(out, `L-${date}-${lang}.mp4`);
const progFile = resolve(`video/.progress-long-${lang}.txt`); rmSync(progFile, { force: true });
const args = ['-y', ...inputs, '-filter_complex_script', graphFile, '-map', '[v]', '-map', `${iAudio}:a`, '-t', String(DBG || T), '-r', String(FPS),
  '-c:v', 'libx264', '-preset', process.env.PRESET || 'veryfast', '-crf', process.env.CRF || '18', '-maxrate', process.env.MAXRATE || '9000k', '-bufsize', '18000k',
  '-x264-params', 'aq-mode=3:aq-strength=1.1:deblock=-1,-1', '-profile:v', 'high', '-level', '4.2',
  '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart', '-progress', progFile, '-nostats', mp4];
console.log(`ffmpeg starts (${clips.length} shots)  progress: ${progFile}`);
const r = await new Promise((res) => {
  const p = spawn(ffmpeg, args, { stdio: ['ignore', 'ignore', 'pipe'] }); let err = '';
  p.stderr.on('data', (d) => { err = (err + d).slice(-8000); });
  p.on('close', (code) => res({ status: code, stderr: err }));
});
if (r.status !== 0) { console.error(r.stderr.split('\n').slice(-25).join('\n')); process.exit(1); }
if (!DBG && existsSync(cover)) copyFileSync(cover, join(out, `cover.${lang}.jpg`));
rmSync(tmp, { recursive: true, force: true });
console.log(clips.map((c) => `${c.n}: ${c.len.toFixed(1)} s from ${c.start.toFixed(1)}  levels ${c.lo.toFixed(0)}..${c.hi.toFixed(0)}  gain x${c.gain.toFixed(2)}`).join('\n'));
console.log(`${lang}: ${T.toFixed(1)} s -> ${mp4}`);
