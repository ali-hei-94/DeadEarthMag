/*
 * The whole hero is one function of scroll progress p (0..1).
 *
 * The camera moves are real footage (four short clips made from the scene pictures) that the scroll
 * plays forward or backward. The sharp pictures take over at the rest points. Nothing snaps and there
 * are no stops in the middle of a move: the first wheel notch already moves the camera, and scrolling up
 * plays the same film in reverse.
 *
 * The story is six rest points joined by five moves, and every move is as long as every other one:
 *
 *   rest 0  scene 1  the dead Earth
 *   move 1  c1       through the smoke, down to the dirty city seen from above
 *   rest 1           the map view of the dirty city
 *   move 2  c2       (played backwards) map view -> down into the city
 *   rest 2  scene 2  the dirty city, wide view
 *   move 3           the same city heals in place, the near streets first
 *   rest 3  scene 3  the green city, wide view
 *   move 4  c3       the camera rises to the map view of the green city
 *   rest 4           the map view of the green city
 *   move 5  c4       map view -> clean clouds -> the healthy Earth
 *   rest 5  scene 4  the healthy Earth
 */

export type LayerKey = 's1' | 'c1' | 'c2' | 'm1' | 's2' | 's3' | 'c3' | 'c4' | 'm2' | 's4';
/** m1 and m2 are the sharp stills of the two map views: they show only while the scene rests (and only when they have loaded) */
export const LAYER_ORDER: LayerKey[] = ['s1', 'c1', 'c2', 'm1', 's2', 's3', 'c3', 'c4', 'm2', 's4'];

export interface LayerState {
  /** ramp-in opacity: layers below stay fully drawn until the one above is opaque */
  o: number;
  /** slow push-in for the still pictures (1 = none) */
  z: number;
  /** clip position 0..1 (clips only; c2 already runs backwards) */
  t: number;
  /** healing front 0..1, or -1 when the layer is not a reveal layer */
  reveal: number;
}

export interface Frame {
  layers: Record<LayerKey, LayerState>;
  /** kept for the vignette only */
  veil: { amount: number; white: number; travel: number };
  /** one per scene, 1 on the scene's stop */
  captions: number[];
  /**
   * moving clouds, each strongest on its own scene (0..1): dark smoke over the dirty city's map view, drifting smog
   * banks in front of the dirty city, the shadows of passing clouds on the green city, fresh white clouds over
   * the green city's map view
   */
  clouds: { smoke: number; smog: number; shade: number; fresh: number };
  hint: number;
  /** satellites and debris visibility */
  orbit: number;
  /** where the camera is aimed across the picture (0..1) in the city scenes: the middle of what that scene is about, so it sits in the middle of a phone's narrow view */
  focus: number;
  /** progress, for debugging */
  p: number;
}

const c01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);
const seg = (p: number, a: number, b: number) => c01((p - a) / (b - a));
const ease = (t: number) => t * t * (3 - 2 * t);

/** Nearly constant speed with a short, gentle start and stop (main.ts already glides the scroll with its own soft start and stop), so a clip never lurches. */
const clipTime = (p: number, a: number, b: number) => {
  const u = seg(p, a, b);
  return u + (ease(u) - u) * 0.2;
};

/*
 * Some of the footage flashes: a burst of white cloud, then the dark planet; a dark mass of smoke, then a bright
 * city. Played at an even speed through a quick glide that is a flash. So the clips do not play at an even speed:
 * where the brightness changes fast the footage plays slower (it takes more of the scroll), and where nothing
 * much changes it plays faster. The total stays the same; the footage itself is not touched. The brightness of
 * every frame comes from the build (scripts/hero-assets.mjs) through the manifest.
 */
const warps: Partial<Record<LayerKey, Float32Array>> = {};
export function setClipBrightness(key: LayerKey, lum: number[]) {
  const n = lum.length;
  if (n < 8) return;
  const change: number[] = [];
  for (let i = 0; i < n - 1; i++) change.push(Math.abs(lum[i + 1] - lum[i]));
  const cum = new Float32Array(n);
  for (let i = 0; i < n - 1; i++) {
    let sum = 0;
    let count = 0;
    for (let j = Math.max(0, i - 5); j <= Math.min(n - 2, i + 5); j++) {
      sum += change[j];
      count++;
    }
    cum[i + 1] = cum[i] + 1 + Math.min(3.5, sum / count / 0.003);
  }
  for (let i = 1; i < n; i++) cum[i] /= cum[n - 1];
  warps[key] = cum;
}
/** the frame (0..1 along the clip) to show when the move is x (0..1) of the way through */
const warp = (key: LayerKey, x: number) => {
  const cum = warps[key];
  if (!cum || x <= 0 || x >= 1) return x;
  let lo = 0;
  let hi = cum.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (cum[mid] < x) lo = mid;
    else hi = mid;
  }
  const span = cum[hi] - cum[lo];
  return (lo + (span > 0 ? (x - cum[lo]) / span : 0)) / (cum.length - 1);
};

/** Scroll distance (in vh) of every move between two rest points, and of every rest. */
const MOVE = 85;
const REST = 20;

// positions in vh from the top of the hero
const T1 = MOVE; // c1 ends: map view of the dirty city
const T1b = T1 + REST; // c2 (backwards) begins
const T2 = T1b + MOVE; // wide view of the dirty city reached
const T3 = T2 + REST; // healing starts
const T4 = T3 + MOVE; // green city reached
const T5 = T4 + REST; // c3 starts
const T6 = T5 + MOVE; // c3 ends: map view of the green city
const T6b = T6 + REST; // c4 begins
const T7 = T6b + MOVE; // healthy Earth reached
/**
 * Total scroll height of the hero track. The track in hero.css is this plus one screen (the sticky stage), so
 * its height there is 100 more than this number, in vh.
 */
export const TOTAL_VH = T7 + REST;

const P = (vh: number) => vh / TOTAL_VH;

/**
 * The six scenes as scroll progress: the middle of each rest (the last one is the end of the hero). The
 * scroll is magnetic (main.ts): one wheel notch, swipe or key press glides from one of these to the next.
 */
export const SCENE_STOPS = [0, P(T1 + REST / 2), P(T2 + REST / 2), P(T4 + REST / 2), P(T6 + REST / 2), 1];

/** the slow push-in over the still city pictures: grows while healing, settles during the rest */
const cityZoom = (p: number) =>
  p < P(T4) ? 1 + 0.05 * ease(seg(p, P(T2), P(T4))) : 1 + 0.05 * (1 - ease(seg(p, P(T4), P(T5))));

/** 1 on a scene's stop, fading out over the next 22 vh of scroll on either side */
const near = (p: number, stop: number) => 1 - seg(Math.abs(p - stop), P(3), P(22));

/** the clouds of a map scene come in over the last 28 vh of the way to it and leave over the first 28 vh after it */
const cloudsAt = (p: number, stop: number) => ease(1 - seg(Math.abs(p - stop), P(2), P(28)));

/** the middle of every scene's subject across the picture (the map of the green city has its river and streets a little left of the middle) */
const FOCUS = [0.5, 0.5, 0.5, 0.48, 0.42, 0.5];
const focusAt = (p: number) => {
  for (let i = 0; i < SCENE_STOPS.length - 1; i++) {
    if (p <= SCENE_STOPS[i + 1]) return FOCUS[i] + (FOCUS[i + 1] - FOCUS[i]) * ease(seg(p, SCENE_STOPS[i], SCENE_STOPS[i + 1]));
  }
  return FOCUS[FOCUS.length - 1];
};

/** a map still: fully shown while the scene rests (10 vh either side of its stop), gone 10 vh further out */
const mapStill = (p: number, stop: number) => ease(1 - seg(Math.abs(p - stop), P(9), P(19)));

export function computeFrame(p: number): Frame {
  // the glide in main.ts already starts and stops softly, so the front itself moves at an even pace (easing it twice made the middle of the healing race)
  const heal = seg(p, P(T3), P(T4));
  const zc = cityZoom(p);
  const layers: Record<LayerKey, LayerState> = {
    s1: { o: 1, z: 1, t: 0, reveal: -1 },
    c1: { o: ease(seg(p, 0, P(13))), z: 1, t: warp('c1', clipTime(p, 0, P(T1))), reveal: -1 },
    c2: { o: ease(seg(p, P(T1b), P(T1b + 10))), z: 1, t: warp('c2', 1 - clipTime(p, P(T1b), P(T2))), reveal: -1 },
    m1: { o: mapStill(p, SCENE_STOPS[1]), z: 1, t: 0, reveal: -1 },
    s2: { o: ease(seg(p, P(T2 - 26), P(T2))), z: zc, t: 0, reveal: -1 },
    s3: { o: heal > 0.001 ? 1 : 0, z: zc, t: 0, reveal: heal },
    c3: { o: ease(seg(p, P(T5), P(T5 + 10))), z: 1, t: warp('c3', clipTime(p, P(T5), P(T6))), reveal: -1 },
    c4: { o: ease(seg(p, P(T6b), P(T6b + 10))), z: 1, t: warp('c4', clipTime(p, P(T6b), P(T7))), reveal: -1 },
    m2: { o: mapStill(p, SCENE_STOPS[4]), z: 1, t: 0, reveal: -1 },
    s4: { o: ease(seg(p, P(T7 - 26), P(T7))), z: 1, t: 0, reveal: -1 },
  };

  return {
    layers,
    veil: { amount: 0, white: 0, travel: p },
    captions: SCENE_STOPS.map((stop) => near(p, stop)),
    clouds: { smoke: cloudsAt(p, SCENE_STOPS[1]), smog: cloudsAt(p, SCENE_STOPS[2]), shade: cloudsAt(p, SCENE_STOPS[3]), fresh: cloudsAt(p, SCENE_STOPS[4]) },
    hint: 0,
    orbit: 1 - seg(p, 0, P(22)),
    focus: focusAt(p),
    p,
  };
}
