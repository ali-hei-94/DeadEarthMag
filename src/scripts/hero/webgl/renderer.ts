import * as THREE from 'three';
import { vertex, layerFragment, veilFragment } from './shaders';
import { Comets, DriftStars, Fliers, OrbitLayer, SpaceColor, StarField, type PlanetGeo } from './orbit';
import { LAYER_ORDER, computeFrame, type Frame, type LayerKey, type LayerState } from '../timeline';
import { decodeClipText, openClip, unwrapClip } from './clip';
import { clipTextFor, forgetClipText } from '../clipfetch';
import { diag } from '../diag';

/** A sharp picture (rest points). */
export interface StillAsset {
  kind: 'still';
  key: LayerKey;
  color: string;
  /** the same picture in another file, used when `color` cannot be decoded */
  colorAlt?: string;
  /** the depth map (the stills that are only a flat picture have none) */
  depth: string | null;
  aux: string | null;
  aspect: number;
  /** which photographic motion set the shader applies: 1..4 */
  which: number;
  planet?: PlanetGeo;
}

/** A camera-move clip that the scroll plays forward or backward. */
export interface ClipAsset {
  kind: 'clip';
  key: LayerKey;
  url: string;
  /** the same clip in VP9, for browsers that cannot decode H.264 themselves */
  altUrl?: string;
  duration: number;
  fps: number;
  /** the mean brightness of every frame (0..1): a jump between two shown frames is dissolved instead of cut */
  lum?: number[];
}

export type HeroAsset = StillAsset | ClipAsset;

export interface HeroRenderer {
  /** the clips the next moves (forward and back from the scene the page rests on) start with are made ready; the others let go of their frames */
  warmUp(list: { key: LayerKey; t: number; dir: number }[]): void;
  /** a clip on screen is still waiting for the frame the scroll asks for */
  stalled(): boolean;
  /** whether everything this frame shows has been downloaded (the pictures under a fully opaque layer are not needed) */
  ready(frame: Frame): boolean;
  resize(width: number, height: number): void;
  render(frame: Frame, time: number, dt: number, par: [number, number], pan: number, active: boolean, ptr: [number, number], ptrOn: number): void;
  stats(): Record<string, unknown>;
  debugHide(names: string[]): void;
  dispose(): void;
}

interface Options {
  canvas: HTMLCanvasElement;
  assets: HeroAsset[];
  lite: boolean;
  /** the most device pixels per css pixel the canvas is drawn with (it is lowered by itself when the device cannot keep up) */
  dprCap?: number;
  /** scroll progress at the start: the layers that picture needs are loaded first */
  startP?: number;
  onContextLost: () => void;
}

interface ClipState {
  tex: THREE.Texture;
  duration: number;
  fps: number;
  /** show the frame at 0..1 */
  seek(t01: number): void;
  /** get the frames around t01 ready for a move in that direction (+1 / -1), without showing them */
  warm(t01: number, travel: number): void;
  release(): void;
  state(): { t: number; busy: boolean };
  /** a clip's frame from before the last cut, and how much of it still shows (clips decoded by clip.ts only) */
  texPrev?: THREE.Texture;
  dissolve?: () => number;
}

interface Layer {
  asset: HeroAsset;
  aspect: number;
  mesh: THREE.Mesh;
  mat: THREE.ShaderMaterial;
  ready: boolean;
  clip: ClipState | null;
  hidden: boolean;
  cam: { cx: number; cy: number; scale: number };
  drawn: boolean;
}

const FOV = 4;
const A_PLANET_R = 0.255;
const smooth = THREE.MathUtils.smoothstep;
const lerp = THREE.MathUtils.lerp;

async function bitmap(url: string): Promise<ImageBitmap> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url}: ${res.status}`);
  return createImageBitmap(await res.blob(), { imageOrientation: 'none', premultiplyAlpha: 'none' });
}

function texture(bmp: ImageBitmap, mip: boolean, maxAniso: number) {
  const t = new THREE.Texture(bmp as unknown as HTMLImageElement);
  t.flipY = false;
  t.generateMipmaps = mip;
  t.minFilter = mip ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.colorSpace = THREE.NoColorSpace;
  t.anisotropy = mip ? Math.min(4, maxAniso) : 1;
  t.needsUpdate = true;
  return t;
}

/** Average colour of the top / bottom rows (used to extend a picture beyond its edge on phones). */
function edgeColors(bmp: ImageBitmap): { top: THREE.Vector3; bottom: THREE.Vector3 } {
  const c = document.createElement('canvas');
  c.width = 32;
  c.height = 18;
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(bmp, 0, 0, 32, 18);
  const d = ctx.getImageData(0, 0, 32, 18).data;
  const avg = (row: number) => {
    let r = 0,
      g = 0,
      b = 0;
    for (let x = 0; x < 32; x++) {
      const i = (row * 32 + x) * 4;
      r += d[i];
      g += d[i + 1];
      b += d[i + 2];
    }
    return new THREE.Vector3(r / 32 / 255, g / 32 / 255, b / 32 / 255);
  };
  const top = avg(0).add(avg(1)).multiplyScalar(0.5);
  const bottom = avg(16).add(avg(17)).multiplyScalar(0.5);
  return { top, bottom };
}

export async function createHeroRenderer(opts: Options): Promise<HeroRenderer> {
  const { canvas, lite } = opts;
  const gl = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, powerPreference: 'high-performance', premultipliedAlpha: false });
  gl.autoClear = false;
  gl.setClearColor(0x000000, 1);
  const maxAniso = gl.capabilities.getMaxAnisotropy();
  let dprCap = opts.dprCap ?? (lite ? 1 : 1.5);
  let dpr = Math.min(devicePixelRatio || 1, dprCap);
  gl.setPixelRatio(dpr);

  canvas.addEventListener('webglcontextlost', (e) => {
    e.preventDefault();
    opts.onContextLost();
  });

  const quad = new THREE.PlaneGeometry(2, 2);
  const cam2d = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const layerScene = new THREE.Scene();
  const veilScene = new THREE.Scene();

  const nullTex = new THREE.DataTexture(new Uint8Array([128, 128, 128, 255]), 1, 1);
  nullTex.needsUpdate = true;
  const blackTex = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1);
  blackTex.needsUpdate = true;

  const layers = new Map<LayerKey, Layer>();

  function makeLayer(asset: HeroAsset, order: number): Layer {
    const still = asset.kind === 'still';
    const aspect = still ? asset.aspect : 16 / 9;
    const mat = new THREE.ShaderMaterial({
      vertexShader: vertex,
      fragmentShader: layerFragment,
      transparent: true,
      premultipliedAlpha: true,
      depthTest: false,
      depthWrite: false,
      uniforms: {
        uTex: { value: nullTex },
        uStillTex: { value: nullTex },
        uHybrid: { value: 0 },
        uLodShift: { value: 0 },
        uDepth: { value: nullTex },
        uAux: { value: blackTex },
        uRes: { value: new THREE.Vector2(1, 1) },
        uTexel: { value: new THREE.Vector2(1 / 2000, 1 / 1121) },
        uCam: { value: new THREE.Vector3(0.5, 0.5, 1000) },
        uAspect: { value: aspect },
        uOpacity: { value: 0 },
        uBlur: { value: 0 },
        uRadial: { value: 0 },
        uFocus: { value: new THREE.Vector2(0.5, 0.5) },
        uPar: { value: new THREE.Vector2() },
        uParStr: { value: 0.012 },
        uTime: { value: 0 },
        uReveal: { value: -1 },
        uSharp: { value: 0 },
        // 1..4 = still scenes with their own motion; 7 = a clip (no extra motion)
        uWhich: { value: still ? asset.which : 7 },
        uPlanet: { value: new THREE.Vector3(0, 0, 0) },
        uRot: { value: new THREE.Vector2() },
        uQuality: { value: lite ? 0 : 1 },
        uTopEdge: { value: new THREE.Vector3(0.01, 0.012, 0.012) },
        uBotEdge: { value: new THREE.Vector3(0.01, 0.012, 0.012) },
        uExt: { value: 1 },
        uProc: { value: 1 },
        uPtr: { value: new THREE.Vector2(0, 0) },
        uPtrOn: { value: 0 },
        uDepthMode: { value: 1 },
        uDepthAmt: { value: 0 },
        uBgScale: { value: 1000 },
        uBgMix: { value: 0 },
        uExtFade: { value: !still ? 0.3 : asset.which === 1 || asset.which === 4 ? 0.06 : 0.55 },
        uEdgeVig: { value: 0 },
        uHiComp: { value: 0 },
        uStarCut: { value: 0 },
        uCut: { value: new THREE.Vector3(0, 0, 0) },
        uTexPrev: { value: nullTex },
        uMixPrev: { value: 0 },
      },
    });
    const mesh = new THREE.Mesh(quad, mat);
    mesh.frustumCulled = false;
    mesh.renderOrder = order;
    mesh.visible = false;
    layerScene.add(mesh);
    return { asset, aspect, mesh, mat, ready: false, clip: null, hidden: false, cam: { cx: 0.5, cy: 0.5, scale: 1000 }, drawn: false };
  }

  async function loadStill(l: Layer, a: StillAsset) {
    const [color, depth, aux] = await Promise.all([bitmap(a.color).catch((err) => (a.colorAlt ? bitmap(a.colorAlt) : Promise.reject(err))), a.depth ? bitmap(a.depth) : Promise.resolve(null), a.aux ? bitmap(a.aux) : Promise.resolve(null)]);
    const tex = texture(color, true, maxAniso);
    const u = l.mat.uniforms;
    u.uTex.value = tex;
    u.uTexel.value.set(1 / color.width, 1 / color.height);
    if (depth) u.uDepth.value = texture(depth, false, 1);
    if (aux) u.uAux.value = texture(aux, false, 1);
    if (a.planet) u.uPlanet.value.set(a.planet.x, a.planet.y, a.planet.r);
    // phones extend city pictures with their own sky / ground; planets with black
    const e = edgeColors(color);
    const city = a.which === 2 || a.which === 3;
    u.uTopEdge.value.copy(city ? e.top : new THREE.Vector3(0.004, 0.004, 0.006));
    u.uBotEdge.value.copy(city ? e.bottom.clone().multiplyScalar(0.42) : new THREE.Vector3(0.004, 0.004, 0.006));
    gl.initTexture(tex);
    l.ready = true;
  }

  /**
   * The whole clip is downloaded first, so scrubbing never waits for the network. The files are mp4 saved
   * as base64 text (to a download manager, a page of text), and they never become a <video> element: download-manager extensions put a
   * "download this video" bar on every one of those. The frames are decoded in clip.ts instead and used as
   * pictures. Only a browser without WebCodecs falls back to a <video> that lives in memory.
   */
  async function loadClip(l: Layer, a: ClipAsset) {
    const buf = unwrapClip(decodeClipText(await clipTextFor(a, true)));
    forgetClipText(a);
    let clip: ClipState;
    let w: number;
    let h: number;
    try {
      const player = await openClip(buf, a.lum);
      w = player.width;
      h = player.height;
      clip = {
        tex: player.tex,
        duration: a.duration,
        fps: a.fps,
        seek: (t01) => player.seek(t01),
        warm: (t01, travel) => player.warm(t01, travel),
        release: () => player.release(),
        texPrev: player.texPrev,
        dissolve: () => player.dissolve(),
        state: () => ({ t: player.state().frame / a.fps, busy: player.state().busy }),
      };
    } catch (err) {
      console.info('[hero] no WebCodecs for', a.key, '- using a video element', err);
      const v = await videoFallback(buf, a);
      w = v.w;
      h = v.h;
      clip = v.clip;
    }
    l.clip = clip;
    l.aspect = w / h;
    const u = l.mat.uniforms;
    u.uTex.value = clip.tex;
    u.uTexel.value.set(1 / w, 1 / h);
    u.uAspect.value = l.aspect;
    l.ready = true;
  }

  async function videoFallback(buf: ArrayBuffer, a: ClipAsset) {
    const url = URL.createObjectURL(new Blob([buf], { type: 'video/mp4' }));
    const v = document.createElement('video');
    v.muted = true;
    v.playsInline = true;
    v.preload = 'auto';
    v.setAttribute('playsinline', '');
    v.setAttribute('muted', '');
    v.src = url;
    await new Promise<void>((resolve, reject) => {
      v.addEventListener('loadeddata', () => resolve(), { once: true });
      v.addEventListener('error', () => reject(new Error('video error ' + a.url)), { once: true });
      v.load();
    });
    v.pause();
    // A plain texture that we upload ourselves, and only when the video really holds a finished frame.
    // (VideoTexture also uploads in the middle of a seek, and that shows up as a black flash.)
    const tex = new THREE.Texture(v as unknown as HTMLImageElement);
    // behave like a video texture for the renderer (no fixed-size storage), but never update by itself
    Object.assign(tex, { isVideoTexture: true, update: () => undefined });
    tex.flipY = false;
    tex.generateMipmaps = false;
    tex.minFilter = THREE.LinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.colorSpace = THREE.NoColorSpace;
    let want = 0;
    const upload = () => {
      if (!v.seeking && v.readyState >= 2) tex.needsUpdate = true;
    };
    upload();
    v.addEventListener('seeked', () => {
      // wait until the new frame has really been shown, then copy it to the GPU
      if ('requestVideoFrameCallback' in v) v.requestVideoFrameCallback(upload);
      else upload();
      if (Math.abs(want - v.currentTime) > 0.4 / a.fps) v.currentTime = want;
    });
    const clip: ClipState = {
      tex,
      duration: v.duration || a.duration,
      fps: a.fps,
      warm: () => undefined,
      release: () => undefined,
      seek: (t01) => {
        // snap to a whole frame, and never ask for the very last instant (some browsers show black there)
        const frames = Math.max(1, Math.round(clip.duration * a.fps));
        const f = Math.min(frames - 1, Math.max(0, Math.round(t01 * (frames - 1))));
        want = f / a.fps;
        if (!v.seeking && Math.abs(v.currentTime - want) > 0.4 / a.fps) v.currentTime = want;
      },
      state: () => ({ t: v.currentTime, busy: v.seeking }),
    };
    return { clip, w: v.videoWidth, h: v.videoHeight };
  }

  async function loadLayer(l: Layer) {
    const t0 = performance.now();
    if (l.asset.kind === 'still') await loadStill(l, l.asset);
    else await loadClip(l, l.asset);
    diag('layer-ready', { key: l.asset.key, ms: Math.round(performance.now() - t0) });
  }

  const veilMat = new THREE.ShaderMaterial({
    vertexShader: vertex,
    fragmentShader: veilFragment,
    transparent: true,
    premultipliedAlpha: true,
    depthTest: false,
    depthWrite: false,
    uniforms: {
      uRes: { value: new THREE.Vector2(1, 1) },
      uAmount: { value: 0 },
      uTime: { value: 0 },
      uTravel: { value: 0 },
      uColorLit: { value: new THREE.Color(0.74, 0.66, 0.57) },
      uColorShade: { value: new THREE.Color(0.44, 0.37, 0.31) },
      uVignette: { value: 0.3 },
      uOpacity: { value: 0 },
      uSpeed: { value: 0.018 },
      uSwirl: { value: 0 },
      uLayers: { value: new THREE.Vector3(0.8, 0.6, 0.4) },
      uShadow: { value: 0.3 },
      uStretch: { value: 0.62 },
      uCloudVis: { value: 1 },
      uSoft: { value: 1 },
      uQuality: { value: lite ? 0 : 1 },
    },
  });
  const veilMesh = new THREE.Mesh(quad, veilMat);
  veilMesh.frustumCulled = false;
  veilScene.add(veilMesh);

  LAYER_ORDER.forEach((key, i) => {
    const asset = opts.assets.find((a) => a.key === key);
    if (asset) layers.set(key, makeLayer(asset, i));
  });
  /** the layers a frame really draws: the topmost fully opaque one and everything above it */
  /** the sharp stills of the map views are a bonus: the page never waits for them, and works without them */
  const OPTIONAL = new Set<LayerKey>(['m1', 'm2']);
  const needed = (frame: Frame): LayerKey[] => {
    let cover = 0;
    for (let i = LAYER_ORDER.length - 1; i >= 0; i--) {
      const key = LAYER_ORDER[i];
      const st = frame.layers[key];
      if (layers.has(key) && !OPTIONAL.has(key) && st.o >= 0.999 && (st.reveal < 0 || st.reveal >= 0.999)) {
        cover = i;
        break;
      }
    }
    return LAYER_ORDER.filter((key, i) => i >= cover && layers.has(key) && !OPTIONAL.has(key) && frame.layers[key].o > 0.003);
  };
  const first = layers.get('s1')!;
  await loadLayer(first);
  // the layers the opening picture needs come first (the page may open halfway down); then the rest, in the order the story needs them
  const startNeeds = opts.startP && opts.startP > 0.06 ? needed(computeFrame(opts.startP)) : [];
  void (async () => {
    const order = [...startNeeds, 'c1', 'c2', 'm1', 's2', 's3', 'c3', 'c4', 'm2', 's4'] as LayerKey[];
    for (const key of order.filter((k, i) => k !== 's1' && order.indexOf(k) === i)) {
      const l = layers.get(key);
      if (!l) continue;
      try {
        await loadLayer(l);
      } catch (err) {
        console.warn('[hero] could not load', key, err);
        if (OPTIONAL.has(key)) layers.delete(key); // the page works without it
      }
    }
  })();

  /* ------------------------------------------------ 3D objects over the planets */
  const camera3d = new THREE.PerspectiveCamera(FOV, 1, 0.1, 100);
  const s1Asset = layers.get('s1')!.asset as StillAsset;
  const s4Asset = layers.get('s4')?.asset as StillAsset | undefined;
  const scene1 = new THREE.Scene();
  const orbit = new OrbitLayer(s1Asset.planet!, s1Asset.aspect, lite, true);
  scene1.add(orbit.root);
  const stars1 = new StarField(lite ? 40 : 70, s1Asset.aspect, 5, 0.45);
  scene1.add(stars1.points);

  const scene4 = new THREE.Scene();
  let stars4: DriftStars | null = null;
  let comets4: Comets | null = null;
  let color4: SpaceColor | null = null;
  let lastEnd = -1;
  if (s4Asset?.planet) {
    const occ = new THREE.Mesh(new THREE.SphereGeometry(s4Asset.planet.r * 0.985, 32, 22), new THREE.MeshBasicMaterial({ colorWrite: false }));
    occ.position.set(s4Asset.planet.x, (1 - s4Asset.planet.y) / s4Asset.aspect, 0);
    occ.renderOrder = -1;
    scene4.add(occ);
    color4 = new SpaceColor(s4Asset.planet, s4Asset.aspect);
    scene4.add(color4.mesh);
    stars4 = // few, small and plain: no star here shines or throws rays
    stars4 = new DriftStars(lite ? 28 : 60, s4Asset.planet, s4Asset.aspect, 9, 0.95, 0);
    scene4.add(stars4.points);
    // the planet of the last clip, so its frames lose their stars too once the camera has pulled back
    layers.get('c4')?.mat.uniforms.uCut.value.set(s4Asset.planet.x, s4Asset.planet.y, s4Asset.planet.r);
    comets4 = new Comets(s4Asset.planet, s4Asset.aspect);
    scene4.add(comets4.root);
  }

  const sceneFly = new THREE.Scene();
  const fliers = new Fliers(layers.get('s2')?.aspect ?? 1.784, lite);
  sceneFly.add(fliers.root);

  /** a screen point (-1..1, y down) in image-width world units for a layer camera */
  function worldPointer(c: Layer['cam'], aspect: number, ptr: [number, number], on: number) {
    const sx = (ptr[0] * 0.5 * W) / c.scale;
    const sy = (-ptr[1] * 0.5 * H) / c.scale;
    return { x: c.cx + sx, y: (1 - c.cy) / aspect + sy, on };
  }

  function placeCamera(c: Layer['cam'], aspect: number, W: number, H: number) {
    const d = H / c.scale / (2 * Math.tan(THREE.MathUtils.degToRad(FOV / 2)));
    camera3d.aspect = W / H;
    camera3d.near = d * 0.1;
    camera3d.far = d * 4;
    camera3d.position.set(c.cx, (1 - c.cy) / aspect, d);
    camera3d.lookAt(c.cx, (1 - c.cy) / aspect, 0);
    camera3d.updateProjectionMatrix();
    camera3d.updateMatrixWorld();
  }

  /* ------------------------------------------------ layout */
  let W = 1;
  let H = 1;

  /** pixels per picture width for a whole planet (fits the screen), for a given picture aspect */
  const planetScale = (A: number) => Math.min(Math.max(W, H * A), (0.9 * W) / (2 * A_PLANET_R), (0.82 * H) / (2 * A_PLANET_R));
  /** pixels per picture width for the city views: the picture covers the whole screen on every screen (on a phone that is the middle of it, aimed by the scene's focus), so nothing has to be added above or below it */
  const cityScale = (A: number) => Math.max(W, H * A) * 1.06;

  function baseScale(l: Layer, st: LayerState): number {
    const A = l.aspect;
    const key = l.asset.key;
    if (key === 's1' || key === 's4') return planetScale(A);
    if (key === 'c1') return lerp(planetScale(A), cityScale(A), smooth(st.t, 0.1, 0.5));
    if (key === 'c4') return lerp(cityScale(A), planetScale(A), smooth(st.t, 0.5, 0.9));
    return cityScale(A);
  }

  let cssW = 1;
  let cssH = 1;
  function resize(width: number, height: number) {
    cssW = width;
    cssH = height;
    dpr = Math.min(devicePixelRatio || 1, dprCap);
    gl.setPixelRatio(dpr);
    gl.setSize(width, height, false);
    W = Math.round(width * dpr);
    H = Math.round(height * dpr);
    for (const l of layers.values()) l.mat.uniforms.uRes.value.set(W, H);
    veilMat.uniforms.uRes.value.set(W, H);
  }

  function solveCam(l: Layer, st: LayerState, pan: number, par: [number, number]) {
    const S = baseScale(l, st);
    const planet = l.asset.kind === 'still' ? l.asset.planet : undefined;
    const key = l.asset.key;
    let c0x = 0.5;
    const c0y = 0.5;
    if (planet) {
      c0x = planet.x;
    } else {
      const cityness = key === 'c1' ? smooth(st.t, 0.1, 0.5) : key === 'c4' ? 1 - smooth(st.t, 0.5, 0.9) : 1;
      const half = W / (2 * S);
      // aimed at the middle of what this scene is about (on a wide screen that is the middle of the picture anyway)
      c0x = lerp(0.5, half >= 0.5 ? 0.5 : Math.min(1 - half, Math.max(half, pan)), cityness);
    }
    // the whole picture moves as one (no part of it moves against another); a clip and a still of the city share the same shift
    // the city scenes are never quite still: the camera breathes and drifts a little, as one rigid picture (nothing in it is bent)
    const live = planet ? 0 : key === 'c1' ? smooth(st.t, 0.1, 0.5) : key === 'c4' ? 1 - smooth(st.t, 0.5, 0.9) : 1;
    const cx = c0x + par[0] * 0.006 + live * 0.0055 * Math.sin(sceneClock * 0.09);
    const cy = c0y + par[1] * 0.004 + live * 0.0038 * Math.sin(sceneClock * 0.07 + 1.3);
    l.cam.cx = cx;
    l.cam.cy = cy;
    const scale = S * st.z * (key === 's1' || key === 'c1' ? pushIn : 1) * (1 + live * 0.016 * Math.sin(sceneClock * 0.13));
    l.cam.scale = scale;
    return { cx, cy, scale };
  }

  const debug = { drawn: [] as string[] };
  let lastDt = 0.016;
  // the opening shot: the camera drifts slowly toward the dead Earth and the planet turns a little.
  // It eases to a stop on its own and is handed back to the scroll during the first moments of the dive.
  let sceneClock = 0;
  let pushIn = 1;
  let turnIn = 0;
  let bornAt = -1;

  /**
   * A device that cannot keep up draws fewer pixels: when the frames stay slower than ~28 per second for a while (and the
   * page is not just starting), the canvas is drawn with a quarter-step fewer pixels per css pixel, down to 1. It never goes back up.
   */
  let avgDt = 1 / 60;
  let slowFor = 0;
  function adaptPixels(dt: number, t: number) {
    if (t < 4 || dt <= 0 || dt >= 0.1) return; // the start (shaders, textures) and hitches do not count
    avgDt += (dt - avgDt) * 0.06;
    slowFor = avgDt > 0.036 ? slowFor + 1 : 0;
    if (slowFor > 100 && dpr > 1.01) {
      slowFor = 0;
      dprCap = Math.max(1, Math.min(dpr, dprCap) - 0.25);
      resize(cssW, cssH);
    }
  }

  /** frames that took the browser a long time to submit (a shader or a texture arriving), for ?herodebug */
  const slow: { at: number; ms: number; drawn: string }[] = [];
  function render(frame: Frame, t: number, dt: number, par: [number, number], pan: number, active: boolean, ptr: [number, number], ptrOn: number) {
    sceneClock = t;
    const t0 = performance.now();
    renderFrame(frame, t, dt, par, pan, active, ptr, ptrOn);
    const ms = performance.now() - t0;
    adaptPixels(dt, t);
    if (ms > 90 && slow.length < 60) slow.push({ at: Math.round(t0), ms: Math.round(ms), drawn: debug.drawn.join('+') });
  }

  function renderFrame(frame: Frame, t: number, dt: number, par: [number, number], pan: number, active: boolean, ptr: [number, number], ptrOn: number) {
    lastDt = dt;
    if (!active) return;

    if (bornAt < 0) bornAt = t;
    const age = t - bornAt;
    const handBack = 1 - smooth(frame.p, 0, 0.03);
    pushIn = 1 + 0.07 * (1 - Math.exp(-age / 7)) * handBack;
    turnIn = 0.09 * (1 - Math.exp(-age / 9)) * handBack;

    // which layer fully covers the screen: everything under it is skipped
    let coverIdx = 0;
    for (let i = LAYER_ORDER.length - 1; i >= 0; i--) {
      const l = layers.get(LAYER_ORDER[i]);
      const st = frame.layers[LAYER_ORDER[i]];
      if (l && l.ready && !l.hidden && st.o >= 0.999 && (st.reveal < 0 || st.reveal >= 0.999)) {
        coverIdx = i;
        break;
      }
    }

    gl.clear(true, true, true);
    debug.drawn.length = 0;
    for (let i = 0; i < LAYER_ORDER.length; i++) {
      const key = LAYER_ORDER[i];
      const l = layers.get(key);
      if (!l) continue;
      const st = frame.layers[key];
      const wanted = i >= coverIdx && l.ready && !l.hidden && st.o > 0.003;
      l.mesh.visible = wanted;
      l.drawn = wanted;
      // the 3D planets need their camera even while a clip covers them
      if (l.ready && (key === 's1' || key === 's2' || key === 's4')) solveCam(l, st, pan, par);
      if (!wanted) continue;
      debug.drawn.push(key);

      const cam = solveCam(l, st, pan, par);
      const u = l.mat.uniforms;
      u.uCam.value.set(cam.cx, cam.cy, cam.scale);
      u.uOpacity.value = st.o;
      u.uReveal.value = st.reveal;
      u.uTime.value = t;
      u.uPar.value.set(par[0], par[1]);
      u.uPtr.value.set(ptr[0], ptr[1]);
      u.uPtrOn.value = ptrOn;
      if (l.clip) {
        // fake depth so the view leans with the pointer: oblique views lean by height, planets by distance from the centre
        const k = key;
        // only the planet leans with the pointer; the city (c2, c3 and the city part of c1 and c4) stays rigid, so it never bends
        const amt = k === 'c1' ? 1 - smooth(st.t, 0, 0.45) : k === 'c4' ? smooth(st.t, 0.65, 1) : 0;
        u.uDepthMode.value = k === 'c1' || k === 'c4' ? 2 : 1;
        u.uDepthAmt.value = amt;
        l.clip.seek(st.t);
        if (l.clip.texPrev && l.clip.dissolve) {
          u.uTexPrev.value = l.clip.texPrev;
          u.uMixPrev.value = l.clip.dissolve();
        }
        // on tall screens a blurred copy of the clip fills above and below it (not while it is still the planet)
        const cityness = key === 'c1' ? smooth(st.t, 0.1, 0.5) : key === 'c4' ? 1 - smooth(st.t, 0.5, 0.9) : 1;
        u.uBgScale.value = Math.max(W, H * l.aspect);
        u.uBgMix.value = 0;
        // while the camera pulls back from the city to the planet the picture is smaller than the screen: what lies beyond its
        // edge goes to black within a few percent of its width, instead of the edge pixels being smeared out (stretched) over a third of it
        u.uExtFade.value = lerp(0.035, 0.3, cityness);
        u.uEdgeVig.value = 1 - cityness;
        // the burst of white cloud in the middle of the last clip (and the one flash frame in the first) is pulled down; the start and the end of every clip are left as they are
        u.uStarCut.value = k === 'c4' ? smooth(st.t, 0.55, 0.8) : 0;
        u.uHiComp.value = k === 'c4' ? smooth(st.t, 0.1, 0.24) * (1 - smooth(st.t, 0.7, 0.88)) : k === 'c1' ? 0.8 * smooth(st.t, 0.38, 0.46) * (1 - smooth(st.t, 0.58, 0.66)) : 0;
      } else if (l.asset.kind === 'still') {
        const planet = l.asset.planet;
        u.uParStr.value = planet ? 0.01 : 0; // the city pictures are not bent by their depth map
        if (planet) {
          u.uRot.value.set(par[0] * 0.075 + turnIn + Math.sin(t * 0.16) * 0.02, par[1] * 0.045 + Math.sin(t * 0.11 + 1.0) * 0.012);
        }
      }
    }
    gl.render(layerScene, cam2d);

    // satellites, debris, embers: only over the dead Earth, fading out as the dive starts
    const s1 = layers.get('s1')!;
    const orbitFade = frame.orbit;
    const wp1 = worldPointer(s1.cam, s1Asset.aspect, ptr, ptrOn);
    orbit.update(t, dt, orbitFade, wp1);
    stars1.update(t, dpr, 0.7 * orbitFade, wp1);
    if (orbitFade > 0.01) {
      placeCamera(s1.cam, s1Asset.aspect, W, H);
      orbit.setCameraScale(1, dpr);
      gl.clearDepth();
      gl.render(scene1, camera3d);
    }
    const l4 = layers.get('s4');
    if (l4 && stars4 && l4.drawn) {
      stars4.setReach(Math.max(s4Asset!.planet!.r * 1.6, (0.5 * Math.hypot(W, H)) / l4.cam.scale + 0.04));
      stars4.update(t, dpr, frame.layers.s4.o, worldPointer(l4.cam, s4Asset!.aspect, ptr, ptrOn));
      comets4?.update(t, frame.layers.s4.o);
      color4?.update(t, frame.layers.s4.o);
      // the bottom of the last scene melts into the black of the footer (hero.css, .hero__stage::after)
      const end = Math.round(Math.min(1, Math.max(0, frame.layers.s4.o)) * 100) / 100;
      if (end !== lastEnd) {
        lastEnd = end;
        canvas.parentElement?.style.setProperty('--hero-end', String(end));
      }
      placeCamera(l4.cam, s4Asset!.aspect, W, H);
      gl.clearDepth();
      gl.render(scene4, camera3d);
    }

    // vehicles over the dirty city and birds over the green one, drawn with the city's own camera
    const l2 = layers.get('s2');
    if (l2 && l2.ready) {
      const heal = frame.layers.s3.reveal < 0 ? 0 : frame.layers.s3.reveal;
      const vehicles = frame.layers.s2.o * (1 - heal) * (1 - frame.layers.c3.o);
      const birds = heal * (1 - frame.layers.c3.o);
      const wp = worldPointer(l2.cam, l2.aspect, ptr, ptrOn);
      fliers.update(t, dt, dpr, vehicles, birds, wp);
      if (vehicles > 0.01 || birds > 0.01) {
        placeCamera(l2.cam, l2.aspect, W, H);
        gl.clearDepth();
        gl.render(sceneFly, camera3d);
      }
    }

    // vignette only
    // the clouds of the two map views: dark smoke over the dirty city, fresh white clouds over the green one
    const { smoke, smog, shade, fresh } = frame.clouds;
    const vu = veilMat.uniforms;
    const top = Math.max(smoke, smog, shade, fresh);
    vu.uCloudVis.value = 1;
    if (top === smoke && smoke > 0) {
      // smog: a tan, brown-grey veil that is thick in some places and thin in others, with darker smoke in it
      vu.uColorLit.value.set(0.44, 0.39, 0.34);
      vu.uColorShade.value.set(0.06, 0.052, 0.046);
      vu.uAmount.value = 0.54;
      vu.uOpacity.value = smoke * 0.82;
      vu.uSpeed.value = 0.05;
      vu.uSwirl.value = 0.3;
      vu.uLayers.value.set(0.8, 0.55, 0.3);
      vu.uShadow.value = 0.3;
      vu.uStretch.value = 0.9;
      vu.uSoft.value = 1.7;
    } else if (top === smog && smog > 0) {
      // the dirty city in front of the camera: banks of smog drift slowly across it, thin, so the city stays in sight
      vu.uColorLit.value.set(0.46, 0.4, 0.34);
      vu.uColorShade.value.set(0.1, 0.085, 0.07);
      vu.uAmount.value = 0.42;
      vu.uOpacity.value = smog * 0.4;
      vu.uSpeed.value = 0.04;
      vu.uSwirl.value = 0.35;
      vu.uLayers.value.set(0.85, 0.5, 0.2);
      vu.uShadow.value = 0.18;
      vu.uStretch.value = 0.8;
      vu.uSoft.value = 1.9;
    } else if (top === shade && shade > 0) {
      // the green city: the clouds themselves are out of the picture, but their soft shadows cross it, so the light moves over the roofs and the forest
      vu.uColorLit.value.set(1, 1, 1);
      vu.uColorShade.value.set(0.8, 0.84, 0.9);
      vu.uAmount.value = 0.56;
      vu.uOpacity.value = shade;
      vu.uCloudVis.value = 0;
      vu.uSpeed.value = 0.04;
      vu.uSwirl.value = 0.35;
      vu.uLayers.value.set(0.9, 0.7, 0);
      vu.uShadow.value = 0.42;
      vu.uStretch.value = 0.7;
      vu.uSoft.value = 1.8;
    } else {
      // fresh clouds: soft white with only a little cool grey in the shade, and their shadows on the ground
      vu.uColorLit.value.set(1.0, 1.0, 1.0);
      vu.uColorShade.value.set(0.78, 0.83, 0.89);
      vu.uAmount.value = 0.5;
      vu.uOpacity.value = fresh * 0.92;
      vu.uSpeed.value = 0.045;
      vu.uSwirl.value = 0.4;
      vu.uLayers.value.set(0.9, 0.7, 0.45);
      vu.uShadow.value = 0.26;
      vu.uStretch.value = 0.62;
      vu.uSoft.value = 1;
    }
    veilMat.uniforms.uTime.value = t;
    gl.render(veilScene, cam2d);
  }

  resize(canvas.clientWidth || 1, canvas.clientHeight || 1);

  /*
   * Every shader is compiled now, all at once and (where the browser can) off the main thread, so no scene
   * stalls the page the first time it appears. The layer shader is the same for every layer, so showing one
   * layer for the compile is enough.
   */
  try {
    const keep = first.mesh.visible;
    first.mesh.visible = true;
    const jobs = [gl.compileAsync(layerScene, cam2d), gl.compileAsync(scene1, camera3d), gl.compileAsync(sceneFly, camera3d)];
    if (s4Asset?.planet) jobs.push(gl.compileAsync(scene4, camera3d));
    const tc = performance.now();
    await Promise.race([Promise.all(jobs), new Promise((resolve) => setTimeout(resolve, 2000))]);
    diag('shaders-compiled', { ms: Math.round(performance.now() - tc) });
    first.mesh.visible = keep;
  } catch (err) {
    first.mesh.visible = false;
    console.info('[hero] shaders will compile on first use', err);
  }

  return {
    ready: (frame) => needed(frame).every((key) => layers.get(key)!.ready),
    stalled: () => {
      for (const l of layers.values()) if (l.drawn && l.clip && l.clip.state().busy) return true;
      return false;
    },
    warmUp: (list) => {
      for (const l of layers.values()) {
        if (!l.clip) continue;
        const w = list.find((x) => x.key === l.asset.key);
        if (w) l.clip.warm(w.t, w.dir);
        else l.clip.release();
      }
    },
    resize,
    render,
    stats: () => ({
      w: W,
      h: H,
      dpr,
      dt: lastDt,
      ready: [...layers.values()].filter((l) => l.ready).map((l) => l.asset.key),
      drawn: [...debug.drawn],
      clips: [...layers.values()]
        .filter((l) => l.clip)
        .map((l) => ({ key: l.asset.key, t: +l.clip!.state().t.toFixed(2), seeking: l.clip!.state().busy })),
      calls: gl.info.render.calls,
      slow,
    }),
    debugHide: (names) => {
      for (const l of layers.values()) l.hidden = names.includes(l.asset.key);
    },
    dispose: () => {
      gl.dispose();
      orbit.dispose();
    },
  };
}
