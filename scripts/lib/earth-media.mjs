// Shared helpers for the social/media images made from the site's two Earth photos.
// The healthy photo is scaled/aligned onto the dead one and revealed through a soft diagonal wipe.
// Light and rings are drawn outside the planet discs; the photos themselves are not altered.
import sharp from 'sharp';

export const OUT = 'brand/social';
const SRC_W = 2000, SRC_H = 1121;

// Planet disc in each 2000x1121 source (centre + radius, measured on the rim).
export const DEAD  = { file: 'assets/hero/scene-1.webp', cx: 1015, cy: 555, r: 515 };
export const GREEN = { file: 'assets/hero/scene-4.webp', cx: 1007, cy: 556, r: 526 };
const CROP = { x0: 330, x1: 1700 };    // keeps the debris ring, avoids the top-left corner glow

const svg = (body) => Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${SRC_W}" height="${SRC_H}">${body}</svg>`);

// Healthy photo, scaled and moved so its planet sits exactly on the dead one.
export async function alignedGreen() {
  const k = DEAD.r / GREEN.r;
  const w = Math.round(SRC_W * k), h = Math.round(SRC_H * k);
  const scaled = await sharp(GREEN.file).resize(w, h, { kernel: 'lanczos3' }).png().toBuffer();
  const left = Math.round(DEAD.cx - GREEN.cx * k), top = Math.round(DEAD.cy - GREEN.cy * k);
  return sharp({ create: { width: SRC_W, height: SRC_H, channels: 3, background: '#000' } })
    .composite([{ input: scaled, left, top }]).png().toBuffer();
}

// p = share of the disc that is healthy, counted from the right. 0 = dead, 1 = healthy.
export async function healed(p, green) {
  if (p <= 0) return sharp(DEAD.file).png().toBuffer();
  if (p >= 1) return green;
  const f = DEAD.r * 0.3;                              // half-width of the soft edge
  const xw = DEAD.cx + DEAD.r * (1 - 2 * p);           // where the wipe sits
  const t = 18 * Math.PI / 180;                        // slight tilt, so it reads as a front not a slider
  const dx = Math.cos(t) * f, dy = Math.sin(t) * f, cy = DEAD.cy;
  const mask = await sharp(svg(`<defs><linearGradient id="g" gradientUnits="userSpaceOnUse"
      x1="${xw - dx}" y1="${cy - dy}" x2="${xw + dx}" y2="${cy + dy}">
      <stop offset="0" stop-color="#000"/><stop offset="1" stop-color="#fff"/></linearGradient></defs>
      <rect width="100%" height="100%" fill="url(#g)"/>`)).flatten({ background: "#000" }).greyscale().extractChannel(0).raw().toBuffer();
  // sharp applies removeAlpha after joinChannel, so strip alpha in its own step first
  const greenRgb = await sharp(green).removeAlpha().raw().toBuffer();
  const greenA = await sharp(greenRgb, { raw: { width: SRC_W, height: SRC_H, channels: 3 } })
    .joinChannel(mask, { raw: { width: SRC_W, height: SRC_H, channels: 1 } }).png().toBuffer();
  return sharp(DEAD.file).composite([{ input: greenA }]).png().toBuffer();
}

// Crop one planet, scale it, and feather the crop edges so they never show on black.
export async function planet(src, scale) {
  const w = CROP.x1 - CROP.x0;
  const crop = await sharp(src).extract({ left: CROP.x0, top: 0, width: w, height: SRC_H })
    .resize({ width: Math.round(w * scale), kernel: 'lanczos3' }).png().toBuffer();
  const m = await sharp(crop).metadata();
  const ramp = (axis, fade, n) => Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${m.width}" height="${m.height}">
    <defs><linearGradient id="g" x1="0" y1="0" x2="${axis === 'x' ? 1 : 0}" y2="${axis === 'y' ? 1 : 0}">
      <stop offset="0" stop-color="#000"/><stop offset="${fade / n}" stop-color="#fff"/>
      <stop offset="${1 - fade / n}" stop-color="#fff"/><stop offset="1" stop-color="#000"/>
    </linearGradient></defs><rect width="100%" height="100%" fill="url(#g)"/></svg>`);
  const buf = await sharp(crop).removeAlpha().composite([
    { input: await sharp(ramp('y', 24, m.height)).png().toBuffer(), blend: 'multiply' },
    { input: await sharp(ramp('x', 110, m.width)).png().toBuffer(), blend: 'multiply' },
  ]).png().toBuffer();
  return { buf, w: m.width, h: m.height, scale };
}

// Place a planet so its disc centre lands on canvas (cx, cy).
export const place = (pl, cx, cy) => ({
  input: pl.buf, blend: 'screen',
  left: Math.round(cx - (DEAD.cx - CROP.x0) * pl.scale),
  top: Math.round(cy - DEAD.cy * pl.scale),
});

// sizes: output files, e.g. [[3000, 1000], [1500, 500]]; the first is the full-size canvas.
export async function save(name, layers, [[W, H], ...rest]) {
  const big = await sharp({ create: { width: W, height: H, channels: 3, background: '#000' } })
    .composite(layers).png().toBuffer();
  const jpg = { quality: 95, chromaSubsampling: '4:4:4', mozjpeg: true };
  await sharp(big).jpeg(jpg).toFile(`${OUT}/${name}-${W}x${H}.jpg`);
  for (const [w, h] of rest) await sharp(big).resize(w, h, { kernel: 'lanczos3' }).jpeg(jpg).toFile(`${OUT}/${name}-${w}x${h}.jpg`);
  console.log('saved', name);
}

// Rim light and a fine orbit ring around each planet, all outside the disc.
// mix: 0 = dead (warm), 1 = healthy (cool), 0.5 = warm on the left fading to cool on the right.
const WARM = '#ff8a4c', COOL = '#8cc8ff';
const polar = (cx, cy, r, deg) => [cx + r * Math.cos(deg * Math.PI / 180), cy + r * Math.sin(deg * Math.PI / 180)];

export function lightSvg(planets, ringK, W, H, cy = H / 2) {
  let defs = '', body = '';
  planets.forEach(({ cx, r, mix }, i) => {
    const ring = r * ringK;
    const tones = mix === 0 ? [['w', WARM, null]] : mix === 1 ? [['c', COOL, null]]
      : [['w', WARM, `t${i}w`], ['c', COOL, `t${i}c`]];
    defs += `
      <linearGradient id="u${i}" gradientUnits="userSpaceOnUse" x1="${cx - r}" y1="0" x2="${cx + r}" y2="0">
        <stop offset="${mix === 0.5 ? 0.15 : 0}" stop-color="${mix === 1 ? COOL : WARM}"/>
        <stop offset="${mix === 0.5 ? 0.85 : 1}" stop-color="${mix === 0 ? WARM : COOL}"/></linearGradient>
      <linearGradient id="sun${i}" gradientUnits="userSpaceOnUse" x1="${cx - r}" y1="${cy - r}" x2="${cx + r * 0.8}" y2="${cy + r * 0.8}">
        <stop offset="0" stop-color="#fff"/><stop offset="0.5" stop-color="#fff" stop-opacity="0.2"/><stop offset="1" stop-color="#000"/></linearGradient>
      <mask id="sunm${i}" maskUnits="userSpaceOnUse" x="0" y="0" width="${W}" height="${H}"><rect width="${W}" height="${H}" fill="url(#sun${i})"/></mask>
      <linearGradient id="tw${i}" gradientUnits="userSpaceOnUse" x1="${cx - r * 0.5}" y1="0" x2="${cx + r * 0.5}" y2="0"><stop offset="0" stop-color="#fff"/><stop offset="1" stop-color="#000"/></linearGradient>
      <mask id="t${i}w" maskUnits="userSpaceOnUse" x="0" y="0" width="${W}" height="${H}"><rect width="${W}" height="${H}" fill="url(#tw${i})"/></mask>
      <mask id="t${i}c" maskUnits="userSpaceOnUse" x="0" y="0" width="${W}" height="${H}"><rect width="${W}" height="${H}" fill="url(#tw${i})" transform="rotate(180 ${cx} ${cy})"/></mask>`;
    for (const [k, col, m] of tones) {
      defs += `<radialGradient id="h${i}${k}" gradientUnits="userSpaceOnUse" cx="${cx}" cy="${cy}" r="${r * 1.3}">
        <stop offset="${0.985 / 1.3}" stop-color="${col}" stop-opacity="0"/>
        <stop offset="${1.0 / 1.3}" stop-color="${col}" stop-opacity="0.5"/>
        <stop offset="${1.07 / 1.3}" stop-color="${col}" stop-opacity="0.16"/>
        <stop offset="1" stop-color="${col}" stop-opacity="0"/></radialGradient>`;
      const circle = (op) => `<circle cx="${cx}" cy="${cy}" r="${r * 1.3}" fill="url(#h${i}${k})" opacity="${op}"/>`;
      const tint = (inner) => (m ? `<g mask="url(#${m})">${inner}</g>` : inner);
      body += tint(circle(0.5)) + `<g mask="url(#sunm${i})">${tint(circle(0.9))}</g>`;
    }
    // fine orbit ring: hairline, 5-degree ticks (longer every 30), a brighter arc and one small satellite dot
    const st = `stroke="url(#u${i})"`;
    body += `<circle cx="${cx}" cy="${cy}" r="${ring}" fill="none" ${st} stroke-width="2" opacity="0.4"/>`;
    let ticks = '';
    for (let d = 0; d < 360; d += 5) {
      const long = d % 30 === 0, len = long ? 16 : 7;
      const [x1, y1] = polar(cx, cy, ring - len / 2, d), [x2, y2] = polar(cx, cy, ring + len / 2, d);
      ticks += `<line x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" stroke-opacity="${long ? 0.75 : 0.42}"/>`;
    }
    body += `<g ${st} stroke-width="2">${ticks}</g>`;
    const [ax, ay] = polar(cx, cy, ring, 20), [bx, by] = polar(cx, cy, ring, 80);
    body += `<path d="M ${ax} ${ay} A ${ring} ${ring} 0 0 1 ${bx} ${by}" fill="none" ${st} stroke-width="4" stroke-linecap="round" opacity="0.6"/>`;
    const [dx, dy] = polar(cx, cy, ring, -38);
    body += `<circle cx="${dx}" cy="${dy}" r="14" fill="#fff" opacity="0.10"/><circle cx="${dx}" cy="${dy}" r="4.5" fill="#fff" opacity="0.9"/>`;
  });
  return Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}"><defs>${defs}</defs>${body}</svg>`);
}