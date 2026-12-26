// SIMPLE article poster for the Saturday blog (owner, 2026-10-30): different from the news frame, only logo + title + slogan over a full-bleed photo.
// Fonts as the news poster: Liberation Serif Bold title, thinned Liberation Serif Regular slogan; Estedad / Noto Kufi for fa / ar.
//
//   node scripts/media-blog-simple.mjs [lang] [shape]     (edit LANG below for a new article); shapes: wide (website), yt (YouTube 1280x720), short (YouTube Short 1080x1920)
//
// Output (brand/social): blog-<SLUG>-<lang>-<wide|yt|short>-<W>x<H>.jpg, copied to KIT as poster-<lang>-<shape>-<W>x<H>.jpg (owner rule: save in the related path)
import sharp from 'sharp';
import { readFile, mkdir, copyFile } from 'node:fs/promises';
import { OUT } from './lib/earth-media.mjs';

const SLUG = 'gracious-earth';
const PHOTO = 'assets/media/gracious-earth-source.jpg';
const KIT = 'social-kit/blog/2026-12-26';
const CREAM = '#f8fae5', SAND = '#b19470';
const F = 'assets/fonts-src/';

const LANG = {
  en: { thin: 2.2, family: 'Liberation Serif', bold: F + 'LiberationSerif-Bold.ttf', reg: F + 'LiberationSerif-Regular.ttf',
        a: 'The Gracious', b: 'Earth', sloA: 'The Earth pays first.', sloB: 'We pay last.', hs: 1 },
  fa: { family: 'Estedad', bold: F + 'Estedad-Bold.ttf', reg: F + 'Estedad-Regular.ttf',
        a: 'زمین', b: 'بخشنده', sloA: 'اول زمین بهاش رو می‌ده.', sloB: 'آخرش خودمون.', hs: 0.9 },
  ar: { family: 'Noto Kufi Arabic', bold: F + 'Kufi-700.ttf', reg: F + 'Kufi-400.ttf',
        a: 'الأرض', b: 'السمحة', sloA: 'تدفع الأرض أولًا،', sloB: 'ونحن في النهاية.', hs: 0.85 },
};

async function text(markup, { fontfile, family, px, color, width, weight = 'bold' }) {
  const size = Math.round(px * 72 / 96 * 1024);
  const m = `<span font_family="${family}" font_weight="${weight}" size="${size}" foreground="${color}">${markup}</span>`;
  return sharp({ text: { text: m, fontfile, width, dpi: 96, align: 'centre', rgba: true } }).png().toBuffer();
}
const SS = 3;
async function thinText(markup, { fontfile, family, px, color, width, thin }) {
  const size = Math.round(px * SS * 72 / 96 * 1024);
  const raw = await sharp({ text: { text: `<span font_family="${family}" size="${size}" foreground="#fff">${markup}</span>`, fontfile, width: width * SS, dpi: 96, align: 'centre', rgba: true } }).png().toBuffer();
  const pad = SS * 10;
  const big = await sharp(raw).extend({ left: pad, right: pad, background: { r: 0, g: 0, b: 0, alpha: 0 } }).png().toBuffer();
  const k = thin * px / 96 * SS / 2;
  const a = await sharp(big).extractChannel(3).blur(k).threshold(Math.round(128 + k * 14)).png().toBuffer();
  const { width: bw, height: bh } = await sharp(a).metadata();
  const mask = await sharp(a).resize(Math.round(bw / SS), Math.round(bh / SS), { kernel: 'lanczos3' }).png().toBuffer();
  return sharp({ create: { width: Math.round(bw / SS), height: Math.round(bh / SS), channels: 3, background: color } }).joinChannel(mask).png().toBuffer();
}
const sz = async (b) => { const { width, height } = await sharp(b).metadata(); return { w: width, h: height }; };

const logoSvg = await readFile('brand/logo-cream.svg');
const logo = (h) => sharp(logoSvg, { density: 300 }).resize({ height: h }).png().toBuffer();

// Poster finish (shapes with `pattern: true`: website poster + YouTube long cover): a short sand rule centred between the title and the slogan, nothing else.
// The owner rejected every pattern on 2026-12-26: the logo grid over the photo, a logo texture in the bottom band, one giant faint logo, and a column of faded logos. Do not bring a pattern back.
function finish(W, H, ruleY) {
  const k = W / 1280;
  return Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}"><rect x="${(W / 2 - 36 * k).toFixed(1)}" y="${ruleY}" width="${(72 * k).toFixed(1)}" height="${(2 * k).toFixed(1)}" fill="${SAND}"/></svg>`);
}

// kit = file name in the kit folder; band = tall shape: photo scaled to height ph, window centred on the sun, faded into the page colour at top and bottom
const SHAPES = {
  wide:  { pos: 'centre', zoom: 1.2, minScale: 1.0, pattern: true, stops: [[0,0.5],[0.14,0.1],[0.5,0],[0.66,0.26],[0.78,0.66],[1,0.9]], W: 1920, H: 1080, logoH: 56, logoY: 46, titleY: 745, titlePx: 150, sloY: 975, sloPx: 30, kit: 'poster-%L-wide-1920x1080.jpg' },
  yt:    { pos: 'centre', W: 1280, H: 720, logoH: 38, logoY: 30, titleY: 497, titlePx: 100, sloY: 650, sloPx: 20, pattern: true, kit: 'youtube-cover-%L-wide-1280x720.jpg' },
  short: { fx: 0.5, zoom: 1.0, W: 1080, H: 1920, logoH: 58, logoY: 200, titleY: 1190, titlePx: 118, sloY: 1395, sloPx: 30, fill: true, kit: 'poster-%L-short-1080x1920.jpg' },
};
// Darkening only: soft top for the logo, strong bottom for the title (the Earth is already dark there).
const STOPS = [[0, 0.55], [0.15, 0.12], [0.42, 0], [0.58, 0.45], [0.72, 0.8], [1, 0.92]];
const grad = (W, H, stops, color = '#000') => Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">
  <defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1">${stops.map(([o, a]) => `<stop offset="${o}" stop-color="${color}" stop-opacity="${a}"/>`).join('')}</linearGradient></defs>
  <rect width="100%" height="100%" fill="url(#g)"/></svg>`);

async function background(S) {
  const { W, H } = S;
  if (S.fill) return sharp(await (S.fx ? (async () => { const sc = await sharp(PHOTO).resize({ height: Math.round(H * (S.zoom || 1)), kernel: 'lanczos3' }).png().toBuffer(), { width: pw, height: ph } = await sharp(sc).metadata(); return sharp(sc).extract({ left: Math.max(0, Math.min(pw - W, Math.round(pw * S.fx - W / 2))), top: ph - H, width: W, height: H }).png().toBuffer(); })() : sharp(PHOTO).resize(W, H, { fit: 'cover', position: 'centre', kernel: 'lanczos3' }).png().toBuffer())).composite([{ input: grad(W, H, [[0, 0.6], [0.12, 0.1], [0.38, 0], [0.5, 0.45], [0.58, 0.8], [1, 0.9]]) }]).png().toBuffer(); // tall shape: full-bleed centre crop, no black bands
  if (!S.band && S.zoom) { const pw = Math.round(W * S.zoom), ph = Math.round(H * S.zoom), sc = await sharp(PHOTO).resize(pw, ph, { fit: 'cover', kernel: 'lanczos3' }).png().toBuffer(); return sharp(sc).extract({ left: Math.round((pw - W) / 2), top: ph - H, width: W, height: H }).composite([{ input: grad(W, H, S.stops || STOPS) }]).png().toBuffer(); } // zoom, bottom-anchored: sky trimmed so the title sits below the subject
  if (!S.band) return sharp(PHOTO).resize(W, H, { fit: 'cover', position: S.pos || 'centre', kernel: 'lanczos3' }).composite([{ input: grad(W, H, STOPS) }]).png().toBuffer();
  const { ph, top } = S.band, meta = await sharp(PHOTO).metadata(), pw = Math.round(meta.width * ph / meta.height);
  const scaled = await sharp(PHOTO).resize({ height: ph, kernel: 'lanczos3' }).png().toBuffer();
  const win = await sharp(scaled).extract({ left: Math.round(pw * 0.5 - W / 2), top: 0, width: W, height: ph }).png().toBuffer();
  const fade = grad(W, ph, [[0, 1], [0.14, 0], [0.42, 0.05], [0.58, 0.65], [0.72, 0.85], [1, 1]], '#050807');
  const bandPic = await sharp(win).composite([{ input: fade }]).png().toBuffer();
  return sharp({ create: { width: W, height: H, channels: 3, background: '#050807' } }).composite([{ input: bandPic, left: 0, top }]).png().toBuffer();
}

const [onlyLang, onlyShape] = process.argv.slice(2);
await mkdir(OUT, { recursive: true });
for (const [shapeName, S] of Object.entries(SHAPES)) {
  if (onlyShape && onlyShape !== shapeName) continue;
  const { W, H } = S;
  const base = await background(S);
  for (const [code, L] of Object.entries(LANG)) {
    if (onlyLang && onlyLang !== code) continue;
    const layers = [];
    const lg = await logo(S.logoH);
    layers.push({ input: lg, left: Math.round(W / 2 - (await sz(lg)).w / 2), top: S.logoY });
    const two = code === 'en' && shapeName === 'short', sloY = S.sloY + (two ? 125 : 0); // EN title is too wide for one line in the Short: break after the comma
    // Titles are 25-35% bigger than the first version (owner, 2026-11-07): scale 1.30, lowered in 0.01 steps (not below 1.25) until the widest line fits;
    // if one line does not fit, break after the first part. The bottom of the title block stays where it was, so the slogan gap is unchanged.
    const tt = (px, brk, width) => text(`${L.a}${brk ? '\n' : ' '}<span foreground="${SAND}">${L.b}</span>`, { fontfile: L.bold, family: L.family, px, color: CREAM, width });
    const px0 = S.titlePx * L.hs, bottom0 = S.titleY + (await sz(await tt(px0, two, code === 'ar' && shapeName === 'short' ? 6000 : W - 160))).h, maxW = W - 90;
    let brk = false, scale = 1.3;
    const fits = async (sc, b) => (await sz(await tt(px0 * sc, b, 6000))).w <= maxW;
    const pick = async (b) => { for (let sc = 1.3; sc >= (code === 'ar' && shapeName === 'short' ? 0.8 : (S.minScale || 1.25)); sc -= 0.01) if (await fits(sc, b)) return sc; return 0; };
    let s1 = await pick(false);
    if (s1) scale = s1; else { brk = true; const s2 = await pick(true); scale = s2 || (() => 0)(); if (!scale) { scale = 1.25; while (!(await fits(scale, true)) && scale > 1) scale -= 0.01; } }
    const t = await tt(px0 * scale, brk, maxW + 60), th = (await sz(t)).h;
    console.log(`  ${code}/${shapeName}: title x${scale.toFixed(2)}${brk ? ' (2 lines)' : ''}`);
    layers.push({ input: t, left: Math.round(W / 2 - (await sz(t)).w / 2), top: bottom0 - th });
    if (L.thin) {
      const o = { fontfile: L.reg, family: L.family, px: S.sloPx, width: W - 160, thin: L.thin };
      const A = await thinText(L.sloA, { ...o, color: CREAM }), B = await thinText(L.sloB, { ...o, color: SAND });
      const gapW = 10 - 20, wa = (await sz(A)).w, wb = (await sz(B)).w, x0 = W / 2 - (wa + gapW + wb) / 2;
      layers.push({ input: A, left: Math.round(x0), top: sloY }, { input: B, left: Math.round(x0 + wa + gapW), top: sloY });
    } else {
      const sl = await text(`${L.sloA} <span foreground="${SAND}">${L.sloB}</span>`, { fontfile: L.reg, family: L.family, weight: 'normal', px: S.sloPx * 1.05, color: CREAM, width: W - 120 });
      layers.push({ input: sl, left: Math.round(W / 2 - (await sz(sl)).w / 2), top: sloY });
    }
    if (S.pattern) layers.unshift({ input: finish(W, H, Math.round((bottom0 + sloY) / 2)) });   // under the words, over the photo
    const file = `${OUT}/blog-${SLUG}-${code}-${shapeName}-${W}x${H}.jpg`;
    await sharp(await sharp(base).composite(layers).png().toBuffer()).jpeg({ quality: 93, chromaSubsampling: '4:4:4', mozjpeg: true }).toFile(file);
    await mkdir(KIT, { recursive: true });
    if (shapeName === 'wide') { const kb = `${KIT}/poster-${code}-wide-1920x1080`; const img = await sharp(file).png().toBuffer(); await sharp(img).png().toFile(kb + '.png'); await sharp(img).webp({ quality: 92 }).toFile(kb + '.webp'); } // wide: PNG (X, social) + WebP (website) from the same render
    else if (shapeName === 'short') { await sharp(file).png().toFile(`${KIT}/instagram-cover-${code}-1080x1920.png`); } // Instagram video cover: PNG (social)
    else await copyFile(file, `${KIT}/${S.kit.replace('%L', code)}`);
    console.log('saved', file, '->', KIT);
  }
}
