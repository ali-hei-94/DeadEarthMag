/*
 * The Earth behind the menu: the Earth of the last scene with the same lights: the city lights that flicker on
 * the night side, the warm glow of the atmosphere (the picture's own mask, as in the hero), a thin natural blue
 * haze along the planet's edge and a few stars, drawn on a small canvas. It drifts, tilts and breathes very slowly, and slides a little toward the pointer, but the picture itself is
 * never bent or re-projected. Only runs while the menu is open.
 */

const IMAGE = '/assets/hero/scene-4-1280.webp';
const AUX = '/assets/hero/scene-4-aux.webp'; // green = where the atmosphere glows
// planet centre / radius in the picture (width units) and the picture aspect, same numbers as the hero
const PX = 0.505;
const PY = 0.5;
const PR = 0.255;
const ASPECT = 1.784;

const VERT = `attribute vec2 a; varying vec2 vUv; void main(){ vUv = a * 0.5 + 0.5; gl_Position = vec4(a, 0.0, 1.0); }`;
/*
 * The picture is hardly ever re-projected, so the continents keep the shape they have in the photo.
 * It moves as a whole: a slow drift (uOff, in planet radii), a faint tilt (uTilt) and a gentle breathing
 * (uZoom). Toward the pointer it also turns a little (uTurn, at most about 5 degrees, far too small to bend
 * anything): the surface slides across the globe and leans. The canvas is a little larger than the planet (MARGIN) so the planet can drift
 * without touching the edge; the black of space around it is made transparent.
 */
const MARGIN = 1.5;
const FRAG = `
precision highp float;
uniform sampler2D uTex;
uniform sampler2D uAux;
uniform float uTime;
uniform vec2 uOff;
uniform float uTilt;
uniform float uZoom;
uniform vec2 uTurn;
varying vec2 vUv;
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
// smooth drifting clouds from a few turned sine waves bent into each other (no grid): the same as in the hero
float cloud(vec2 p, float t, float seed) {
  p = mat2(0.80, -0.60, 0.60, 0.80) * p + seed;
  float a = sin(p.x * 1.7 + t * 0.30 + sin(p.y * 1.3 - t * 0.20 + seed) * 1.4);
  float b = sin(p.y * 2.1 - t * 0.25 + sin(p.x * 1.1 + t * 0.15 - seed) * 1.6);
  float c = sin((p.x + p.y) * 1.4 + t * 0.20 + sin((p.x - p.y) * 0.9 - t * 0.10) * 1.2);
  return 0.5 + 0.5 * (a + b + c) / 3.0;
}
float vnoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
}
void main() {
  vec2 q = (vUv - 0.5) * 2.0;
  float rho = length(q);
  if (rho > 1.0) { gl_FragColor = vec4(0.0); return; }
  float c = cos(uTilt), si = sin(uTilt);
  vec2 s = q * ${MARGIN.toFixed(2)} / uZoom;
  s = vec2(s.x * c - s.y * si, s.x * si + s.y * c) - uOff;
  // the small turn of the globe (yaw, pitch); fades out toward the edge so nothing of the far side shows
  float r0 = length(s);
  if (r0 < 1.0) {
    vec3 n = vec3(s, sqrt(max(0.0, 1.0 - r0 * r0)));
    float ca = cos(uTurn.x), sa = sin(uTurn.x), cb = cos(uTurn.y), sb = sin(uTurn.y);
    vec3 m1 = vec3(n.x * ca - n.z * sa, n.y, n.x * sa + n.z * ca);
    vec3 m2 = vec3(m1.x, m1.y * cb - m1.z * sb, m1.y * sb + m1.z * cb);
    s = mix(s, m2.xy, 1.0 - smoothstep(0.78, 0.97, r0));
  }
  vec2 uv = vec2(${PX} + s.x * ${PR}, ${PY} - s.y * ${PR} * ${ASPECT});
  vec3 col = texture2D(uTex, uv).rgb;
  float d = length(s);
  // the lights of the last scene: the cities on the night side flicker, and the atmosphere glows warm
  float isLight = smoothstep(0.50, 0.86, col.r) * step(col.b + 0.10, col.r) * step(0.58, uv.x);
  float fl = vnoise(floor(uv * vec2(640.0, 360.0)) * 0.37 + floor(uTime * 2.2));
  col *= 1.0 + isLight * (fl - 0.42) * 0.85;
  col += vec3(0.95, 0.55, 0.22) * texture2D(uAux, uv).g * (0.020 + 0.016 * sin(uTime * 0.5));
  col *= 1.0 - 0.2 * smoothstep(0.88, 1.0, d);                  // the bright edge of the picture, a little calmer
  float disc = 1.0 - smoothstep(0.955, 1.0, d);                 // the planet itself
  float glow = clamp(max(col.r, max(col.g, col.b)) * 5.0, 0.0, 1.0); // its atmosphere; black space stays clear
  // everything outside the planet melts away well before the edge of the canvas, so no line of it is ever seen
  float outside = smoothstep(0.985, 1.025, d);
  float melt = 1.0 - smoothstep(1.03, 1.26, d);
  float a = max(disc, glow * mix(1.0, melt, outside));
  // the air of a real planet: a thin, soft blue haze hugging its edge, a little stronger on the side the sun lights (upper left),
  // gone a short way out. No colours of its own and nothing wide, so there is no line and nothing that looks made up.
  float ang = atan(s.y, s.x);
  float sunSide = 0.5 + 0.5 * cos(ang - 2.4);
  float haze = exp(-(d - 1.0) * 17.0) * outside * melt;
  vec3 aur = vec3(0.34, 0.54, 0.95) * haze * (0.14 + 0.22 * sunSide);
  // a few stars in the space around it
  vec2 cell = floor(vUv * 150.0);
  float star = step(0.9935, hash(cell)) * (0.45 + 0.55 * sin(uTime * (0.6 + hash(cell + 3.0) * 1.4) + hash(cell + 7.0) * 6.28));
  vec2 inCell = fract(vUv * 150.0) - 0.5;
  star *= smoothstep(0.42, 0.0, length(inCell)) * outside * 0.8 * melt;
  aur += vec3(0.92, 0.95, 1.0) * star;
  float aa = clamp(max(aur.r, max(aur.g, aur.b)) * 4.0, 0.0, 1.0);
  float edge = 1.0 - smoothstep(0.82, 1.0, rho);
  vec3 rgb = col * a + aur;
  gl_FragColor = vec4(rgb * edge, max(a, aa) * edge);
}`;

export function startMenuEarth(box: HTMLElement, isOpen: () => boolean) {
  const canvas = document.createElement('canvas');
  canvas.setAttribute('aria-hidden', 'true');
  canvas.className = 'site-menu__earth-canvas';
  const gl = canvas.getContext('webgl', { alpha: true, premultipliedAlpha: true, antialias: false });
  if (!gl) return;

  const make = (type: number, src: string) => {
    const s = gl.createShader(type)!;
    gl.shaderSource(s, src);
    gl.compileShader(s);
    return s;
  };
  const prog = gl.createProgram()!;
  gl.attachShader(prog, make(gl.VERTEX_SHADER, VERT));
  gl.attachShader(prog, make(gl.FRAGMENT_SHADER, FRAG));
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return;
  gl.useProgram(prog);

  const buf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  const loc = gl.getAttribLocation(prog, 'a');
  gl.enableVertexAttribArray(loc);
  gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
  const uOff = gl.getUniformLocation(prog, 'uOff');
  const uTilt = gl.getUniformLocation(prog, 'uTilt');
  const uZoom = gl.getUniformLocation(prog, 'uZoom');
  const uTurn = gl.getUniformLocation(prog, 'uTurn');
  const uTime = gl.getUniformLocation(prog, 'uTime');

  let ptrX = 0;
  let ptrY = 0;
  addEventListener(
    'pointermove',
    (e) => {
      ptrX = (e.clientX / innerWidth) * 2 - 1;
      ptrY = (e.clientY / innerHeight) * 2 - 1;
    },
    { passive: true },
  );

  let ready = false;
  let raf = 0;
  let px = 0;
  let py = 0;
  let turnX = 0;
  let turnY = 0;
  let start = -1;
  let last = 0;

  const size = () => {
    const d = Math.min(devicePixelRatio || 1, 1.5);
    // the canvas is MARGIN times as wide as the planet (the glow around it), so it needs that many more pixels
    const w = Math.max(2, Math.round(box.clientWidth * MARGIN * d));
    if (canvas.width !== w) {
      canvas.width = w;
      canvas.height = w;
    }
    gl.viewport(0, 0, canvas.width, canvas.height);
  };

  const frame = (now: number) => {
    raf = 0;
    if (!isOpen()) return;
    raf = requestAnimationFrame(frame);
    if (start < 0) start = now;
    const t = (now - start) / 1000;
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    // rigid motion only: a slow drift, a faint tilt, a gentle breath, and a small slide toward the pointer
    const k = 1 - Math.exp(-dt * 2.2);
    px += (ptrX * 0.035 - px) * k;
    py += (ptrY * 0.025 - py) * k;
    const kt = 1 - Math.exp(-dt * 2.6);
    turnX += (ptrX * 0.085 - turnX) * kt;
    turnY += (ptrY * 0.05 - turnY) * kt;
    size();
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.uniform2f(uOff, 0.05 * Math.sin(t * 0.11) + px, 0.035 * Math.sin(t * 0.08 + 1) + py);
    gl.uniform1f(uTilt, 0.022 * Math.sin(t * 0.07 + 2) - ptrX * 0.02);
    gl.uniform2f(uTurn, turnX, turnY);
    gl.uniform1f(uTime, t);
    gl.uniform1f(uZoom, 1 + 0.012 * Math.sin(t * 0.1));
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  };

  const load = (src: string) =>
    new Promise<HTMLImageElement | null>((resolve) => {
      const img = new Image();
      img.decoding = 'async';
      img.onload = () => resolve(img);
      img.onerror = () => resolve(null);
      img.src = src;
    });
  const upload = (unit: number, img: HTMLImageElement | null) => {
    const tex = gl.createTexture();
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    if (img) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
    else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([0, 0, 0, 255]));
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  };
  void Promise.all([load(IMAGE), load(AUX)]).then(([img, aux]) => {
    if (!img) return;
    upload(0, img);
    upload(1, aux);
    gl.uniform1i(gl.getUniformLocation(prog, 'uTex'), 0);
    gl.uniform1i(gl.getUniformLocation(prog, 'uAux'), 1);
    ready = true;
    box.appendChild(canvas);
    box.classList.add('has-canvas');
    if (isOpen() && !raf) raf = requestAnimationFrame(frame);
  });

  return {
    wake() {
      if (ready && !raf && isOpen()) raf = requestAnimationFrame(frame);
    },
  };
}
