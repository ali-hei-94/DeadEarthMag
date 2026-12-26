import { computeFrame, SCENE_STOPS, setClipBrightness, TOTAL_VH, type Frame, type LayerKey } from './timeline';
import { createHeroSound } from './sound';
import { createTypist, fitWords } from './typing';
import { clipProgress, planClip, prefetchClips, setTinyOnly } from './clipfetch';
import { diag, showDiagPanel } from './diag';
import type { HeroAsset, HeroRenderer } from './webgl/renderer';

interface ManifestImage {
  w: number;
  url: string;
}
interface ManifestVariant {
  width: number;
  height: number;
  aspect: number;
  images: { avif: ManifestImage[]; webp: ManifestImage[] };
  aux: string;
  depth: string;
  geometry: { planet?: { x: number; y: number; r: number } };
}
interface ManifestClip {
  duration: number;
  fps: number;
  lum?: number[];
  desktop: ManifestFile;
  mobile: ManifestFile;
  /** a phone held upright: 1280 px wide, sharp only in the middle half of the picture (see PORTRAIT in scripts/hero-assets.mjs) */
  portrait?: ManifestFile;
  /** the lowest step of the quality ladder: 480 px wide, a few hundred KB (see TINY in scripts/hero-assets.mjs) */
  tiny?: ManifestFile;
}
/** one file of a clip: the H.264 one, its VP9 copy (alt) and, for the bigger sizes, its AV1 copy */
interface ManifestFile {
  url: string;
  bytes?: number;
  alt?: { url: string };
  av1?: { url: string; bytes?: number };
}
interface ManifestMap {
  url: string;
  aspect: number;
}
interface Manifest {
  maps?: Record<string, ManifestMap>;
  variants: Record<string, ManifestVariant>;
  scenes: { id: number; desktop: string; mobile: string | null }[];
  clips?: Record<string, ManifestClip>;
}

type Mode = 'static' | 'css' | 'lite' | 'full';

function detectMode(): Mode {
  const forced = new URLSearchParams(location.search).get('hero');
  if (forced === 'static' || forced === 'css' || forced === 'lite' || forced === 'full') return forced;
  if (!document.documentElement.classList.contains('de-motion')) return 'static';
  const nav = navigator as Navigator & { deviceMemory?: number };
  const weak =
    matchMedia('(pointer: coarse)').matches ||
    (navigator.hardwareConcurrency ?? 8) <= 4 ||
    (nav.deviceMemory ?? 8) <= 4;
  return weak ? 'lite' : 'full';
}

/* ------------------------------------------------------------------ static (reduced motion) */

function initStatic(root: HTMLElement) {
  root.classList.add('hero--static');
  const scenes = root.querySelectorAll<HTMLElement>('.hero__scene');
  if (!('IntersectionObserver' in window)) {
    scenes.forEach((s) => s.classList.add('is-visible'));
    return;
  }
  const io = new IntersectionObserver(
    (entries) => {
      for (const e of entries) {
        if (e.isIntersecting) {
          e.target.classList.add('is-visible');
          io.unobserve(e.target);
        }
      }
    },
    { threshold: 0.2 },
  );
  scenes.forEach((s) => io.observe(s));
}

/* ------------------------------------------------------------------ assets for the renderer */

function buildAssets(manifest: Manifest, lite: boolean, capWidth: number, posterUrl: string | null, clipFor: (c: ManifestClip) => ManifestFile): HeroAsset[] {
  const out: HeroAsset[] = [];
  const pick = (v: ManifestVariant) => {
    const list = [...v.images.webp].sort((a, b) => a.w - b.w);
    return [...list].filter((i) => i.w <= capWidth).pop() ?? list[0];
  };
  const stills: Record<string, [LayerKey, number]> = { 'scene-1': ['s1', 1], 'scene-2': ['s2', 2], 'scene-3': ['s3', 3], 'scene-4': ['s4', 4] };
  for (const [name, [key, which]] of Object.entries(stills)) {
    const v = manifest.variants[name];
    if (!v) continue;
    // the opening picture is already on the page (the poster): its file is in the browser's cache, so the 3D layer starts from that one
    const fromPoster = which === 1 && posterUrl;
    out.push({ kind: 'still', key, color: fromPoster ? posterUrl : pick(v).url, colorAlt: fromPoster ? pick(v).url : undefined, depth: v.depth, aux: v.aux || null, aspect: v.aspect, which, planet: v.geometry?.planet });
  }
  // the sharp stills of the two map views (a clip frame is softer): shown over the clip while the scene rests
  for (const [id, key] of [['map-1', 'm1'], ['map-2', 'm2']] as const) {
    const m = manifest.maps?.[id];
    if (m) out.push({ kind: 'still', key, color: m.url, depth: null, aux: null, aspect: m.aspect, which: 7 });
  }
  for (const id of ['c1', 'c2', 'c3', 'c4'] as const) {
    const c = manifest.clips?.[id];
    if (!c) continue;
    const pick = clipFor(c);
    out.push({ kind: 'clip', key: id, url: pick.url, altUrl: pick.alt?.url, duration: c.duration, fps: c.fps, lum: c.lum });
  }
  return out;
}

/* ------------------------------------------------------------------ motion */

/** Start right after the first paint (not after the whole page has loaded): the opening shot must not wait. */
function whenIdle(fn: () => void) {
  let ran = false;
  const go = () => {
    if (ran) return;
    ran = true;
    fn();
  };
  requestAnimationFrame(() => setTimeout(go, 0));
  setTimeout(go, 300); // a hidden tab never runs animation frames
}

/**
 * On a phone the sound button is pinned right under the menu icon, as wide as its lines, and stays there for the whole page, also when the story
 * has ended and the footer is on screen. The stage clips everything inside it, so on a phone the button lives in the hero
 * itself (position: fixed, see hero.css); on a wide screen it goes back into the corner of the stage.
 */
function pinSoundButton(root: HTMLElement, stage: HTMLElement, button: HTMLButtonElement) {
  const phone = matchMedia('(max-width: 767px)');
  const toggle = document.querySelector<HTMLElement>('[data-menu-toggle]');
  const bars = document.querySelector<HTMLElement>('.site-header__bars');
  const pin = () => {
    if (!phone.matches || !toggle || !bars) return;
    const box = toggle.getBoundingClientRect();
    const line = bars.getBoundingClientRect();
    if (!line.width) return;
    // the box is as wide as the menu lines and sits exactly under them
    button.style.setProperty('--sound-size', `${line.width.toFixed(1)}px`);
    button.style.setProperty('--sound-x', `${line.left.toFixed(1)}px`);
    button.style.setProperty('--sound-y', `${Math.round(box.bottom + 8)}px`);
  };
  const place = () => {
    (phone.matches ? root : stage).appendChild(button);
    pin();
  };
  place();
  phone.addEventListener('change', place);
  addEventListener('resize', pin);
  addEventListener('orientationchange', pin);
  void document.fonts?.ready.then(pin);
}

function initMotion(root: HTMLElement, mode: Exclude<Mode, 'static'>) {
  const track = root.querySelector<HTMLElement>('.hero__track')!;
  const stage = root.querySelector<HTMLElement>('.hero__stage')!;
  const canvas = root.querySelector<HTMLCanvasElement>('.hero__canvas')!;
  const media = [...root.querySelectorAll<HTMLElement>('.hero__media')];
  const captions = [...root.querySelectorAll<HTMLElement>('.hero__caption')];
  const hint = root.querySelector<HTMLElement>('.hero__hint');
  const hop = root.querySelector<HTMLElement>('.hero__hop');
  let hopOn = false;
  let hopDone = false;
  const skip = root.querySelector<HTMLAnchorElement>('.hero__skip');
  const manifest = JSON.parse(root.querySelector('[data-hero-manifest]')!.textContent!) as Manifest;
  document.documentElement.classList.add('de-smooth');
  /* a refresh (or the back button) starts the story at its first scene: the browser would put the page back on the scene it was on, whose pictures have not arrived yet, and that shows black */
  if (!location.hash) {
    try {
      history.scrollRestoration = 'manual';
    } catch {
      /* an old browser: the page is simply put back where it was */
    }
    if (scrollY > 0) scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
  }

  /* how sharp the picture is drawn: a phone is as sharp as it can be unless it reports little memory, and the renderer lowers it itself if the device cannot keep up */
  const navInfo = navigator as Navigator & { deviceMemory?: number };
  const weakDevice = (navInfo.deviceMemory ?? 8) <= 2 || (navigator.hardwareConcurrency ?? 8) <= 2;
  const phoneScreen = matchMedia('(max-width: 767px)').matches;
  const capWidth = weakDevice ? 1280 : Infinity;
  const dprCap = weakDevice ? 1 : phoneScreen ? 2 : mode === 'lite' ? 1.25 : 1.5;
  /* the camera-move clips start downloading now, before anything else needs them (the first scene change cannot happen without the first) */
  // which clip file: a phone held upright gets the one sharp in the middle, other phones and weak devices the small full-frame one, the rest the big one
  const upright = phoneScreen && matchMedia('(orientation: portrait)').matches;
  const smallClips = mode === 'lite' || phoneScreen;
  const clipFor = (c: ManifestClip) => (upright && c.portrait ? c.portrait : smallClips ? c.mobile : c.desktop);
  diag('init', { mode, size: `${innerWidth}x${innerHeight}`, devicePixelRatio, dprCap, capWidth, upright, smallClips });
  // the quality ladder: every clip has a tiny size next to the one that fits the screen; clipfetch.ts chooses between them (a weak device always takes the tiny one)
  setTinyOnly(weakDevice);
  for (const id of ['c1', 'c2', 'c3', 'c4'] as const) {
    const c = manifest.clips?.[id];
    if (!c) continue;
    const main = clipFor(c);
    planClip(id, { url: main.url, altUrl: main.alt?.url, bytes: main.bytes, av1: main.av1 }, c.tiny ? { url: c.tiny.url, altUrl: c.tiny.alt?.url, bytes: c.tiny.bytes } : undefined);
  }
  if (mode !== 'css') prefetchClips((['c1', 'c2', 'c3', 'c4'] as const).flatMap((id) => (manifest.clips?.[id] ? [{ key: id, url: clipFor(manifest.clips[id]).url, altUrl: clipFor(manifest.clips[id]).alt?.url, bytes: clipFor(manifest.clips[id]).bytes, av1: clipFor(manifest.clips[id]).av1 }] : [])));

  /* the words are typed and the scenes have sound (sound.ts, typing.ts) */
  const sound = createHeroSound();
  const soundButton = root.querySelector<HTMLButtonElement>('.hero__sound');
  if (sound && soundButton) sound.bind(soundButton);
  if (soundButton) pinSoundButton(root, stage, soundButton);
  root.classList.add('hero--typing');
  const typist = createTypist(captions, (kind, ch, n) => sound?.tick(kind, ch, n));
  /* the renderer (three.js and the shaders) is fetched at once, in parallel with everything else, not when the page is idle */
  const rendererModule = mode === 'css' ? null : import('./webgl/renderer');
  rendererModule?.catch(() => undefined);
  /* the opening picture is the poster: the first words are typed as soon as it is on screen, without waiting for the canvas */
  const poster = root.querySelector<HTMLImageElement>('.hero__scene[data-scene="1"] .hero__media img');
  let posterReady = !poster || (poster.complete && poster.naturalWidth > 0);
  if (!posterReady) {
    const done = () => {
      posterReady = true;
      diag('poster-loaded');
    };
    poster!.addEventListener('load', done, { once: true });
    poster!.addEventListener('error', done, { once: true });
  }
  fitWords(captions, stage);
  for (const id of ['c1', 'c2', 'c3', 'c4'] as const) {
    const lum = manifest.clips?.[id]?.lum;
    if (lum) setClipBrightness(id, lum);
  }

  skip?.addEventListener('click', (e) => {
    const dest = document.querySelector<HTMLElement>(skip.hash);
    if (!dest) return;
    e.preventDefault();
    dest.scrollIntoView({ behavior: 'smooth', block: 'start' });
    dest.setAttribute('tabindex', '-1');
    dest.focus({ preventScroll: true });
  });

  /* progress straight from the scroll position: no library between the finger and the camera */
  const readTarget = () => {
    const r = track.getBoundingClientRect();
    const span = Math.max(1, r.height - stage.clientHeight);
    return Math.min(1, Math.max(0, -r.top / span));
  };
  let target = readTarget();
  let progress = target;

  /* size */
  let W = stage.clientWidth || innerWidth;
  let H = stage.clientHeight || innerHeight;
  let renderer: HeroRenderer | null = null;
  new ResizeObserver(() => {
    W = stage.clientWidth || innerWidth;
    H = stage.clientHeight || innerHeight;
    renderer?.resize(W, H);
  }).observe(stage);

  /* pointer, touch and tilt all feed one smoothed value (-1..1) */
  const pointer: [number, number] = [0, 0];
  const ptrS: [number, number] = [0, 0];
  let ptrOn = 0;
  let lastMove = -99;
  let clock = 0;
  const par: [number, number] = [0, 0];
  const fine = matchMedia('(pointer: fine)').matches;
  let touching = false;
  const setPointer = (e: PointerEvent) => {
    pointer[0] = (e.clientX / innerWidth) * 2 - 1;
    pointer[1] = (e.clientY / innerHeight) * 2 - 1;
  };
  let tiltOn = false;
  const listenTilt = () => {
    if (tiltOn) return;
    tiltOn = true;
    let base: [number, number] | null = null;
    addEventListener(
      'deviceorientation',
      (e) => {
        if (touching || e.beta == null || e.gamma == null) return;
        base ??= [e.gamma, e.beta];
        const clamp = (v: number) => Math.max(-1, Math.min(1, v));
        pointer[0] = clamp((e.gamma - base[0]) / 18);
        pointer[1] = clamp((e.beta - base[1]) / 18);
      },
      { passive: true },
    );
  };
  let motionAsked = false;
  const requestIosMotion = () => {
    const DOE = DeviceOrientationEvent as unknown as { requestPermission?: () => Promise<string> };
    if (motionAsked || typeof DOE.requestPermission !== 'function') return;
    motionAsked = true;
    void DOE.requestPermission()
      .then((state) => {
        if (state === 'granted') listenTilt();
      })
      .catch(() => undefined);
  };
  addEventListener(
    'pointerdown',
    (e) => {
      touching = true;
      setPointer(e);
      requestIosMotion();
    },
    { passive: true },
  );
  addEventListener(
    'pointermove',
    (e) => {
      if (e.pointerType === 'touch') {
        if (touching) setPointer(e);
        return;
      }
      if (fine) {
        setPointer(e);
        lastMove = clock;
      }
    },
    { passive: true },
  );
  const release = () => {
    touching = false;
    if (!fine) pointer[0] = pointer[1] = 0;
  };
  addEventListener('pointerup', release, { passive: true });
  addEventListener('pointercancel', release);
  if (!fine && 'DeviceOrientationEvent' in window) {
    const DOE = DeviceOrientationEvent as unknown as { requestPermission?: unknown };
    if (typeof DOE.requestPermission !== 'function') listenTilt();
  }

  /* visibility */
  let onScreen = true;
  new IntersectionObserver(([e]) => {
    onScreen = e.isIntersecting;
  }).observe(track);

  /* captions and hint */
  const lastCaption = [-1, -1, -1, -1, -1, -1];
  let lastHint = -1;
  function writeOverlay(f: Frame) {
    f.captions.forEach((v, i) => {
      const q = Math.round(v * 200) / 200;
      if (q === lastCaption[i]) return;
      lastCaption[i] = q;
      const el = captions[i];
      el.style.opacity = String(q);
      el.style.transform = `translate3d(0, ${((1 - q) * 18).toFixed(2)}px, 0)`;
      el.style.visibility = q < 0.01 ? 'hidden' : 'visible';
      el.toggleAttribute('aria-hidden', q < 0.5);
    });
    const h = Math.round(f.hint * 100) / 100;
    if (hint && h !== lastHint) {
      lastHint = h;
      hint.style.opacity = String(h);
      hint.style.visibility = h < 0.01 ? 'hidden' : 'visible';
    }
  }

  /* CSS fallback: the four pictures cross-fade at the four rest points (no clips) */
  const lastMedia: string[] = [];
  function writeCss(f: Frame) {
    const p = f.p;
    const fade = (a: number, b: number) => Math.min(1, Math.max(0, (p - a) / (b - a)));
    // the six pictures cross-fade halfway between two scenes
    const cuts = [0.09, 0.28, 0.48, 0.68, 0.89];
    const op = [0, 1, 2, 3, 4, 5].map((i) => (i === 0 ? 1 : fade(cuts[i - 1] - 0.03, cuts[i - 1] + 0.03)) * (i === 5 ? 1 : 1 - fade(cuts[i] - 0.03, cuts[i] + 0.03)));
    const zoom = [0, 0.181, 0.381, 0.581, 0.781, 1].map((stop) => 1 + Math.abs(p - stop) * 0.12);
    media.forEach((el, i) => {
      const shown = op[i];
      const css = `${shown.toFixed(3)}|${zoom[i].toFixed(3)}`;
      if (css === lastMedia[i]) return;
      lastMedia[i] = css;
      el.style.opacity = shown.toFixed(3);
      el.style.visibility = shown < 0.003 ? 'hidden' : 'visible';
      el.style.transform = `scale(${Math.max(1, zoom[i]).toFixed(3)})`;
    });
  }

  // while a scene change waits for its clip, this shows what is happening (and how far the download is)
  const loadingBox = document.createElement('div');
  loadingBox.className = 'hero__loading';
  loadingBox.setAttribute('role', 'status');
  loadingBox.innerHTML = '<span></span><i><b></b></i>';
  stage.appendChild(loadingBox);
  const loadingText = loadingBox.firstElementChild as HTMLElement;
  const loadingBar = loadingBox.querySelector('b') as HTMLElement;
  const baseLoading = root.dataset.loadingText ?? '';
  const showLoading = () => {
    const pct = clipProgress();
    loadingText.textContent = pct === null ? baseLoading : `${baseLoading} ${pct}%`;
    loadingBar.style.width = `${pct ?? 100}%`;
  };

  let cssMode = mode === 'css';
  let glState: 'idle' | 'loading' | 'ready' | 'failed' = mode === 'css' ? 'failed' : 'idle';
  const setCss = (on: boolean) => {
    if (on !== cssMode) diag('plain-pictures', on);
    cssMode = on;
    root.classList.toggle('hero--css', on);
    // the plain pictures of the later scenes are only fetched now (they are lazy), as they are what the page shows
    if (on) for (const img of root.querySelectorAll<HTMLImageElement>('.hero__media img')) img.loading = 'eager';
    if (!on) {
      lastMedia.length = 0;
      media.forEach((m) => {
        m.style.removeProperty('transform');
        m.style.removeProperty('opacity');
        m.style.removeProperty('visibility');
      });
    }
  };
  if (cssMode) setCss(true);

  /*
   * Magnetic scroll. The story has six scenes (SCENE_STOPS in timeline.ts) and the scroll never rests between
   * them: one wheel notch (small or big), one swipe or one key press glides to the next scene, and the camera
   * move in between is what you see. Nothing stops halfway. Scrolling the other way glides back, and past
   * the first and the last scene the page scrolls as normal (the footer is below the last one).
   * The scrollbar, a restored scroll position and the like are caught too: when the scroll comes to rest
   * between two scenes it glides to the scene it was leaving (a push of a few percent goes to the next).
   */
  const STOPS = SCENE_STOPS;
  const LAST = STOPS.length - 1;
  const EPS = 0.4 / TOTAL_VH;
  /** seconds a glide takes, for the move from scene i to i + 1 (the clip moves are the longer ones) */
  /** every move between two scenes takes the same time */
  const GLIDE = [2, 2, 2, 2, 2];
  /** the most time a glide may wait in all for the clip's frames to be decoded (it then goes on with the frame it has) */
  const WAIT_BUDGET = 1;
  /** what each scene makes ready while the page rests on it: the clip frames the move forward and the move back start with */
  const WARM: { key: LayerKey; t: number; dir: number }[][] = [
    [{ key: 'c1', t: 0, dir: 1 }],
    [{ key: 'c1', t: 1, dir: -1 }, { key: 'c2', t: 1, dir: -1 }],
    [{ key: 'c2', t: 0, dir: 1 }],
    [{ key: 'c3', t: 0, dir: 1 }],
    [{ key: 'c3', t: 1, dir: -1 }, { key: 'c4', t: 0, dir: 1 }],
    [{ key: 'c4', t: 1, dir: -1 }],
  ];
  let warmed = -1;
  let warmedAt = -99;
  const scrollForProgress = (p: number) => {
    const r = track.getBoundingClientRect();
    const span = Math.max(1, r.height - stage.clientHeight);
    return scrollY + r.top + span * p;
  };
  /** the pinned part of the hero is on screen (the footer and everything after the hero is not) */
  const inHero = () => {
    const r = track.getBoundingClientRect();
    return r.top <= 1 && r.bottom >= stage.clientHeight - 1;
  };
  const menuOpen = () => !!document.querySelector('.site-header.is-menu-open');
  /** the choice at the start of the page (gate.ts) is open: the story waits */
  const gateOpen = () => document.documentElement.classList.contains('de-gate');
  const nearest = (p: number) => STOPS.reduce((best, s, i) => (Math.abs(s - p) < Math.abs(STOPS[best] - p) ? i : best), 0);
  const clampIdx = (i: number) => Math.max(0, Math.min(LAST, i));

  let cur = nearest(readTarget());
  sound?.scene(cur);
  let nav: { from: number; to: number; t: number; last: number; stall: number; waited: number; dur: number; idx: number; scened: boolean; at: number; frames: number } | null = null;
  let lastY = scrollY;
  let lastScrollAt = 0;
  let checkedY = -1;
  /** ?herodebug only: stops the magnet from pulling the scroll back to a scene, so a position between two scenes can be looked at */
  let holdMagnet = false;

  /**
   * A move between two scenes starts only when everything it shows has arrived (the clip, the pictures): until then the
   * page stays on the scene it is on, with a small signal, instead of showing the plain pictures cross-fading. After
   * MAX_WAIT seconds it goes on anyway.
   */
  const MAX_WAIT = 12;
  let waitFor: { idx: number; since: number } | null = null;
  const pathReady = (from: number, to: number) => {
    if (glState === 'failed') return true; // no 3D here: the plain pictures are all there is
    if (!renderer || glState !== 'ready') return false;
    const a = STOPS[from];
    const b = STOPS[to];
    for (let i = 0; i <= 12; i++) if (!renderer.ready(computeFrame(a + ((b - a) * i) / 12))) return false;
    return true;
  };
  const stopWaiting = () => {
    waitFor = null;
    root.classList.remove('hero--waiting');
  };

  const glideTo = (idx: number, forced = false): boolean => {
    idx = clampIdx(idx);
    const to = scrollForProgress(STOPS[idx]);
    if (Math.abs(to - scrollY) < 2) {
      cur = idx;
      return false;
    }
    if (!forced && idx !== cur && !pathReady(cur, idx)) {
      waitFor = { idx, since: clock };
      root.classList.add('hero--waiting');
      diag('wait-start', { to: idx, gl: glState });
      return true;
    }
    diag('glide', { from: cur, to: idx, forced });
    const hops = Math.abs(idx - cur);
    const dur = hops === 1 ? GLIDE[Math.min(idx, cur)] : hops === 0 ? 0.8 : 0.8 + hops * 0.6;
    nav = { from: scrollY, to, t: 0, last: clock, stall: 0, waited: 0, dur, idx, scened: false, at: clock, frames: 0 };
    sound?.move(cur, idx, dur);
    return true;
  };
  /** at the very top or the very bottom of the story the scroll is the page's own */
  const atEdge = (dir: number) => {
    const p = readTarget();
    return (dir > 0 && cur === LAST && p >= 1 - EPS) || (dir < 0 && cur === 0 && p <= EPS);
  };
  /** move one scene on (dir 1) or back (dir -1); false when the page should scroll as normal instead */
  const step = (dir: number): boolean => {
    if (!inHero() || menuOpen()) return false;
    if (gateOpen()) return true;
    if (nav || waitFor) return true;
    if (atEdge(dir)) return false;
    return glideTo(cur + dir);
  };

  /** seconds the page rests on a scene after its words are all typed, before it goes on to the next one by itself */
  const AUTO_WAIT = 2;
  let autoT = 0;

  let lastWheelAt = 0;
  let streamUsed = false;
  addEventListener(
    'wheel',
    (e) => {
      if (e.ctrlKey || e.deltaY === 0 || Math.abs(e.deltaY) < Math.abs(e.deltaX)) return;
      const now = performance.now();
      const gap = now - lastWheelAt;
      lastWheelAt = now;
      if (!inHero() || menuOpen()) return;
      const dir = e.deltaY > 0 ? 1 : -1;
      // a burst of wheel events (a spin, a trackpad flick and its tail) is one gesture: one scene
      if (gap >= 140) streamUsed = false;
      // (also at the very end of the story: the tail of the spin that brought the page here must not carry it on into the footer)
      if (nav || streamUsed) {
        e.preventDefault();
        return;
      }
      if (step(dir)) {
        streamUsed = true;
        e.preventDefault();
      }
    },
    { passive: false },
  );

  addEventListener('keydown', (e) => {
    if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) return;
    const t = e.target as HTMLElement | null;
    if (t?.closest('input, textarea, select, button, [contenteditable="true"]')) return;
    let dir = 0;
    if (e.key === 'ArrowDown' || e.key === 'PageDown' || (e.key === ' ' && !e.shiftKey)) dir = 1;
    else if (e.key === 'ArrowUp' || e.key === 'PageUp' || (e.key === ' ' && e.shiftKey)) dir = -1;
    else if ((e.key === 'Home' || e.key === 'End') && inHero() && !menuOpen() && !gateOpen()) {
      if (!nav && glideTo(e.key === 'Home' ? 0 : LAST)) e.preventDefault();
      return;
    }
    if (dir && step(dir)) e.preventDefault();
  });

  /* touch: a swipe is one step; the stage does not scroll under the finger (except on the last scene, where the footer is next) */
  let swipe: { x: number; y: number } | null = null;
  addEventListener(
    'touchstart',
    (e) => {
      const t = e.touches[0];
      swipe = e.touches.length === 1 && inHero() && !menuOpen() && !gateOpen() && stage.contains(e.target as Node) ? { x: t.clientX, y: t.clientY } : null;
    },
    { passive: true },
  );
  addEventListener(
    'touchmove',
    (e) => {
      if (swipe && stage.style.touchAction === 'none' && e.cancelable) e.preventDefault();
    },
    { passive: false },
  );
  addEventListener(
    'touchend',
    (e) => {
      const s = swipe;
      swipe = null;
      if (!s || stage.style.touchAction !== 'none' || nav) return;
      const t = e.changedTouches[0];
      const dy = s.y - t.clientY;
      if (Math.abs(dy) < 36 || Math.abs(dy) < Math.abs(s.x - t.clientX)) return;
      step(dy > 0 ? 1 : -1);
    },
    { passive: true },
  );

  const stepNav = () => {
    const y = scrollY;
    if (Math.abs(y - lastY) > 0.5) {
      lastY = y;
      lastScrollAt = clock;
    }
    if (waitFor && !nav) {
      if (pathReady(cur, waitFor.idx) || clock - waitFor.since > MAX_WAIT) {
        const idx = waitFor.idx;
        diag('wait-end', { to: idx, seconds: +(clock - waitFor.since).toFixed(1), ready: pathReady(cur, idx) });
        stopWaiting();
        glideTo(idx, true);
      } else {
        showLoading();
        lastY = scrollY;
        lastScrollAt = clock;
        return;
      }
    }
    if (nav) {
      // the glide waits for the clip's next frame instead of skipping it, so every frame of the move is seen (a
      // frame that never comes does not hold it for more than a moment)
      const dtn = clock - nav.last;
      nav.last = clock;
      nav.frames++;
      const waiting = !!renderer && glState === 'ready' && renderer.stalled() && nav.waited < WAIT_BUDGET;
      nav.stall = waiting ? nav.stall + dtn : 0;
      if (waiting) nav.waited += dtn;
      if (!waiting || nav.stall > 0.45) nav.t += dtn;
      const u = Math.min(1, nav.t / nav.dur);
      // it leaves and arrives softly (no speed and no jump in speed at either end), but the middle is not as fast as a pure smootherstep would make it: the clip has fewer frames to decode per second
      const e = u + (u * u * u * (u * (u * 6 - 15) + 10) - u) * 0.6;
      scrollTo({ top: nav.from + (nav.to - nav.from) * e, behavior: 'instant' as ScrollBehavior });
      lastY = scrollY;
      lastScrollAt = clock;
      // the next scene's sound comes in while the camera is still on its way
      if (!nav.scened && u > 0.45) {
        nav.scened = true;
        sound?.scene(nav.idx);
      }
      if (u >= 1) {
        const wall = Math.max(0.01, clock - nav.at);
        diag('glide-end', { to: nav.idx, seconds: +wall.toFixed(2), frames: nav.frames, fps: Math.round(nav.frames / wall), waitedForFrames: +nav.waited.toFixed(2) });
        cur = nav.idx;
        sound?.arrive(cur);
        nav = null;
      }
    }
    // on the last scene the finger may scroll the page on to the footer
    const ta = !nav && cur === LAST ? 'pan-y' : 'none';
    if (stage.style.touchAction !== ta) stage.style.touchAction = ta;
    if (nav || holdMagnet) return;
    if (renderer && glState === 'ready' && (warmed !== cur || clock - warmedAt > 2)) {
      warmed = cur;
      warmedAt = clock;
      renderer.warmUp(WARM[cur]);
    }
    if (!inHero()) {
      if (track.getBoundingClientRect().bottom < stage.clientHeight - 1) cur = LAST;
      return;
    }
    if (touching || menuOpen() || clock - lastScrollAt < 0.22 || Math.abs(y - checkedY) < 0.5) return;
    checkedY = y;
    const p = readTarget();
    const delta = (p - STOPS[cur]) * TOTAL_VH;
    if (Math.abs(delta) < 0.5) return;
    let idx = cur;
    if (delta >= 6) idx = Math.max(cur + 1, nearest(p));
    else if (delta <= -6) idx = Math.min(cur - 1, nearest(p));
    glideTo(idx);
  };

  /* main loop */
  let time = 0;
  let last = performance.now();
  let firstFrame = false;
  let lastFrame: Frame = computeFrame(progress);
  const reduced = false;

  const tick = (now: number) => {
    requestAnimationFrame(tick);
    const dt = Math.min((now - last) / 1000, 0.1);
    last = now;
    time += dt;
    clock = time;

    stepNav();
    target = readTarget();
    // frame-rate independent damping (~0.08 of the gap per 60fps frame), speed-capped so a flick never skips a scene
    const damp = 1 - Math.exp(-dt * 5);
    let step = (target - progress) * damp;
    const maxStep = 0.34 * dt;
    step = Math.max(-maxStep, Math.min(maxStep, step));
    progress = Math.abs(target - progress) < 1e-5 ? target : progress + step;

    if (!onScreen || document.hidden) return;

    // a slow drift keeps every scene alive even when the pointer is still; the pointer adds to it
    const drift: [number, number] = [Math.sin(time * 0.21) * 0.3 + Math.sin(time * 0.07) * 0.2, Math.sin(time * 0.16 + 1.3) * 0.22];
    const ease = 1 - Math.exp(-dt * 3);
    const idle = touching || fine ? 0.55 : 1;
    const aimX = pointer[0] * (touching || fine ? 1 : 0.85) + drift[0] * idle;
    const aimY = pointer[1] * (touching || fine ? 1 : 0.85) + drift[1] * idle;
    // the pointer itself (for effects that happen under it), and how present it is
    const fast = 1 - Math.exp(-dt * 14);
    ptrS[0] += (pointer[0] - ptrS[0]) * fast;
    ptrS[1] += (pointer[1] - ptrS[1]) * fast;
    const want = touching || (fine && time - lastMove < 2.5) ? 1 : 0;
    ptrOn += (want - ptrOn) * (1 - Math.exp(-dt * (want ? 8 : 1.6)));
    par[0] += (aimX * 0.85 - par[0]) * ease;
    par[1] += (aimY * 0.85 - par[1]) * ease;

    const f = computeFrame(progress);
    lastFrame = f;
    writeOverlay(f);
    // the words of the scene the page rests on are typed (nothing is typed while the camera moves)
    const restAt = nav ? -1 : STOPS.findIndex((stop) => Math.abs(progress - stop) * TOTAL_VH < 1.5);
    // the picture is on screen once the poster has loaded (or the canvas has drawn); a failsafe after 4 s
    const shown = !gateOpen() && (posterReady || root.classList.contains('hero--gl') || root.classList.contains('hero--css') || time > 4);
    typist.update(dt, restAt, f.captions, shown);
    // when all the words of a scene are typed, the story goes on to the next scene by itself after AUTO_WAIT seconds
    if (restAt >= 0 && restAt === cur && !nav && !waitFor && restAt < LAST && typist.settled(restAt) && !gateOpen() && !menuOpen() && inHero() && !document.hidden) {
      autoT += dt;
      if (autoT >= AUTO_WAIT) {
        autoT = 0;
        glideTo(cur + 1);
      }
    } else autoT = 0;
    // once the first scene's words are typed, a small hop says "scroll"; it is over for good after the first scroll
    if (hop && !hopDone) {
      if (restAt > 0 || progress > 0.02) {
        hopDone = true;
        hop.classList.remove('is-on');
      } else if (restAt === 0 && !gateOpen()) {
        const on = typist.settled(0);
        if (on !== hopOn) {
          hopOn = on;
          hop.classList.toggle('is-on', on);
        }
      }
    }
    if (sound) {
      const r = track.getBoundingClientRect();
      sound.setActive(r.bottom > innerHeight * 0.4 && r.top < innerHeight * 0.6);
    }

    // WebGL takes over only when it has everything this scroll position shows; until then the plain pictures stand in
    const glOk = !!renderer && glState === 'ready' && (progress <= 0.06 || renderer.ready(f));
    if (!glOk && !cssMode && progress > 0.06) {
      setCss(true);
      if (firstFrame) {
        firstFrame = false;
        root.classList.remove('hero--gl');
      }
    }
    if (cssMode) writeCss(f);

    if (renderer && glOk) {
      renderer.render(f, time, dt, par, f.focus, true, ptrS, ptrOn);
      if (!firstFrame) {
        firstFrame = true;
        diag('first-3d-frame');
        root.classList.add('hero--gl');
        if (cssMode) setTimeout(() => setCss(false), 600);
      }
    }
  };
  requestAnimationFrame(tick);
  void reduced;

  /* WebGL, loaded once the page is idle so it never competes with the first paint */
  if (glState === 'idle') {
    whenIdle(async () => {
      glState = 'loading';
      try {
        const { createHeroRenderer } = await rendererModule!;
        diag('3d-code-loaded');
        const lite = mode === 'lite';
        renderer = await createHeroRenderer({
          canvas,
          assets: buildAssets(manifest, lite, capWidth, poster && poster.complete && poster.naturalWidth > 0 && poster.currentSrc ? poster.currentSrc : null, clipFor),
          lite,
          dprCap,
          startP: progress,
          onContextLost: () => {
            diag('3d-context-lost');
            glState = 'failed';
            root.classList.remove('hero--gl');
            setCss(true);
          },
        });
        renderer.resize(W, H);
        glState = 'ready';
        diag('3d-ready');
        if (new URLSearchParams(location.search).has('herodebug') || new URLSearchParams(location.search).has('herodiag')) {
          Object.assign(window, {
            __hero: {
              stats: () => ({
                ...renderer!.stats(),
                progress,
                target,
                mode,
              }),
              hide: (...names: string[]) => renderer!.debugHide(names),
              magnet: () => ({ cur, moving: !!nav }),
              sound: () => sound?.debug() ?? null,
              hold: (on: boolean) => {
                holdMagnet = on;
              },
              seek: (p: number) => {
                const r = track.getBoundingClientRect();
                const span = Math.max(1, r.height - stage.clientHeight);
                scrollTo({ top: scrollY + r.top + span * p, behavior: 'instant' as ScrollBehavior });
                target = progress = p;
              },
            },
          });
        }
      } catch (err) {
        console.warn('[hero] WebGL unavailable, using CSS fallback', err);
        diag('3d-failed', String(err));
        glState = 'failed';
        setCss(true);
      }
    });
  }
}

export function initHero() {
  const root = document.querySelector<HTMLElement>('[data-hero]');
  if (!root) return;
  const mode = detectMode();
  root.dataset.mode = mode;
  if (new URLSearchParams(location.search).has('herodiag')) {
    showDiagPanel(() => ({
      mode,
      gl: root.classList.contains('hero--gl') ? 'drawing' : 'not drawing',
      css: root.classList.contains('hero--css'),
      nav: root.classList.contains('hero--waiting') ? 'waiting for the next scene' : 'free',
      stats: () => ((window as unknown as { __hero?: { stats: () => Record<string, unknown> } }).__hero?.stats() ?? null),
    }));
  }
  if (mode === 'static') initStatic(root);
  else initMotion(root, mode);
}
