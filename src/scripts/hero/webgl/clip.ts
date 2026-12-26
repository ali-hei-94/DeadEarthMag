/*
 * The camera-move clips without a <video> element.
 *
 * Download-manager extensions (IDM and the like) put a "download this video" bar on every <video> element,
 * even one that only holds a blob in memory. So the clips never become one: the mp4 data is read here, its
 * frames are decoded with WebCodecs (VideoDecoder) and the finished frames go to the GPU as pictures.
 *
 * The clips are written with a keyframe every few frames (see scripts/hero-assets.mjs), so showing any frame
 * means decoding one short group of pictures; the neighbouring groups are decoded ahead of the scroll.
 */
import * as THREE from 'three';

interface Sample {
  off: number;
  size: number;
  cts: number;
  sync: boolean;
}

interface Demuxed {
  samples: Sample[];
  timescale: number;
  /** H.264 only (the avcC box); VP9 and AV1 need none */
  description?: Uint8Array;
  codec: string;
  width: number;
  height: number;
}

interface Box {
  type: string;
  p: number;
  end: number;
}

/** Reads the one video track of an mp4: where every sample lies, when it is shown, and which are keyframes. */
function demux(buf: ArrayBuffer): Demuxed {
  const dv = new DataView(buf);
  const u8 = new Uint8Array(buf);
  const kids = (start: number, end: number): Box[] => {
    const out: Box[] = [];
    let o = start;
    while (o + 8 <= end) {
      let size = dv.getUint32(o);
      const type = String.fromCharCode(u8[o + 4], u8[o + 5], u8[o + 6], u8[o + 7]);
      let head = 8;
      if (size === 1) {
        size = Number(dv.getBigUint64(o + 8));
        head = 16;
      } else if (size === 0) size = end - o;
      if (size < head) break;
      out.push({ type, p: o + head, end: Math.min(end, o + size) });
      o += size;
    }
    return out;
  };
  const find = (list: Box[], type: string) => list.find((b) => b.type === type);
  const need = (b: Box | undefined, what: string) => {
    if (!b) throw new Error('mp4: no ' + what);
    return b;
  };

  const moov = need(find(kids(0, buf.byteLength), 'moov'), 'moov');
  for (const trak of kids(moov.p, moov.end).filter((b) => b.type === 'trak')) {
    const mdia = find(kids(trak.p, trak.end), 'mdia');
    if (!mdia) continue;
    const mk = kids(mdia.p, mdia.end);
    const hdlr = find(mk, 'hdlr');
    if (!hdlr || String.fromCharCode(u8[hdlr.p + 8], u8[hdlr.p + 9], u8[hdlr.p + 10], u8[hdlr.p + 11]) !== 'vide') continue;
    const mdhd = need(find(mk, 'mdhd'), 'mdhd');
    const timescale = dv.getUint32(mdhd.p + (u8[mdhd.p] === 1 ? 20 : 12));
    const minf = need(find(mk, 'minf'), 'minf');
    const stbl = need(find(kids(minf.p, minf.end), 'stbl'), 'stbl');
    const sb = kids(stbl.p, stbl.end);

    const stsd = need(find(sb, 'stsd'), 'stsd');
    const entry = need(kids(stsd.p + 8, stsd.end)[0], 'sample entry');
    const width = dv.getUint16(entry.p + 24);
    const height = dv.getUint16(entry.p + 26);
    const sub = kids(entry.p + 78, entry.end);
    const hex = (v: number) => v.toString(16).padStart(2, '0');
    const two = (v: number) => String(v).padStart(2, '0');
    let description: Uint8Array | undefined;
    let codec: string;
    if (entry.type === 'avc1' || entry.type === 'avc3') {
      const avcC = need(find(sub, 'avcC'), 'avcC');
      description = u8.slice(avcC.p, avcC.end);
      codec = 'avc1.' + hex(description[1]) + hex(description[2]) + hex(description[3]);
    } else if (entry.type === 'vp09') {
      const vpcC = need(find(sub, 'vpcC'), 'vpcC');
      codec = 'vp09.' + two(u8[vpcC.p + 4]) + '.' + two(u8[vpcC.p + 5]) + '.' + two(u8[vpcC.p + 6] >> 4);
    } else if (entry.type === 'av01') {
      // av1C: marker/version, then profile(3) + level(5), then tier(1) + high bit depth(1) + twelve bit(1) + ...; the sequence header travels in the keyframes, so no description is needed
      const av1C = need(find(sub, 'av1C'), 'av1C');
      const profile = u8[av1C.p + 1] >> 5;
      const level = u8[av1C.p + 1] & 31;
      const high = (u8[av1C.p + 2] & 0x80) !== 0;
      const bits = (u8[av1C.p + 2] & 0x40) !== 0 ? ((u8[av1C.p + 2] & 0x20) !== 0 ? 12 : 10) : 8;
      codec = 'av01.' + profile + '.' + two(level) + (high ? 'H' : 'M') + '.' + two(bits);
    } else {
      throw new Error('mp4: unsupported video (' + entry.type + ')');
    }

    // sizes
    const stsz = need(find(sb, 'stsz'), 'stsz');
    const fixed = dv.getUint32(stsz.p + 4);
    const n = dv.getUint32(stsz.p + 8);
    const sizes = new Array<number>(n);
    for (let i = 0; i < n; i++) sizes[i] = fixed || dv.getUint32(stsz.p + 12 + i * 4);

    // chunk offsets
    const stco = find(sb, 'stco');
    const co64 = find(sb, 'co64');
    const chunks: number[] = [];
    if (stco) {
      const c = dv.getUint32(stco.p + 4);
      for (let i = 0; i < c; i++) chunks.push(dv.getUint32(stco.p + 8 + i * 4));
    } else {
      const b = need(co64, 'stco');
      const c = dv.getUint32(b.p + 4);
      for (let i = 0; i < c; i++) chunks.push(Number(dv.getBigUint64(b.p + 8 + i * 8)));
    }

    // samples per chunk
    const stsc = need(find(sb, 'stsc'), 'stsc');
    const sc = dv.getUint32(stsc.p + 4);
    const offs = new Array<number>(n);
    let s = 0;
    for (let e = 0; e < sc; e++) {
      const first = dv.getUint32(stsc.p + 8 + e * 12);
      const per = dv.getUint32(stsc.p + 12 + e * 12);
      const nextFirst = e + 1 < sc ? dv.getUint32(stsc.p + 8 + (e + 1) * 12) : chunks.length + 1;
      for (let c = first; c < nextFirst; c++) {
        let o = chunks[c - 1];
        for (let k = 0; k < per && s < n; k++) {
          offs[s] = o;
          o += sizes[s];
          s++;
        }
      }
    }

    // decode times, then show times (B-frames shift them)
    const stts = need(find(sb, 'stts'), 'stts');
    const tc = dv.getUint32(stts.p + 4);
    const cts = new Array<number>(n).fill(0);
    let i = 0;
    let t = 0;
    for (let e = 0; e < tc; e++) {
      const count = dv.getUint32(stts.p + 8 + e * 8);
      const delta = dv.getUint32(stts.p + 12 + e * 8);
      for (let k = 0; k < count && i < n; k++) {
        cts[i++] = t;
        t += delta;
      }
    }
    const ctts = find(sb, 'ctts');
    if (ctts) {
      const cc = dv.getUint32(ctts.p + 4);
      let j = 0;
      for (let e = 0; e < cc; e++) {
        const count = dv.getUint32(ctts.p + 8 + e * 8);
        const off = dv.getInt32(ctts.p + 12 + e * 8);
        for (let k = 0; k < count && j < n; k++) cts[j++] += off;
      }
    }
    const lowest = Math.min(...cts);

    // keyframes
    const stss = find(sb, 'stss');
    const sync = new Array<boolean>(n).fill(!stss);
    if (stss) {
      const c = dv.getUint32(stss.p + 4);
      for (let e = 0; e < c; e++) sync[dv.getUint32(stss.p + 8 + e * 4) - 1] = true;
    }

    const samples: Sample[] = [];
    for (let k = 0; k < n; k++) samples.push({ off: offs[k], size: sizes[k], cts: cts[k] - lowest, sync: sync[k] });
    return { samples, timescale, description, codec, width, height };
  }
  throw new Error('mp4: no video track');
}

/*
 * The clip files are scrambled (see scripts/hero-assets.mjs, scrambleFile): a 4 byte tag "DEC1" and then every
 * byte mixed with a fixed key, so that download-manager extensions cannot take them for video. This undoes it.
 * A file without the tag is plain mp4 and is returned as it is.
 */
const CLIP_KEY = [0x5d, 0x31, 0xa7, 0x4c, 0x92, 0xe8, 0x0b, 0x76];
/** the clip file the site serves is text (base64 of the scrambled bytes); this gives the bytes back */
export function decodeClipText(text: string): ArrayBuffer {
  const bin = atob(text);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < out.length; i++) out[i] = bin.charCodeAt(i);
  return out.buffer;
}
export function unwrapClip(buf: ArrayBuffer): ArrayBuffer {
  const u = new Uint8Array(buf);
  if (u.length < 8 || u[0] !== 0x44 || u[1] !== 0x45 || u[2] !== 0x43 || u[3] !== 0x31) return buf;
  const out = new Uint8Array(u.length - 4);
  for (let i = 0; i < out.length; i++) out[i] = u[i + 4] ^ CLIP_KEY[i & 7];
  return out.buffer;
}

export { preferredClipCodec } from '../clipfetch';

export interface ClipPlayer {
  tex: THREE.Texture;
  width: number;
  height: number;
  frames: number;
  /** show the frame at 0..1 (decodes in the background; the last finished frame stays until the new one is ready) */
  seek(t01: number): void;
  /**
   * Decode the groups around a frame in the direction the clip is about to travel (+1 or -1) without showing
   * it, so the move starts with its frames ready. Keeps little in memory while it waits.
   */
  warm(t01: number, travel: number): void;
  /** forget the decoded frames (the clip is not coming up soon) */
  release(): void;
  /** the frame that was on screen before the last cut in the footage, and how much of it still shows (1 at the cut, 0 after a third of a second) */
  texPrev: THREE.Texture;
  dissolve(): number;
  /** the frame being shown, and whether the frame asked for is still being decoded */
  state(): { frame: number; busy: boolean };
}

/** Rejects when this browser cannot decode the clip with WebCodecs (the caller then falls back to a <video>). */
export async function openClip(buf: ArrayBuffer, lum?: number[]): Promise<ClipPlayer> {
  if (typeof VideoDecoder === 'undefined' || typeof EncodedVideoChunk === 'undefined') throw new Error('no WebCodecs');
  const d = demux(buf);
  const { samples, timescale } = d;
  const n = samples.length;
  const data = new Uint8Array(buf);
  const config: VideoDecoderConfig = { codec: d.codec, codedWidth: d.width, codedHeight: d.height, optimizeForLatency: true };
  if (d.description) config.description = d.description;
  const support = await VideoDecoder.isConfigSupported(config);
  if (!support.supported) throw new Error('codec not supported: ' + d.codec);

  const ts = (sm: Sample) => Math.round((sm.cts * 1e6) / timescale);
  // presentation order: frame f is the sample shown f-th
  const byPres = samples.map((_, i) => i).sort((a, b) => samples[a].cts - samples[b].cts);
  const presOfTs = new Map<number, number>();
  byPres.forEach((si, f) => presOfTs.set(ts(samples[si]), f));
  // groups of pictures: a keyframe and everything up to the next one (in decode order)
  const gops: number[] = [];
  const gopOfSample = new Array<number>(n);
  samples.forEach((sm, i) => {
    if (sm.sync || gops.length === 0) gops.push(i);
    gopOfSample[i] = gops.length - 1;
  });
  const gopOfFrame = byPres.map((si) => gopOfSample[si]);

  let target: { frames: Map<number, ImageBitmap>; waiting: Promise<void>[] } | null = null;
  let decoder: VideoDecoder | null = null;
  const makeDecoder = () => {
    const dec = new VideoDecoder({
      output: (fr) => {
        const f = presOfTs.get(fr.timestamp);
        const t = target;
        if (f === undefined || !t) {
          fr.close();
          return;
        }
        t.waiting.push(
          createImageBitmap(fr)
            .then((b) => {
              t.frames.set(f, b);
            })
            .finally(() => fr.close()),
        );
      },
      error: () => {
        decoder = null; // built again on the next request
      },
    });
    dec.configure(config);
    return dec;
  };

  /** decodes the groups g0..g1 (neighbours, in order) in one go: one flush for the lot, which is what makes it fast */
  async function decodeRun(g0: number, g1: number): Promise<Map<number, Map<number, ImageBitmap>>> {
    if (!decoder || decoder.state === 'closed') decoder = makeDecoder();
    const dec = decoder;
    const t = { frames: new Map<number, ImageBitmap>(), waiting: [] as Promise<void>[] };
    target = t;
    const end = g1 + 1 < gops.length ? gops[g1 + 1] : n;
    for (let i = gops[g0]; i < end; i++) {
      const sm = samples[i];
      dec.decode(new EncodedVideoChunk({ type: sm.sync ? 'key' : 'delta', timestamp: ts(sm), data: data.subarray(sm.off, sm.off + sm.size) }));
    }
    await dec.flush();
    await Promise.all(t.waiting);
    target = null;
    const out = new Map<number, Map<number, ImageBitmap>>();
    for (let g = g0; g <= g1; g++) out.set(g, new Map());
    for (const [f, b] of t.frames) out.get(gopOfFrame[f])?.set(f, b);
    return out;
  }

  const cache = new Map<number, Map<number, ImageBitmap>>();
  const firstRun = await decodeRun(0, 0);
  cache.set(0, firstRun.get(0)!);
  const first = cache.get(0)!.get(0);
  if (!first) throw new Error('first frame did not decode');

  const tex = new THREE.Texture(first as unknown as HTMLImageElement);
  tex.flipY = false;
  tex.generateMipmaps = false;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.colorSpace = THREE.NoColorSpace;
  tex.needsUpdate = true;

  // a cut in the footage (the picture jumps from dark smoke to a bright city in two frames) is shown as a short dissolve:
  // the frame from before the cut is kept and fades out over the new one
  const texPrev = new THREE.Texture(first as unknown as HTMLImageElement);
  texPrev.flipY = false;
  texPrev.generateMipmaps = false;
  texPrev.minFilter = THREE.LinearFilter;
  texPrev.magFilter = THREE.LinearFilter;
  texPrev.colorSpace = THREE.NoColorSpace;
  texPrev.needsUpdate = true;
  let prevBmp: ImageBitmap | null = null;
  let cutAt = -1e9;
  const DISSOLVE_MS = 380;

  /** how many groups ahead (in the direction of travel) are kept decoded: a few while the clip plays, one while it waits */
  const AHEAD = 4;
  let want = 0;
  let shown = 0;
  let dir = 1;
  let ahead = AHEAD;
  let running = false;
  let current: ImageBitmap = first;

  const present = () => {
    const bmp = cache.get(gopOfFrame[want])?.get(want);
    if (bmp && bmp !== current) {
      if (lum && Math.abs((lum[want] ?? 0) - (lum[shown] ?? 0)) > 0.12) {
        prevBmp = current;
        texPrev.image = current as unknown as HTMLImageElement;
        texPrev.needsUpdate = true;
        cutAt = performance.now();
      }
      current = bmp;
      shown = want;
      tex.image = bmp as unknown as HTMLImageElement;
      tex.needsUpdate = true;
    }
  };

  /** keeps one group behind and `ahead` groups in front of the frame being shown; closes everything else */
  const evict = () => {
    const g = gopOfFrame[want];
    const lo = g - (dir > 0 ? 1 : ahead);
    const hi = g + (dir > 0 ? ahead : 1);
    for (const [k, frames] of cache) {
      if (k >= lo && k <= hi) continue;
      for (const b of frames.values()) if (b !== current && b !== prevBmp) b.close();
      cache.delete(k);
    }
  };

  const pump = async () => {
    if (running) return;
    running = true;
    try {
      for (;;) {
        const g = gopOfFrame[want];
        let run: [number, number] | null = null;
        if (!cache.has(g)) {
          run = [g, g]; // the frame on screen first, as quickly as possible
        } else {
          // then what the scroll will need next: the groups ahead (and, while playing, one behind), as one batch
          const lo = Math.max(0, g - (dir > 0 ? 1 : ahead));
          const hi = Math.min(gops.length - 1, g + (dir > 0 ? ahead : 1));
          let a = -1;
          for (let k = dir > 0 ? g + 1 : g - 1; k >= lo && k <= hi; k += dir) {
            if (!cache.has(k)) {
              a = k;
              break;
            }
          }
          if (a >= 0) {
            let b = a;
            while (b + dir >= lo && b + dir <= hi && !cache.has(b + dir)) b += dir;
            run = a <= b ? [a, b] : [b, a];
          }
        }
        if (!run) break;
        const got = await decodeRun(run[0], run[1]);
        for (const [k, frames] of got) cache.set(k, frames);
        present();
        evict();
      }
    } catch {
      decoder = null;
    } finally {
      running = false;
    }
  };

  const goTo = (t01: number, travel: number) => {
    const f = Math.min(n - 1, Math.max(0, Math.round(t01 * (n - 1))));
    if (f !== want) {
      dir = f > want ? 1 : -1;
      want = f;
    }
    if (travel !== 0) dir = travel;
    present();
    void pump();
  };

  return {
    tex,
    width: first.width,
    height: first.height,
    frames: n,
    seek(t01) {
      ahead = AHEAD;
      goTo(t01, 0);
    },
    warm(t01, travel) {
      ahead = 1;
      goTo(t01, travel);
    },
    release() {
      ahead = 0;
      for (const [k, frames] of cache) {
        for (const b of frames.values()) if (b !== current) b.close();
        cache.delete(k);
      }
    },
    texPrev,
    dissolve: () => {
      const age = performance.now() - cutAt;
      if (age >= DISSOLVE_MS) return 0;
      const x = 1 - age / DISSOLVE_MS;
      return x * x * (3 - 2 * x);
    },
    state: () => ({ frame: shown, busy: !cache.has(gopOfFrame[want]) }),
  };
}
