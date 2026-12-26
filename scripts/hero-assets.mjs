/**
 * Hero asset pipeline (runs before `dev` and `build`).
 *
 * Sources (drop-in replacements, all in assets/hero/):
 *   scene-N.webp            required, 16:9 desktop image
 *   scene-N-m.webp          optional, 9:16 image used below 768px
 *   scene-N[-m]-depth.webp  optional depth map (white = near); AI-generated when missing
 *   masks/scene-N[-m]-<name>.png  grayscale motion masks; generated only when missing,
 *                                 so hand-corrected masks are never overwritten
 *
 * Output (generated, gitignored): public/assets/hero/ + manifest.json
 *
 * Flags: --force (rebuild outputs), --force-masks (regenerate masks, overwrites edits),
 *        --no-ai (skip AI depth, use heuristic depth)
 */
import fs from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { execFile } from 'node:child_process';
import ffmpegPath from 'ffmpeg-static';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = path.join(ROOT, 'assets', 'hero');
const MASK_DIR = path.join(SRC, 'masks');
const AUTO_DIR = path.join(SRC, 'auto');
const CLIPS_DIR = path.join(SRC, 'clips');
const OUT = path.join(ROOT, 'public', 'assets', 'hero');
const PUBLIC_BASE = '/assets/hero';
const PIPELINE_VERSION = 1;

const args = new Set(process.argv.slice(2));
const FORCE = args.has('--force');
const FORCE_MASKS = args.has('--force-masks');
const NO_AI = args.has('--no-ai');

/** Channel order of the packed aux texture per scene (R, G, B). Must match the shaders. */
const MASKS = {
  1: ['planet', 'atmosphere', 'lava'],
  2: ['roads', 'sky', 'roofs'],
  3: ['water', 'vegetation', 'sky'],
  4: ['planet', 'atmosphere'],
};
const SIZES = { desktop: [1280, 2000], mobile: [720, 1080] };
const AUX_WIDTH = 1024;
const EXTS = ['.webp', '.png', '.jpg', '.jpeg', '.avif'];

const heroConfig = JSON.parse(await fs.readFile(path.join(ROOT, 'config', 'hero.json'), 'utf8'));

const hash = (buf) => crypto.createHash('sha1').update(buf).digest('hex').slice(0, 10);
const clamp01 = (v) => Math.min(1, Math.max(0, v));
const smoothstep = (a, b, x) => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};

function findFile(dir, base) {
  for (const ext of EXTS) {
    const p = path.join(dir, base + ext);
    if (existsSync(p)) return p;
  }
  return null;
}

async function readJson(file, fallback) {
  try {
    return JSON.parse(await fs.readFile(file, 'utf8'));
  } catch {
    return fallback;
  }
}

async function loadRgb(file) {
  const { data, info } = await sharp(file).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  return { data, width: info.width, height: info.height };
}

async function loadGray(file, width, height) {
  return sharp(file)
    .resize(width, height, { fit: 'fill' })
    .greyscale()
    .extractChannel(0)
    .raw()
    .toBuffer();
}

function stretch(buf) {
  let min = 255;
  let max = 0;
  for (const v of buf) {
    if (v < min) min = v;
    if (v > max) max = v;
  }
  const range = Math.max(1, max - min);
  const out = Buffer.alloc(buf.length);
  for (let i = 0; i < buf.length; i++) out[i] = Math.round(((buf[i] - min) / range) * 255);
  return out;
}

/* ------------------------------------------------------------------ depth */

let estimatorPromise = null;

async function aiDepth(file, width, height) {
  const { pipeline, RawImage } = await import('@huggingface/transformers');
  estimatorPromise ??= pipeline('depth-estimation', 'onnx-community/depth-anything-v2-small', {
    dtype: 'fp32',
  });
  const estimator = await estimatorPromise;
  const { depth } = await estimator(await RawImage.read(file));
  const raw = await sharp(Buffer.from(depth.data), {
    raw: { width: depth.width, height: depth.height, channels: depth.channels ?? 1 },
  })
    .resize(width, height, { fit: 'fill' })
    .extractChannel(0)
    .raw()
    .toBuffer();
  return stretch(raw);
}

function heuristicDepth(sceneId, width, height, geo) {
  const out = Buffer.alloc(width * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let v;
      if (geo.planet) {
        const dx = (x / width - geo.planet.x) / geo.planet.r;
        const dy = ((y - geo.planet.y * height) / width) / geo.planet.r;
        const d2 = dx * dx + dy * dy;
        v = d2 < 1 ? 0.55 + 0.45 * Math.sqrt(1 - d2) : 0;
      } else {
        v = clamp01((y / height - 0.3) / 0.7);
      }
      out[y * width + x] = Math.round(v * 255);
    }
  }
  return out;
}

async function getDepth(key, sceneId, srcFile, srcHash, width, height, geo, autoManifest) {
  const userDepth = findFile(SRC, `${key}-depth`);
  if (userDepth) return { data: await loadGray(userDepth, width, height), origin: 'supplied' };

  const cached = path.join(AUTO_DIR, `${key}-depth.png`);
  if (autoManifest[key] === srcHash && existsSync(cached)) {
    return { data: await loadGray(cached, width, height), origin: 'ai (cached)' };
  }

  if (!NO_AI) {
    try {
      console.log(`  ${key}: estimating depth with Depth Anything V2 (first run downloads the model)…`);
      const data = await aiDepth(srcFile, width, height);
      await fs.mkdir(AUTO_DIR, { recursive: true });
      await sharp(data, { raw: { width, height, channels: 1 } }).png({ compressionLevel: 9 }).toFile(cached);
      autoManifest[key] = srcHash;
      return { data, origin: 'ai' };
    } catch (err) {
      console.warn(`  ${key}: AI depth failed (${err.message}); using heuristic depth.`);
    }
  }
  return { data: heuristicDepth(sceneId, width, height, geo), origin: 'heuristic' };
}

/* ------------------------------------------------------------------ masks */

function pixel(rgb, i) {
  const r = rgb[i * 3];
  const g = rgb[i * 3 + 1];
  const b = rgb[i * 3 + 2];
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  return {
    r,
    g,
    b,
    lum: (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255,
    sat: max === 0 ? 0 : (max - min) / max,
  };
}

/** Distance (in image-width units) from a pixel to the planet centre, divided by the radius. */
function planetDist(x, y, width, height, planet) {
  const dx = x / width - planet.x;
  const dy = (y - planet.y * height) / width;
  return Math.hypot(dx, dy) / planet.r;
}

/** Soft corridor from a vanishing point to a bottom point, widening with distance. */
function corridor(x, y, width, height, vp, end) {
  const ax = vp.x;
  const ay = vp.y * (height / width);
  const bx = end.x;
  const by = end.y * (height / width);
  const px = x / width;
  const py = y / width;
  const vx = bx - ax;
  const vy = by - ay;
  const t = ((px - ax) * vx + (py - ay) * vy) / (vx * vx + vy * vy);
  if (t < 0 || t > 1.25) return 0;
  const cx = ax + vx * t;
  const cy = ay + vy * t;
  const half = (end.width / 2) * t;
  const d = Math.hypot(px - cx, py - cy);
  return (1 - smoothstep(half * 0.75, half * 1.05 + 0.0008, d)) * smoothstep(0.03, 0.14, t);
}

/**
 * Local texture measures from the luminance structure tensor (box window of radius r).
 * Foliage: noticeable gradient energy in all directions (low coherence).
 * Buildings: flat surfaces (low energy) or straight edges (high coherence).
 */
function textureField(rgb, width, height, r = 4) {
  const n = width * height;
  const lum = new Float32Array(n);
  for (let i = 0; i < n; i++) lum[i] = 0.2126 * rgb[i * 3] + 0.7152 * rgb[i * 3 + 1] + 0.0722 * rgb[i * 3 + 2];
  const jxx = new Float64Array(n);
  const jyy = new Float64Array(n);
  const jxy = new Float64Array(n);
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const i = y * width + x;
      const gx = (lum[i + 1] - lum[i - 1]) / 2;
      const gy = (lum[i + width] - lum[i - width]) / 2;
      jxx[i] = gx * gx;
      jyy[i] = gy * gy;
      jxy[i] = gx * gy;
    }
  }
  const boxed = [jxx, jyy, jxy].map((src) => {
    const integral = new Float64Array((width + 1) * (height + 1));
    for (let y = 0; y < height; y++) {
      let row = 0;
      for (let x = 0; x < width; x++) {
        row += src[y * width + x];
        integral[(y + 1) * (width + 1) + x + 1] = integral[y * (width + 1) + x + 1] + row;
      }
    }
    const out = new Float32Array(n);
    for (let y = 0; y < height; y++) {
      const y0 = Math.max(0, y - r);
      const y1 = Math.min(height, y + r + 1);
      for (let x = 0; x < width; x++) {
        const x0 = Math.max(0, x - r);
        const x1 = Math.min(width, x + r + 1);
        const sum =
          integral[y1 * (width + 1) + x1] -
          integral[y0 * (width + 1) + x1] -
          integral[y1 * (width + 1) + x0] +
          integral[y0 * (width + 1) + x0];
        out[y * width + x] = sum / ((y1 - y0) * (x1 - x0));
      }
    }
    return out;
  });
  const energy = new Float32Array(n);
  const coherence = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const a = boxed[0][i];
    const b = boxed[1][i];
    const c = boxed[2][i];
    const tr = a + b;
    const diff = Math.sqrt((a - b) * (a - b) + 4 * c * c);
    energy[i] = tr;
    coherence[i] = tr > 1e-6 ? (diff / tr) ** 2 : 0;
  }
  return { energy, coherence };
}

function makeMasks(sceneId, rgb, depth, width, height, geo) {
  const n = width * height;
  const masks = {};
  const make = (name, fn) => {
    const out = Buffer.alloc(n);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const i = y * width + x;
        out[i] = Math.round(clamp01(fn(x, y, i)) * 255);
      }
    }
    masks[name] = out;
  };

  if (geo.planet) {
    const rPx = geo.planet.r * width;
    make('planet', (x, y) => clamp01((1 - planetDist(x, y, width, height, geo.planet)) * rPx + 0.5));
    make('atmosphere', (x, y) => {
      const d = planetDist(x, y, width, height, geo.planet);
      if (d < 0.94 || d > 1.12) return 0;
      return d < 1 ? smoothstep(0.94, 1, d) : (1 - (d - 1) / 0.12) ** 2;
    });
    if (sceneId === 1) {
      make('lava', (x, y, i) => {
        const d = planetDist(x, y, width, height, geo.planet);
        if (d > 0.95) return 0;
        const p = pixel(rgb, i);
        const hot = p.sat > 0.6 && p.r > 95 && p.b < 0.32 * p.r && p.g < 0.82 * p.r;
        return hot ? smoothstep(95, 190, p.r) : 0;
      });
    }
  }

  if (sceneId === 2) {
    const isSky = (y, i, p) =>
      (depth[i] < 20 && y < height * 0.5) || (y < height * 0.28 && p.lum > 0.5 && p.sat < 0.22 && depth[i] < 45);
    make('sky', (x, y, i) => (isSky(y, i, pixel(rgb, i)) ? 1 : 0));
    make('roads', (x, y, i) => {
      if (!geo.roads || !geo.vanishingPoint) return 0;
      let c = 0;
      for (const road of geo.roads) c = Math.max(c, corridor(x, y, width, height, geo.vanishingPoint, road));
      if (c === 0) return 0;
      const p = pixel(rgb, i);
      const asphalt = p.sat < 0.35 && p.lum > 0.1 && p.lum < 0.78 ? 1 : 0;
      return c * (0.55 + 0.45 * asphalt);
    });
    make('roofs', (x, y, i) => {
      const p = pixel(rgb, i);
      if (isSky(y, i, p) || y < height * 0.3) return 0;
      return depth[i] > 50 && p.lum > 0.32 && p.sat < 0.35 ? 1 : 0;
    });
  }

  if (sceneId === 3) {
    const isSky = (y, i, p) => y < height * 0.4 && depth[i] < 16 && p.lum > 0.45 && p.b >= p.g * 0.95;
    const isWater = (x, y, i, p) => {
      if (!geo.canal || !geo.vanishingPoint) return 0;
      const c = corridor(x, y, width, height, geo.vanishingPoint, geo.canal);
      return c > 0 && p.b > p.r + 8 && p.g > p.r && p.lum > 0.3 ? c : 0;
    };
    const tex = textureField(rgb, width, height);
    make('sky', (x, y, i) => (isSky(y, i, pixel(rgb, i)) ? 1 : 0));
    make('water', (x, y, i) => isWater(x, y, i, pixel(rgb, i)));
    make('vegetation', (x, y, i) => {
      const p = pixel(rgb, i);
      if (isSky(y, i, p) || isWater(x, y, i, p) > 0.2) return 0;
      if (!(p.g > p.r * 1.05 && p.g > p.b * 1.05 && p.sat > 0.18)) return 0;
      const leafy = smoothstep(4, 18, tex.energy[i]) * (1 - smoothstep(0.35, 0.7, tex.coherence[i]));
      // Far forest is too blurry for texture; colour alone is fine there (it barely moves anyway).
      return Math.max(leafy, depth[i] < 60 && tex.coherence[i] < 0.45 ? 1 : 0);
    });
  }

  return masks;
}

const MASK_BLUR = { planet: 0, atmosphere: 0, lava: 1.5, roads: 1.2, sky: 2.5, roofs: 2, water: 1.5, vegetation: 2.5 };

/* ------------------------------------------------------------------ geometry */

function geometryFor(sceneId, mobile) {
  const base = heroConfig.scenes[String(sceneId)] ?? {};
  if (!mobile) return base;
  const override = heroConfig.mobile?.[String(sceneId)];
  // Corridors/focus points of a 9:16 image are unknown unless configured; planets are estimated.
  return override ?? { planet: base.planet ? 'estimate' : undefined };
}

/** Rough planet circle for images without configured geometry (bright disc on black). */
async function estimatePlanet(file) {
  const w = 256;
  const { data, info } = await sharp(file).resize(w).blur(2).greyscale().extractChannel(0).raw().toBuffer({ resolveWithObject: true });
  let minX = info.width;
  let maxX = 0;
  let minY = info.height;
  let maxY = 0;
  for (let y = 0; y < info.height; y++) {
    for (let x = 0; x < info.width; x++) {
      if (data[y * info.width + x] > 28) {
        minX = Math.min(minX, x);
        maxX = Math.max(maxX, x);
        minY = Math.min(minY, y);
        maxY = Math.max(maxY, y);
      }
    }
  }
  const r = Math.max(maxX - minX, maxY - minY) / 2 / info.width;
  return { x: (minX + maxX) / 2 / info.width, y: (minY + maxY) / 2 / info.height, r };
}

/* ------------------------------------------------------------------ outputs */

async function packAux(maskFiles, auxH) {
  const channels = await Promise.all(
    [0, 1, 2].map((c) =>
      maskFiles[c] ? loadGray(maskFiles[c], AUX_WIDTH, auxH) : Promise.resolve(Buffer.alloc(AUX_WIDTH * auxH)),
    ),
  );
  const rgb = Buffer.alloc(AUX_WIDTH * auxH * 3);
  for (let i = 0; i < AUX_WIDTH * auxH; i++) {
    rgb[i * 3] = channels[0][i];
    rgb[i * 3 + 1] = channels[1][i];
    rgb[i * 3 + 2] = channels[2][i];
  }
  return rgb;
}

async function processVariant(sceneId, key, mobile, autoManifest, prevManifest) {
  const srcFile = findFile(SRC, key);
  const srcBuf = await fs.readFile(srcFile);
  const srcHash = hash(srcBuf);
  const meta = await sharp(srcBuf).metadata();
  const { width, height } = meta;

  let geo = { ...geometryFor(sceneId, mobile) };
  if (geo.planet === 'estimate') {
    geo.planet = await estimatePlanet(srcFile);
    console.log(`  ${key}: estimated planet`, geo.planet);
  }

  // Masks: generate only the missing ones (hand edits are kept).
  const names = MASKS[sceneId];
  const maskFiles = names.map((name) => path.join(MASK_DIR, `${key}-${name}.png`));
  const missing = names.filter((_, i) => FORCE_MASKS || !existsSync(maskFiles[i]));

  const depth = await getDepth(key, sceneId, srcFile, srcHash, width, height, geo, autoManifest);

  if (missing.length) {
    console.log(`  ${key}: generating masks ${missing.join(', ')}`);
    const { data: rgb } = await loadRgb(srcFile);
    const masks = makeMasks(sceneId, rgb, depth.data, width, height, geo);
    await fs.mkdir(MASK_DIR, { recursive: true });
    for (const name of missing) {
      if (!masks[name]) continue;
      let img = sharp(masks[name], { raw: { width, height, channels: 1 } });
      if (MASK_BLUR[name]) img = img.blur(MASK_BLUR[name]);
      await img.png({ compressionLevel: 9 }).toFile(path.join(MASK_DIR, `${key}-${name}.png`));
    }
  }

  const maskHashes = await Promise.all(
    maskFiles.map(async (f) => (existsSync(f) ? hash(await fs.readFile(f)) : '-')),
  );
  const inputKey = [PIPELINE_VERSION, srcHash, hash(depth.data), ...maskHashes].join(':');
  const sizes = [...new Set(SIZES[mobile ? 'mobile' : 'desktop'].map((s) => Math.min(s, width)))];
  const auxH = Math.round((AUX_WIDTH * height) / width);
  const v = hash(Buffer.from(inputKey));

  const entry = {
    width,
    height,
    aspect: width / height,
    images: {
      avif: sizes.map((w) => ({ w, url: `${PUBLIC_BASE}/${key}-${w}.avif?v=${v}` })),
      webp: sizes.map((w) => ({ w, url: `${PUBLIC_BASE}/${key}-${w}.webp?v=${v}` })),
    },
    aux: `${PUBLIC_BASE}/${key}-aux.webp?v=${v}`,
    depth: `${PUBLIC_BASE}/${key}-depth.webp?v=${v}`,
    depthOrigin: depth.origin,
    geometry: geo,
    inputKey,
  };

  const expected = [
    ...sizes.flatMap((w) => [`${key}-${w}.avif`, `${key}-${w}.webp`]),
    `${key}-aux.webp`,
    `${key}-depth.webp`,
  ];
  const prev = prevManifest?.variants?.[key];
  const upToDate =
    !FORCE && prev?.inputKey === inputKey && expected.every((f) => existsSync(path.join(OUT, f)));
  if (upToDate) {
    console.log(`  ${key}: up to date`);
    return entry;
  }

  console.log(`  ${key}: writing images (depth: ${depth.origin})`);
  for (const w of sizes) {
    const base = sharp(srcBuf).resize({ width: w, withoutEnlargement: true });
    await base.clone().webp({ quality: 82, effort: 5 }).toFile(path.join(OUT, `${key}-${w}.webp`));
    await base.clone().avif({ quality: 52, effort: 4 }).toFile(path.join(OUT, `${key}-${w}.avif`));
  }
  const aux = await packAux(maskFiles.map((f) => (existsSync(f) ? f : null)), auxH);
  // Lossless: lossy WebP subsamples chroma, which would bleed the packed mask channels together.
  await sharp(aux, { raw: { width: AUX_WIDTH, height: auxH, channels: 3 } })
    .webp({ lossless: true, effort: 5 })
    .toFile(path.join(OUT, `${key}-aux.webp`));
  await sharp(depth.data, { raw: { width, height, channels: 1 } })
    .resize(AUX_WIDTH, auxH, { fit: 'fill' })
    .webp({ quality: 90 })
    .toFile(path.join(OUT, `${key}-depth.webp`));
  return entry;
}

/** Top-down city plates. No masks: they are only seen through fog, blur and a warp. */
async function processAerial(sceneId, key, autoManifest, prevManifest) {
  const srcFile = findFile(SRC, key);
  const srcBuf = await fs.readFile(srcFile);
  const srcHash = hash(srcBuf);
  const meta = await sharp(srcBuf).metadata();
  const { width, height } = meta;
  const align = heroConfig.aerial?.[String(sceneId)] ?? {
    anchor: [0.5, 0.45],
    scale: [0.92, 0.7],
    shift: [0, -0.06],
  };
  const depth = await getDepth(key, sceneId, srcFile, srcHash, width, height, {}, autoManifest);
  const sizes = [1280, 1920].filter((w) => w < width);
  if (!sizes.length) sizes.push(width);
  const auxH = Math.round((AUX_WIDTH * height) / width);
  const inputKey = [PIPELINE_VERSION, 'aerial', srcHash, hash(depth.data)].join(':');
  const v = hash(Buffer.from(inputKey));
  const entry = {
    width,
    height,
    aspect: width / height,
    images: {
      avif: sizes.map((w) => ({ w, url: `${PUBLIC_BASE}/${key}-${w}.avif?v=${v}` })),
      webp: sizes.map((w) => ({ w, url: `${PUBLIC_BASE}/${key}-${w}.webp?v=${v}` })),
    },
    aux: '',
    depth: `${PUBLIC_BASE}/${key}-depth.webp?v=${v}`,
    depthOrigin: depth.origin,
    geometry: {},
    align,
    inputKey,
  };
  const expected = [...sizes.flatMap((w) => [`${key}-${w}.avif`, `${key}-${w}.webp`]), `${key}-depth.webp`];
  const prev = prevManifest?.variants?.[key];
  const upToDate = !FORCE && prev?.inputKey === inputKey && expected.every((f) => existsSync(path.join(OUT, f)));
  if (upToDate) {
    console.log(`  ${key}: up to date`);
    return entry;
  }
  console.log(`  ${key}: writing aerial images (depth: ${depth.origin})`);
  for (const w of sizes) {
    const base = sharp(srcBuf).resize({ width: w, withoutEnlargement: true });
    await base.clone().webp({ quality: 76, effort: 5 }).toFile(path.join(OUT, `${key}-${w}.webp`));
    await base.clone().avif({ quality: 42, effort: 4 }).toFile(path.join(OUT, `${key}-${w}.avif`));
  }
  await sharp(depth.data, { raw: { width, height, channels: 1 } })
    .resize(AUX_WIDTH, auxH, { fit: 'fill' })
    .webp({ quality: 90 })
    .toFile(path.join(OUT, `${key}-depth.webp`));
  return entry;
}

/* ------------------------------------------------------------------ clips */

const CLIP_IDS = ['c1', 'c2', 'c3', 'c4'];
const CLIP_SIZES = { desktop: { width: 1600, crf: 25 }, mobile: { width: 960, crf: 27 } };
/*
 * The lowest step of the quality ladder: a 480 px wide copy (about 270p) of every clip, a few hundred KB. The page starts
 * with it when the connection or the device is slow (or not yet known), so the first scene change does not wait for
 * megabytes, and goes up to the bigger clips as the connection proves fast (see chooseTier in hero/clipfetch.ts).
 * It is kept apart from CLIP_SIZES so the hashes (and the cache names) of the bigger clips stay as they were.
 */
const TINY = { width: 480, crf: 30 };
/*
 * AV1 copies of the three bigger sizes (the tiny one is small enough as it is). At the same quality (VMAF and SSIM
 * measured against the original) they are about 40% smaller than the H.264 ones. A browser takes them only when its
 * device decodes AV1 in hardware (see preferredClipCodec in hero/clipfetch.ts); every other browser keeps using H.264 or VP9.
 */
const AV1_ON = true; // (a first try with "-lag-in-frames 0" came out 1.5 to 2 times BIGGER than H.264: the encoder needs its look-ahead)
const AV1 = { desktop: { width: 1600, crf: 34 }, mobile: { width: 960, crf: 36 }, portrait: { width: 1280, crf: 33 } };
/*
 * A phone held upright shows only the middle quarter of a clip's width. So for it the clip is encoded at 1280 px wide
 * (the full-frame "mobile" clip above is only 960) but with everything outside the middle `band` of the picture blurred
 * flat: the encoder then spends almost nothing there, and the sharp middle is as detailed as the desktop clip. The
 * subjects of all scenes lie within 0.42..0.5 of the picture width (FOCUS in timeline.ts), so the part a phone shows
 * always lies inside the sharp middle. A phone on its side (or a tablet) shows the whole picture and uses `mobile`.
 */
const PORTRAIT = { width: 1280, crf: 24, band: 0.5 };

function run(cmd, args) {
  return new Promise((resolve, reject) => {
    execFile(cmd, args, { maxBuffer: 1 << 26 }, (err, stdout, stderr) => (err ? reject(new Error(stderr || err.message)) : resolve(stderr)));
  });
}

/*
 * The clip files are not served as video, and not as binary files at all. Download-manager extensions (IDM and
 * the like) offer to download anything that looks like video or like a big binary download. So the encoded
 * clip is kept in assets/hero/auto/clips/*.bin (scrambled: a 4 byte tag, then every byte mixed with a fixed
 * key) and what the site serves is a plain text file, public/assets/hero/clips/*.txt, that holds those bytes
 * as base64. To a download manager that is a page of text. The page turns it back into bytes in memory and
 * decodes the frames itself (hero/webgl/clip.ts: decodeClipText, unwrapClip). Keep KEY in step with clip.ts.
 */
const CLIP_TAG = Buffer.from('DEC1');
const CLIP_KEY = [0x5d, 0x31, 0xa7, 0x4c, 0x92, 0xe8, 0x0b, 0x76];
const CLIP_CACHE = path.join(AUTO_DIR, 'clips');
async function scrambleFile(file) {
  const buf = await fs.readFile(file);
  if (buf.subarray(0, 4).equals(CLIP_TAG)) return; // already done
  const out = Buffer.alloc(buf.length + 4);
  CLIP_TAG.copy(out, 0);
  for (let i = 0; i < buf.length; i++) out[i + 4] = buf[i] ^ CLIP_KEY[i & 7];
  await fs.writeFile(file, out);
}
/** the file the site serves: the scrambled bytes as base64 text */
async function publishClip(bin, txt) {
  await fs.writeFile(txt, (await fs.readFile(bin)).toString('base64'));
}

/** The second encoding of every clip, in VP9: browsers that cannot decode H.264 themselves (Firefox on some systems) decode this one. */
const VP9 = { desktop: { width: 1600, crf: 36 }, mobile: { width: 960, crf: 38 }, tiny: { width: 480, crf: 42 } };

/** the mean brightness (0..1) of every frame of a clip, from a tiny grey copy of it: the page uses it to even out sudden flashes (see clipGain in the renderer) */
function frameBrightness(src) {
  return new Promise((resolve, reject) => {
    execFile(
      ffmpegPath,
      ['-hide_banner', '-loglevel', 'error', '-i', src, '-an', '-vf', 'scale=32:18:flags=area,format=gray', '-f', 'rawvideo', '-pix_fmt', 'gray', 'pipe:1'],
      { encoding: 'buffer', maxBuffer: 1 << 26 },
      (err, stdout) => {
        if (err) return reject(err);
        const size = 32 * 18;
        const out = [];
        for (let i = 0; i + size <= stdout.length; i += size) {
          let sum = 0;
          for (let k = 0; k < size; k++) sum += stdout[i + k];
          out.push(Math.round((sum / size / 255) * 1000) / 1000);
        }
        resolve(out);
      },
    );
  });
}

/** One AV1 copy of a clip (see AV1): encoded only when it is missing or its settings changed; returns the manifest entry. */
async function encodeAv1(src, buf, id, tag, kind, o, prev, filterFlag, filter) {
  const va = hash(Buffer.concat([buf, Buffer.from(JSON.stringify(o) + (kind === 'portrait' ? JSON.stringify(PORTRAIT.band) : '') + 'av1gop6lookahead')]));
  const bin = path.join(CLIP_CACHE, id + '-' + tag + 'a.bin');
  const dest = path.join(OUT, 'clips', id + '-' + tag + 'a.txt');
  if (FORCE || !existsSync(bin) || prev?.v !== va) {
    console.log('  clip ' + id + ' ' + kind + ': encoding (AV1)');
    const tmp = bin + '.tmp.mp4';
    await run(ffmpegPath, [
      '-hide_banner', '-loglevel', 'error', '-y', '-i', src, '-an',
      filterFlag, filter,
      '-c:v', 'libaom-av1', '-crf', String(o.crf), '-b:v', '0', '-cpu-used', '5', '-row-mt', '1', '-tiles', '2x2',
      '-g', '6', '-keyint_min', '6',
      '-pix_fmt', 'yuv420p', '-movflags', '+faststart', '-f', 'mp4', tmp,
    ]);
    await fs.rename(tmp, bin);
  }
  await scrambleFile(bin);
  if (FORCE || !existsSync(dest) || (await fs.stat(dest)).mtimeMs < (await fs.stat(bin)).mtimeMs) await publishClip(bin, dest);
  return { url: PUBLIC_BASE + '/clips/' + id + '-' + tag + 'a.txt?v=' + va + '-s2', bytes: (await fs.stat(dest)).size, v: va };
}

async function processClips(prevManifest) {
  const out = {};
  await fs.mkdir(path.join(OUT, 'clips'), { recursive: true });
  await fs.mkdir(CLIP_CACHE, { recursive: true });
  for (const id of CLIP_IDS) {
    const src = path.join(CLIPS_DIR, id + '.mp4');
    if (!existsSync(src)) continue;
    const buf = await fs.readFile(src);
    const v0 = hash(Buffer.concat([buf, Buffer.from(JSON.stringify(CLIP_SIZES) + 'gop6')]));
    const vv0 = hash(Buffer.concat([buf, Buffer.from(JSON.stringify({ desktop: VP9.desktop, mobile: VP9.mobile }) + 'vp9gop6')]));
    const info = await run(ffmpegPath, ['-hide_banner', '-i', src]).catch((e) => e.message);
    const dur = /Duration: (\d+):(\d+):(\d+\.\d+)/.exec(info);
    const dim = /Video: .*?, (\d{3,5})x(\d{3,5})/.exec(info);
    const fps = /(\d+(?:\.\d+)?) fps/.exec(info);
    const entry = {
      duration: dur ? +dur[1] * 3600 + +dur[2] * 60 + +dur[3] : 5,
      fps: fps ? +fps[1] : 24,
      width: dim ? +dim[1] : 1920,
      height: dim ? +dim[2] : 1080,
      lum: await frameBrightness(src),
    };
    for (const [kind, o] of Object.entries({ ...CLIP_SIZES, tiny: TINY })) {
      const tag = kind === 'desktop' ? 'd' : kind === 'mobile' ? 'm' : 't';
      const prev = prevManifest?.clips?.[id]?.[kind];
      const v = kind === 'tiny' ? hash(Buffer.concat([buf, Buffer.from(JSON.stringify(TINY) + 'gop6')])) : v0;
      const vv = kind === 'tiny' ? hash(Buffer.concat([buf, Buffer.from(JSON.stringify(VP9.tiny) + 'vp9gop6')])) : vv0;

      // H.264 (hardware decoded almost everywhere)
      const bin = path.join(CLIP_CACHE, id + '-' + tag + '.bin');
      const name = id + '-' + tag + '.txt';
      const dest = path.join(OUT, 'clips', name);
      if (FORCE || !existsSync(bin) || prev?.v !== v) {
        console.log('  clip ' + id + ' ' + kind + ': encoding (H.264)');
        const tmp = bin + '.tmp.mp4';
        await run(ffmpegPath, [
          '-hide_banner', '-loglevel', 'error', '-y', '-i', src, '-an',
          '-vf', 'scale=' + o.width + ':-2',
          '-c:v', 'libx264', '-preset', 'slow', '-crf', String(o.crf),
          '-g', '6', '-keyint_min', '6', '-sc_threshold', '0',
          '-pix_fmt', 'yuv420p', '-movflags', '+faststart', '-f', 'mp4', tmp,
        ]);
        await fs.rename(tmp, bin);
      }
      await scrambleFile(bin);
      if (FORCE || !existsSync(dest) || (await fs.stat(dest)).mtimeMs < (await fs.stat(bin)).mtimeMs) await publishClip(bin, dest);

      // VP9 (decoded in software by every browser that has WebCodecs)
      const binV = path.join(CLIP_CACHE, id + '-' + tag + 'v.bin');
      const nameV = id + '-' + tag + 'v.txt';
      const destV = path.join(OUT, 'clips', nameV);
      const w = VP9[kind];
      if (FORCE || !existsSync(binV) || prev?.alt?.v !== vv) {
        console.log('  clip ' + id + ' ' + kind + ': encoding (VP9)');
        const tmp = binV + '.tmp.mp4';
        await run(ffmpegPath, [
          '-hide_banner', '-loglevel', 'error', '-y', '-i', src, '-an',
          '-vf', 'scale=' + w.width + ':-2',
          '-c:v', 'libvpx-vp9', '-b:v', '0', '-crf', String(w.crf), '-row-mt', '1', '-cpu-used', '2',
          '-g', '6', '-keyint_min', '6', '-auto-alt-ref', '0', '-lag-in-frames', '0',
          '-pix_fmt', 'yuv420p', '-f', 'mp4', tmp,
        ]);
        await fs.rename(tmp, binV);
      }
      await scrambleFile(binV);
      if (FORCE || !existsSync(destV) || (await fs.stat(destV)).mtimeMs < (await fs.stat(binV)).mtimeMs) await publishClip(binV, destV);

      entry[kind] = {
        url: PUBLIC_BASE + '/clips/' + name + '?v=' + v + '-s2',
        bytes: (await fs.stat(dest)).size,
        v,
        alt: { url: PUBLIC_BASE + '/clips/' + nameV + '?v=' + vv + '-s2', bytes: (await fs.stat(destV)).size, v: vv },
      };
      if (AV1_ON && AV1[kind]) {
        const a = await encodeAv1(src, buf, id, tag, kind, AV1[kind], prev?.av1, '-vf', 'scale=' + AV1[kind].width + ':-2');
        // a dark, grainy clip can come out bigger in AV1 than in H.264: the page (fileIn in hero/clipfetch.ts) takes the AV1 copy only when it saves at least 15%
        entry[kind].av1 = a;
      }
    }
    // the clip for a phone held upright (see PORTRAIT)
    {
      const prev = prevManifest?.clips?.[id]?.portrait;
      const vp = hash(Buffer.concat([buf, Buffer.from(JSON.stringify(PORTRAIT) + 'gop6')]));
      const bin = path.join(CLIP_CACHE, id + '-p.bin');
      const dest = path.join(OUT, 'clips', id + '-p.txt');
      if (FORCE || !existsSync(bin) || prev?.v !== vp) {
        console.log('  clip ' + id + ' portrait: encoding (H.264)');
        const tmp = bin + '.tmp.mp4';
        const edge = (1 - PORTRAIT.band) / 2;
        await run(ffmpegPath, [
          '-hide_banner', '-loglevel', 'error', '-y', '-i', src, '-an',
          '-filter_complex',
          `[0:v]scale=${PORTRAIT.width}:-2,split[a][b];[a]crop=iw*${PORTRAIT.band}:ih:iw*${edge}:0[c];[b]gblur=sigma=28[bl];[bl][c]overlay=x=W*${edge}:y=0,format=yuv420p`,
          '-c:v', 'libx264', '-preset', 'slow', '-crf', String(PORTRAIT.crf),
          '-g', '6', '-keyint_min', '6', '-sc_threshold', '0',
          '-pix_fmt', 'yuv420p', '-movflags', '+faststart', '-f', 'mp4', tmp,
        ]);
        await fs.rename(tmp, bin);
      }
      await scrambleFile(bin);
      if (FORCE || !existsSync(dest) || (await fs.stat(dest)).mtimeMs < (await fs.stat(bin)).mtimeMs) await publishClip(bin, dest);
      // a browser that cannot decode H.264 itself gets the small full-frame VP9 clip of the phone instead
      entry.portrait = { url: PUBLIC_BASE + '/clips/' + id + '-p.txt?v=' + vp + '-s2', bytes: (await fs.stat(dest)).size, v: vp, alt: entry.mobile.alt };
      if (AV1_ON) {
      const edgeA = (1 - PORTRAIT.band) / 2;
      const av1p = await encodeAv1(src, buf, id, 'p', 'portrait', AV1.portrait, prev?.av1, '-filter_complex', `[0:v]scale=${AV1.portrait.width}:-2,split[a][b];[a]crop=iw*${PORTRAIT.band}:ih:iw*${edgeA}:0[c];[b]gblur=sigma=28[bl];[bl][c]overlay=x=W*${edgeA}:y=0,format=yuv420p`);
      entry.portrait.av1 = av1p;
      }
    }
    out[id] = entry;
  }
  return out;
}

/*
 * The map views (scenes 2 and 5) are where the first and the third clip come to rest, and a clip frame is a video frame:
 * softer than a picture, with the blocks of the video compression. So every one of them also gets a still picture of
 * its own, made from the original clip (not from the compressed copy the page plays): the last frames averaged (which
 * takes the compression noise out), enlarged with a good filter and sharpened. It is exactly the view the clip ends on,
 * so the page fades from the clip to it when it comes to rest, with no jump.
 */
const MAP_STILLS = [
  { id: 'map-1', clip: 'c1' },
  { id: 'map-2', clip: 'c3' },
];
async function processMapStills(prevManifest) {
  const out = {};
  await fs.mkdir(CLIP_CACHE, { recursive: true });
  for (const m of MAP_STILLS) {
    const src = path.join(CLIPS_DIR, m.clip + '.mp4');
    if (!existsSync(src)) continue;
    // A better picture of the same view can be dropped in: assets/hero/maps/<id>.png (or .jpg / .webp), for example the
    // frame from assets/hero/maps/<id>-from-video.png made bigger and sharper in an upscaler. It must show exactly the same
    // view (the same framing, 16:9) as that frame, because the page fades from the clip to it. It is used instead of the frame.
    const mine = findFile(path.join(SRC, 'maps'), m.id);
    if (mine) {
      const mv = hash(Buffer.concat([await fs.readFile(mine), Buffer.from('map-user3200')]));
      const mdest = path.join(OUT, m.id + '.webp');
      if (FORCE || !existsSync(mdest) || prevManifest?.maps?.[m.id]?.v !== mv) {
        console.log('  ' + m.id + ': using your picture ' + path.basename(mine));
        await sharp(mine).resize({ width: 3200, kernel: 'lanczos3' }).webp({ quality: 90 }).toFile(mdest);
      }
      const mm = await sharp(mdest).metadata();
      out[m.id] = { url: PUBLIC_BASE + '/' + m.id + '.webp?v=' + mv, width: mm.width, height: mm.height, aspect: mm.width / mm.height, v: mv };
      continue;
    }
    const v = hash(Buffer.concat([await fs.readFile(src), Buffer.from('map2560u1')]));
    const dest = path.join(OUT, m.id + '.webp');
    const prev = prevManifest?.maps?.[m.id];
    if (FORCE || !existsSync(dest) || prev?.v !== v) {
      console.log('  ' + m.id + ': making a sharp still from ' + m.clip);
      const png = path.join(CLIP_CACHE, m.id + '.png');
      await run(ffmpegPath, [
        '-hide_banner', '-loglevel', 'error', '-y', '-sseof', '-0.4', '-i', src,
        '-vf', 'tmix=frames=6,scale=2560:-2:flags=lanczos,unsharp=5:5:0.9:5:5:0.0',
        '-update', '1', '-frames:v', '40', png,
      ]);
      await run(ffmpegPath, ['-hide_banner', '-loglevel', 'error', '-y', '-i', png, '-c:v', 'libwebp', '-quality', '86', dest]);
    }
    const { default: sharp } = await import('sharp');
    const meta = await sharp(dest).metadata();
    out[m.id] = { url: PUBLIC_BASE + '/' + m.id + '.webp?v=' + v, width: meta.width, height: meta.height, aspect: meta.width / meta.height, v };
  }
  return out;
}

async function main() {
  await fs.mkdir(OUT, { recursive: true });
  const autoManifestFile = path.join(AUTO_DIR, 'manifest.json');
  const autoManifest = await readJson(autoManifestFile, {});
  const prevManifest = await readJson(path.join(OUT, 'manifest.json'), null);

  const manifest = { version: PIPELINE_VERSION, variants: {}, scenes: [] };
  for (const sceneId of [1, 2, 3, 4]) {
    const desktopKey = `scene-${sceneId}`;
    if (!findFile(SRC, desktopKey)) throw new Error(`Missing assets/hero/${desktopKey}.webp`);
    const scene = { id: sceneId, desktop: desktopKey, mobile: null };
    manifest.variants[desktopKey] = await processVariant(sceneId, desktopKey, false, autoManifest, prevManifest);
    const mobileKey = `scene-${sceneId}-m`;
    if (findFile(SRC, mobileKey)) {
      manifest.variants[mobileKey] = await processVariant(sceneId, mobileKey, true, autoManifest, prevManifest);
      scene.mobile = mobileKey;
    }
    manifest.scenes.push(scene);
  }

  // Top-down plates (scene-2a, scene-3a): colour + depth only, kept smaller than the source PNGs.
  for (const scene of manifest.scenes) {
    const key = `scene-${scene.id}a`;
    scene.aerial = null;
    if (!findFile(SRC, key)) continue;
    manifest.variants[key] = await processAerial(scene.id, key, autoManifest, prevManifest);
    scene.aerial = key;
  }

  // Camera-move clips (assets/hero/clips/c1..c4.mp4), re-encoded so scrubbing with the scroll is smooth:
  // a keyframe every 6 frames, no audio. Desktop and phone sizes.
  manifest.clips = await processClips(prevManifest);
  manifest.maps = await processMapStills(prevManifest);

  await fs.mkdir(AUTO_DIR, { recursive: true });
  await fs.writeFile(autoManifestFile, JSON.stringify(autoManifest, null, 2) + '\n');
  await fs.writeFile(path.join(OUT, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
  console.log('Hero assets ready.');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
