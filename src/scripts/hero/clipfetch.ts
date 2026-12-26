/*
 * Downloading the camera-move clips.
 *
 * The four clips are the biggest part of the hero (about 13 MB on a wide screen, 9 MB on a phone), and the first scene
 * change cannot happen before the first clip has arrived. So their download starts the moment the page's script runs,
 * in parallel with the 3D code, one clip after the other in the order the story needs them. The renderer picks the same
 * downloads up from here (it never starts a second one), and gives the memory back once a clip is decoded.
 * No three.js in this file: the page's first script uses it before the 3D code has even arrived.
 *
 * The quality ladder: every clip exists in a full size (the one that fits the screen) and in a tiny one (480 px wide, a
 * few hundred KB, see TINY in scripts/hero-assets.mjs). Everybody starts every clip with the full size. The download is
 * watched for its first second or two: if, at the speed it really has, it would take longer than a budget, it is
 * stopped and the tiny clip is taken instead. So a fast connection gets the full picture, a slow one gets the tiny
 * clips and reaches the first scene change in a moment. A weak device or a "data saver" visitor takes the tiny ones at once.
 */
import { diag } from './diag';

export interface ClipUrls {
  /** which clip this is ("c1".."c4"): with it the quality step is chosen (see planClip) */
  key?: string;
  url: string;
  /** the same clip in VP9, for browsers that cannot decode H.264 themselves */
  altUrl?: string;
  /** size of the file (the base64 text), to show how far the download is */
  bytes?: number;
  /** the same clip in AV1 (about 40% smaller): taken only by a device that decodes AV1 in hardware */
  av1?: { url: string; bytes?: number };
}

/**
 * Does this device decode AV1 in hardware? Only then is the AV1 copy used: a software AV1 decoder is slower than the
 * H.264 chip, and the clips are scrubbed with the scroll. MediaCapabilities says "power efficient" for hardware decoders.
 */
let av1Check: Promise<boolean> | null = null;
function av1InHardware(): Promise<boolean> {
  av1Check ??= (async () => {
    try {
      if (typeof VideoDecoder === 'undefined' || !navigator.mediaCapabilities) return false;
      const info = await navigator.mediaCapabilities.decodingInfo({
        type: 'file',
        video: { contentType: 'video/mp4; codecs="av01.0.08M.08"', width: 1600, height: 896, bitrate: 3_000_000, framerate: 24 },
      });
      if (!info.supported || !info.powerEfficient) return false;
      return !!(await VideoDecoder.isConfigSupported({ codec: 'av01.0.08M.08', codedWidth: 1600, codedHeight: 896 })).supported;
    } catch {
      return false;
    }
  })();
  return av1Check;
}

/** Which encoding of every clip this browser should take: AV1 when the device decodes it in hardware, else H.264 (hardware), else VP9. */
export async function preferredClipCodec(): Promise<'av1' | 'h264' | 'vp9'> {
  const asked = new URLSearchParams(location.search).get('codec');
  if (asked === 'h264') return 'h264';
  if (asked === 'av1') return 'av1'; // for testing: also on a device without hardware AV1
  if (await av1InHardware()) return 'av1';
  if (typeof VideoDecoder === 'undefined') return 'h264';
  const can = async (codec: string) => {
    try {
      return !!(await VideoDecoder.isConfigSupported({ codec, codedWidth: 1600, codedHeight: 896 })).supported;
    } catch {
      return false;
    }
  };
  if (await can('avc1.640033')) return 'h264';
  if (await can('vp09.00.41.08')) return 'vp9';
  return 'h264';
}

/* ------------------------------------------------------------------ the quality ladder */

const plans = new Map<string, { tiny?: ClipUrls; main: ClipUrls }>();
let forceTiny = false;
/** seconds a clip may take to arrive, at the speed it really has, for its full size to be kept (the first clip is what the first scene change waits for) */
const BUDGET_FIRST = 6;
const BUDGET_OTHER = 12;
/** the speed is judged between these moments after the first byte arrived (ms): the first sample must be long enough to mean something */
const JUDGE_FROM = 900;
const JUDGE_UNTIL = 3000;

export function planClip(key: string, main: ClipUrls, tiny?: ClipUrls) {
  plans.set(key, { main, tiny });
}

/** a weak device always gets the tiny clips */
export function setTinyOnly(on: boolean) {
  forceTiny = on;
}

function savingData(): boolean {
  return !!(navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData;
}

/** the file of one size in the codec this browser takes, and its size */
function fileIn(u: ClipUrls, codec: 'av1' | 'h264' | 'vp9'): { url: string; bytes: number } {
  // an AV1 copy that is not at least 15% smaller (a dark, grainy clip can come out bigger) is not worth the risk
  if (codec === 'av1' && u.av1 && u.bytes && u.av1.bytes && u.av1.bytes <= u.bytes * 0.85) return { url: u.av1.url, bytes: u.av1.bytes ?? 0 };
  if (codec === 'vp9' && u.altUrl) return { url: u.altUrl, bytes: 0 };
  return { url: u.url, bytes: u.bytes ?? 0 };
}

class TooSlow extends Error {}

const jobs = new Map<string, Promise<string>>();
const progress = new Map<string, { loaded: number; total: number; done: boolean }>();
const short = (url: string) => url.replace(/^.*\/clips\//, '').replace(/\?.*$/, '');

/**
 * One file as text (it is base64). `budget` (seconds) turns on the speed watch: if the download is running too
 * slowly to be finished in that time, it is stopped and TooSlow is thrown.
 */
async function download(id: string, url: string, urgent: boolean, bytes: number, budget = 0): Promise<string> {
  const t0 = performance.now();
  diag('clip-start', short(url));
  const ctl = new AbortController();
  const res = await fetch(url, { priority: urgent ? 'high' : 'low', signal: ctl.signal } as RequestInit);
  if (!res.ok) throw new Error(`${url}: ${res.status}`);
  const state = { loaded: 0, total: bytes || Number(res.headers.get('content-length')) || 0, done: false };
  progress.set(id, state);
  let text = '';
  if (res.body) {
    const reader = res.body.getReader();
    const dec = new TextDecoder();
    let first = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      const now = performance.now();
      if (!first) first = now;
      state.loaded += value.byteLength;
      text += dec.decode(value, { stream: true });
      const since = now - first;
      if (budget && state.total && since >= JUDGE_FROM && since <= JUDGE_UNTIL && state.loaded >= 60_000) {
        const rate = state.loaded / (since / 1000); // bytes per second since the first byte
        const eta = (state.total - state.loaded) / rate;
        if (eta > budget) {
          ctl.abort();
          reader.cancel().catch(() => undefined);
          diag('clip-too-slow', { clip: short(url), KBs: Math.round(rate / 1024), etaSeconds: Math.round(eta) });
          throw new TooSlow();
        }
      }
    }
    text += dec.decode();
  } else {
    text = await res.text();
  }
  state.done = true;
  diag('clip-done', { clip: short(url), seconds: +((performance.now() - t0) / 1000).toFixed(1), kb: Math.round(text.length / 1024) });
  return text;
}

async function load(a: ClipUrls, urgent: boolean): Promise<string> {
  const id = a.key ?? a.url;
  const codec = await preferredClipCodec();
  const plan = a.key ? plans.get(a.key) : undefined;
  if (!plan) {
    const f = fileIn(a, codec);
    return download(id, f.url, urgent, f.bytes);
  }
  const main = fileIn(plan.main, codec);
  const tiny = plan.tiny ? fileIn(plan.tiny, codec) : null;
  if (!tiny) return download(id, main.url, urgent, main.bytes);
  const forced = new URLSearchParams(location.search).get('clip');
  if (forced === 'main') return download(id, main.url, urgent, main.bytes);
  if (forced === 'tiny' || forceTiny || savingData()) {
    diag('clip-tier', { key: id, tier: 'tiny', why: forced === 'tiny' ? 'asked' : forceTiny ? 'weak device' : 'data saver' });
    return download(id, tiny.url, urgent, tiny.bytes);
  }
  try {
    const text = await download(id, main.url, urgent, main.bytes, id === 'c1' ? BUDGET_FIRST : BUDGET_OTHER);
    diag('clip-tier', { key: id, tier: 'main', codec });
    return text;
  } catch (err) {
    if (!(err instanceof TooSlow)) throw err;
    diag('clip-tier', { key: id, tier: 'tiny', why: 'slow connection', codec });
    return download(id, tiny.url, urgent, tiny.bytes);
  }
}

/** The clip as text, downloaded once however many callers ask (the quality step is chosen here). */
export function clipTextFor(a: ClipUrls, urgent = false): Promise<string> {
  const id = a.key ?? a.url;
  let p = jobs.get(id);
  if (!p) {
    p = load(a, urgent);
    p.catch((err) => {
      diag('clip-failed', { clip: id, error: String(err) });
      jobs.delete(id);
      progress.delete(id);
    });
    jobs.set(id, p);
  }
  return p;
}

/** The clip has been decoded: the downloaded text is not needed any more. */
export function forgetClipText(a: ClipUrls) {
  jobs.delete(a.key ?? a.url);
}

const queue: string[] = [];

/** How far the clip download that is still running is, 0..100 (null when all are done or nothing is known). */
export function clipProgress(): number | null {
  for (const id of queue) {
    const s = progress.get(id);
    if (!s) return 0; // not started yet
    if (!s.done) return s.total ? Math.min(99, Math.round((s.loaded / s.total) * 100)) : null;
  }
  return null;
}

/** Starts the downloads, one after the other, the first one at once and with high priority. */
export function prefetchClips(list: ClipUrls[]) {
  void (async () => {
    for (let i = 0; i < list.length; i++) {
      try {
        queue.push(list[i].key ?? list[i].url);
        await clipTextFor(list[i], i === 0);
      } catch {
        // the renderer asks again (and reports it) when it needs this clip
      }
    }
  })();
}
