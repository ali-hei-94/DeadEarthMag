/*
 * Shaders for the hero. Two ideas only:
 *   - LAYER: one photograph (or video frame) seen through a virtual camera (centre + scale),
 *     with depth parallax, optional defocus / zoom blur, and a few photographic motions that
 *     are driven by masks of the picture itself (water, canopy, smoke, lava, city lights).
 *   - VEIL: soft cloud / haze that the camera passes through between scenes, plus a light vignette.
 * No grain, no bloom, no chromatic aberration: the pictures stay the pictures.
 */

export const vertex = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

const noise = /* glsl */ `
float hash21(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash21(i), hash21(i + vec2(1.0, 0.0)), f.x),
    mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), f.x),
    f.y
  );
}
float fbm(vec2 p) {
  float a = 0.5;
  float s = 0.0;
  for (int i = 0; i < 4; i++) {
    s += a * vnoise(p);
    p = p * 2.01 + vec2(17.1, 9.7);
    a *= 0.48;
  }
  return s;
}
`;

export const layerFragment = /* glsl */ `
precision highp float;
uniform sampler2D uTex;
uniform sampler2D uStillTex; // the sharp photograph while a (softer) clip plays
uniform float uHybrid;       // 1 = sharp detail from the still, motion from the clip
uniform float uLodShift;     // log2(still width / clip width)
uniform sampler2D uDepth;
uniform sampler2D uAux;
uniform vec2 uRes;
uniform vec2 uTexel;
uniform vec3 uCam;       // image-uv centre (y down) and pixels per image width
uniform float uAspect;   // image width / height
uniform float uOpacity;
uniform float uBlur;     // 0..1 defocus
uniform float uRadial;   // 0..1 zoom blur toward uFocus
uniform vec2 uFocus;     // image uv of the zoom centre
uniform vec2 uPar;       // pointer parallax -1..1
uniform float uParStr;
uniform float uTime;
uniform float uReveal;   // <0 : not a reveal layer, else 0..1 healing front
uniform float uSharp;
uniform float uWhich;    // 1..4 scene, 5 aerial 2a, 6 aerial 3a
uniform vec3 uPlanet;    // uv x, uv y (down), radius in image widths (0 = none)
uniform vec2 uRot;       // planet rotation (yaw, pitch) in radians
uniform float uQuality;  // 1 full, 0 lite
uniform vec3 uTopEdge;
uniform vec3 uBotEdge;
uniform float uExt;      // how much to extend beyond the picture (phones)
uniform float uBgScale;  // cover scale, for the blurred fill above and below a clip on tall screens
uniform float uBgMix;    // 0..1 how much of that fill to use
uniform vec2 uPtr;         // pointer, -1..1 (y down)
uniform float uPtrOn;      // 0..1 how present the pointer is
uniform float uDepthMode;  // clips: 1 = near at the bottom (oblique view), 2 = near at the centre (planet)
uniform float uDepthAmt;   // clips: how much of that fake depth to use
uniform float uProc;     // 0 when a real video supplies the motion
uniform float uExtFade;  // distance (image widths) over which the extension turns into the edge colour
uniform sampler2D uTexPrev;  // the clip frame from before the last cut
uniform float uMixPrev;        // how much of it still shows
uniform float uStarCut;    // 0..1 takes the stars out of a clip frame (the planet seen from space)
uniform vec3 uCut;         // planet of that frame: x, y (picture uv, y down), radius in picture widths
uniform float uHiComp;    // 0..1 how much the brightest parts of a clip frame are pulled down (a burst of white cloud must not flash)
uniform float uEdgeVig;  // 0..1 fades the outer edge of the picture to black (the camera is pulling back from the planet, so the frame itself would show)
varying vec2 vUv;
${noise}

vec3 fetch(vec2 uv, float lod) {
  vec3 c = textureLod(uTex, uv, lod).rgb;
  if (uHybrid > 0.0) {
    // fine detail from the sharp still, everything the clip adds at lower frequencies on top
    vec3 base = textureLod(uStillTex, uv, lod).rgb;
    vec3 v = textureLod(uTex, uv, lod + 1.3).rgb;
    vec3 st = textureLod(uStillTex, uv, lod + 1.3 + uLodShift).rgb;
    c = mix(c, base + (v - st), uHybrid);
  }
  return c;
}

void main() {
  vec2 p = (vUv - 0.5) * uRes;
  vec2 uv = vec2(uCam.x + p.x / uCam.z, uCam.y - p.y * uAspect / uCam.z);

  /* the pointer in picture space, and a soft 0..1 field around it */
  vec2 sp = vec2(uPtr.x * 0.5 * uRes.x, -uPtr.y * 0.5 * uRes.y);
  vec2 uvP = vec2(uCam.x + sp.x / uCam.z, uCam.y - sp.y * uAspect / uCam.z);
  vec2 pd = (uv - uvP) * vec2(1.0, 1.0 / uAspect);
  float pr = length(pd);
  vec2 pdir = pd / max(pr, 0.0001);
  float pf = uPtrOn * exp(-pr * pr / 0.02);

  if (uDepthAmt > 0.0) {
    // clips have no depth map: a simple stand-in is enough to make the view lean with the pointer
    float dd = uDepthMode < 1.5 ? uv.y : 1.0 - length(uv - 0.5) * 1.4;
    uv += vec2(uPar.x, uPar.y * 0.7) * (dd - 0.5) * 0.05 * uDepthAmt;
  }

  float d = texture2D(uDepth, clamp(uv, 0.0, 1.0)).r;
  uv += vec2(uPar.x, uPar.y * 0.7) * (d - 0.45) * uParStr;

  vec3 aux = texture2D(uAux, clamp(uv, 0.0, 1.0)).rgb;
  float t = uTime;
  float lavaMask = 0.0;
  float lightsMask = 0.0;
  float atmMask = 0.0;
  float waterMask = 0.0;
  float fogAmt = 0.0;
  vec3 fogCol = vec3(0.80, 0.77, 0.71);
  float smokeMask = 0.0;
  float flashAmt = 0.0;

  /* ---- planet: gentle 3D turn (yaw/pitch), only inside the disc ---- */
  if (uPlanet.z > 0.0) {
    vec2 q = vec2(uv.x - uPlanet.x, (uPlanet.y - uv.y) / uAspect) / uPlanet.z;
    float rho = length(q);
    if (rho < 1.0) {
      float z = sqrt(max(0.0, 1.0 - rho * rho));
      vec3 n = vec3(q, z);
      float ca = cos(uRot.x), sa = sin(uRot.x), cb = cos(uRot.y), sb = sin(uRot.y);
      vec3 m1 = vec3(n.x * ca - n.z * sa, n.y, n.x * sa + n.z * ca);
      vec3 m2 = vec3(m1.x, m1.y * cb - m1.z * sb, m1.y * sb + m1.z * cb);
      float w = 1.0 - smoothstep(0.84, 0.985, rho);
      q = mix(q, m2.xy, w);
      uv = vec2(uPlanet.x + q.x * uPlanet.z, uPlanet.y - q.y * uPlanet.z * uAspect);
    }
  }

  /* ---- photographic motion, masked by the picture itself ---- */
  if (uProc < 0.5 && uWhich < 4.5) {
    // a real clip is playing: it already carries the motion
  } else if (uWhich < 1.5) {
    // smoke billows inside two soft regions
    vec2 sA = (uv - vec2(0.60, 0.33)) / vec2(0.14, 0.17);
    vec2 sB = (uv - vec2(0.745, 0.585)) / vec2(0.06, 0.08);
    float sm = max(1.0 - smoothstep(0.55, 1.0, length(sA)), 1.0 - smoothstep(0.55, 1.0, length(sB)));
    vec2 fl = vec2(fbm(uv * 7.0 + vec2(t * 0.05, 0.0)), fbm(uv * 7.0 + vec2(5.0, t * 0.04))) - 0.5;
    uv += fl * 0.009 * sm;
    smokeMask = sm;
    lavaMask = aux.b * (1.0 + 0.7 * pf);        // the crack breathes, a little warmer near the pointer
  } else if (uWhich < 2.5) {
    // clouds slide, far haze breathes
    uv.x += sin(t * 0.045) * 0.006 * aux.g;
    float fg = fbm(uv * vec2(3.0, 5.5) + vec2(t * 0.03, 0.0));
    fogAmt = smoothstep(0.34, 0.74, fg) * (1.0 - d) * 0.30 * (1.0 - 0.9 * pf);   // smog parts around the pointer
  } else if (uWhich < 3.5) {
    // the picture itself never waves or bends: only the mist, the water glints and the light move
    // morning mist drifts over the valley and clears around the pointer (the clean twin of the smog in scene 2)
    float mg = fbm(uv * vec2(3.0, 5.5) + vec2(t * 0.03, 3.0));
    fogAmt = smoothstep(0.36, 0.76, mg) * (1.0 - d) * 0.26 * (1.0 - 0.9 * pf);
    fogCol = vec3(0.80, 0.86, 0.82);
    waterMask = aux.r;
  } else if (uWhich < 4.5) {
    lightsMask = 1.0;
    atmMask = aux.g;
  }

  /* ---- sampling: defocus, zoom blur, extension beyond the picture ---- */
  vec2 cu = clamp(uv, vec2(0.0008), vec2(0.9992));
  vec2 over = uv - cu;
  float ex = abs(over.y) * uAspect + abs(over.x);
  float lod = uBlur * 4.6 + ex * 22.0 * uExt;

  vec3 col = vec3(0.0);
  float wsum = 0.0;
  int taps = uQuality > 0.5 ? 7 : 4;
  for (int i = 0; i < 7; i++) {
    if (i >= taps) break;
    float k = float(i) / float(taps - 1);
    vec2 q = uFocus + (cu - uFocus) * (1.0 - uRadial * k);
    vec3 c = fetch(q, lod);
    if (lod > 1.2) {
      float r = exp2(lod) * 0.8;
      c = (c * 2.0 + fetch(q + uTexel * vec2(r, r), lod) + fetch(q + uTexel * vec2(-r, r), lod)
        + fetch(q + uTexel * vec2(r, -r), lod) + fetch(q + uTexel * vec2(-r, -r), lod)) / 6.0;
    }
    float w = 1.0 - 0.55 * k;
    col += c * w;
    wsum += w;
  }
  col /= wsum;
  if (uMixPrev > 0.0) col = mix(col, textureLod(uTexPrev, cu, 0.0).rgb, uMixPrev);
  if (uHiComp > 0.0) {
    float lm = dot(col, vec3(0.299, 0.587, 0.114));
    col *= 1.0 - uHiComp * 0.62 * smoothstep(0.35, 0.85, lm);
  }

  if (uSharp > 0.0 && lod < 0.5) {
    vec3 b = (fetch(cu + uTexel * vec2(1.5, 0.0), 0.0) + fetch(cu - uTexel * vec2(1.5, 0.0), 0.0)
      + fetch(cu + uTexel * vec2(0.0, 1.5), 0.0) + fetch(cu - uTexel * vec2(0.0, 1.5), 0.0)) * 0.25;
    col += (col - b) * uSharp;
  }

  if (uExt > 0.0 && ex > 0.0) {
    float a = smoothstep(0.0, uExtFade, ex);
    vec3 edge = over.y < 0.0 ? uTopEdge : uBotEdge;
    col = mix(col, edge, a);
  }
  if (uEdgeVig > 0.0) {
    float de = min(min(uv.x, 1.0 - uv.x), min(uv.y, 1.0 - uv.y) * uAspect);
    col *= mix(1.0, smoothstep(0.0, 0.16, de), uEdgeVig);
  }

  /* ---- tall screens: the clip sits in the middle, a soft blurred copy of itself fills the rest ---- */
  if (uBgMix > 0.0) {
    vec2 uvb = vec2(uCam.x + p.x / uBgScale, uCam.y - p.y * uAspect / uBgScale);
    // the rest above and below the picture: only its top and bottom rows, very blurred, so it is plain sky and ground (no part of the picture is repeated)
    uvb.y = clamp(uvb.y, 0.03, 0.97);
    vec3 bg = textureLod(uTex, clamp(uvb, 0.0, 1.0), 5.8).rgb * 0.8;
    float dyW = min(uv.y, 1.0 - uv.y) / uAspect;
    float fgA = smoothstep(0.0, 0.05, dyW);
    col = mix(bg, col, mix(1.0, fgA, uBgMix));
  }

  /* ---- light that belongs to the picture ---- */
  if (lavaMask > 0.0) {
    float pulse = vnoise(uv * vec2(5.0, 9.0) + vec2(t * 0.12, -t * 0.2));
    float slow = 0.5 + 0.5 * sin(t * 0.5 + uv.y * 6.0);
    col *= 1.0 + lavaMask * (0.16 * pulse + 0.10 * slow);
  }
  if (lightsMask > 0.0) {
    float isLight = smoothstep(0.50, 0.86, col.r) * step(col.b + 0.10, col.r) * step(0.58, uv.x);
    float fl = vnoise(floor(uv * vec2(1900.0, 1065.0)) * 0.37 + floor(t * 2.2));
    col *= 1.0 + isLight * (fl - 0.42) * 0.85 * (1.0 + pf * 2.5);
    col += vec3(0.95, 0.55, 0.22) * atmMask * (0.020 + 0.016 * sin(t * 0.5));
  }
  if (waterMask > 0.0) {
    float sp = pow(max(vnoise(uv * vec2(520.0, 280.0) + vec2(0.0, -t * 0.9)) - 0.12, 0.0) / 0.88, 7.0);
    col += vec3(1.0, 0.96, 0.82) * sp * waterMask * 0.55;
  }
  if (fogAmt > 0.0) col = mix(col, fogCol, fogAmt);
  if (flashAmt > 0.0) col += vec3(1.0, 0.78, 0.55) * flashAmt * smokeMask * 0.32;
  /* the stars in the picture are taken out (the moving stars of the scene replace them): outside the planet and its glow no pixel is
     kept brighter than the soft light around it, which removes every small bright point and leaves the glow and the dust */
  if (uWhich > 3.5 && uWhich < 4.5) {
    vec2 qq = vec2(uv.x - uPlanet.x, (uPlanet.y - uv.y) / uAspect) / uPlanet.z;
    float spaceMask = smoothstep(1.08, 1.18, length(qq));
    col = mix(col, min(col, textureLod(uTex, cu, 3.0).rgb * 1.05), spaceMask);
  } else if (uStarCut > 0.0 && uCut.z > 0.0) {
    vec2 qq = vec2(uv.x - uCut.x, (uCut.y - uv.y) / uAspect) / uCut.z;
    float spaceMask = smoothstep(1.08, 1.18, length(qq)) * uStarCut;
    col = mix(col, min(col, textureLod(uTex, cu, 3.0).rgb * 1.05), spaceMask);
  }
  if (uWhich > 3.5 && uWhich < 4.5) {
    // sunlight glints on the oceans around the pointer (about one screen pixel each, not blocks)
    float ocean = smoothstep(0.0, 0.12, col.b - col.r) * (1.0 - step(0.55, col.g));
    float spark = 0.35 + 0.65 * vnoise(uv * vec2(1500.0, 840.0) + vec2(t * 1.4, t * 0.9));
    col += vec3(1.0, 0.93, 0.78) * pf * ocean * spark * 0.5;
  }

  float a = uOpacity;
  if (uReveal >= 0.0) {
    // healing travels outward from the camera: near things first, far things last
    // a wide, soft front with only a little unevenness in it: the two pictures melt into each other instead of one being wiped over the other
    float f = (1.0 - d) * 0.8 + fbm(uv * vec2(3.2, 5.0) + vec2(0.0, t * 0.01)) * 0.2;
    float w = 0.42;
    float th = uReveal * (1.0 + 2.0 * w) - w;
    float rv = 1.0 - smoothstep(th - w, th + w, f);
    float front = exp(-pow((f - th) / w, 2.0)) * smoothstep(0.02, 0.2, uReveal) * (1.0 - smoothstep(0.85, 1.0, uReveal));
    col += vec3(1.0, 0.92, 0.62) * front * 0.10;
    a *= rv;
  }

  gl_FragColor = vec4(col * a, a);
}
`;

export const veilFragment = /* glsl */ `
precision highp float;
uniform vec2 uRes;
uniform float uAmount;     // 0..1 how much of the sky the clouds cover
uniform float uTime;
uniform float uTravel;     // grows with scroll so the layers rush past the camera
uniform vec3 uColorLit;    // the lit side and the thin edge of a cloud
uniform vec3 uColorShade;  // its shaded side
uniform float uVignette;
uniform float uOpacity;    // how much of the cloud layer shows (0 = none)
uniform float uSpeed;      // how fast the clouds drift
uniform float uSwirl;      // how much the wind bends them
uniform vec3 uLayers;      // how much the big banks, the middle clouds and the thin wisps show
uniform float uShadow;     // how dark the shadow of the clouds is on the ground below
uniform float uCloudVis;   // 1 = the clouds show, 0 = only their shadows do
uniform float uStretch;    // 0.6 = clouds drawn out into streaks along the wind, 1 = round
uniform float uSoft;       // 1 = clear edges, more = a soft, hazy edge
uniform float uQuality;    // 1 full, 0 lite (no shadows and no shading)
varying vec2 vUv;

/*
 * Clouds for the two map views. Simplex noise, because it is smooth in every direction (value noise shows
 * its square cells in thin clouds). Three layers, each its own size, speed and direction, bent by one slow wind
 * field, so the clouds flow and curl and are thick in one place and thin in another.
 */
vec3 mod289(vec3 x) { return x - floor(x * (1.0 / 289.0)) * 289.0; }
vec2 mod289(vec2 x) { return x - floor(x * (1.0 / 289.0)) * 289.0; }
vec3 permute(vec3 x) { return mod289(((x * 34.0) + 1.0) * x); }
float snoise(vec2 v) {
  const vec4 C = vec4(0.211324865405187, 0.366025403784439, -0.577350269189626, 0.024390243902439);
  vec2 i = floor(v + dot(v, C.yy));
  vec2 x0 = v - i + dot(i, C.xx);
  vec2 i1 = (x0.x > x0.y) ? vec2(1.0, 0.0) : vec2(0.0, 1.0);
  vec4 x12 = x0.xyxy + C.xxzz;
  x12.xy -= i1;
  i = mod289(i);
  vec3 p = permute(permute(i.y + vec3(0.0, i1.y, 1.0)) + i.x + vec3(0.0, i1.x, 1.0));
  vec3 m = max(0.5 - vec3(dot(x0, x0), dot(x12.xy, x12.xy), dot(x12.zw, x12.zw)), 0.0);
  m = m * m;
  m = m * m;
  vec3 x = 2.0 * fract(p * C.www) - 1.0;
  vec3 h = abs(x) - 0.5;
  vec3 ox = floor(x + 0.5);
  vec3 a0 = x - ox;
  m *= 1.79284291400159 - 0.85373472095314 * (a0 * a0 + h * h);
  vec3 g;
  g.x = a0.x * x0.x + h.x * x0.y;
  g.yz = a0.yz * x12.xz + h.yz * x12.yw;
  return 130.0 * dot(m, g);
}
const mat2 TURN = mat2(0.8, -0.6, 0.6, 0.8);
float sfbm(vec2 p, int oct) {
  float amp = 0.5;
  float sum = 0.0;
  float norm = 0.0;
  for (int i = 0; i < 4; i++) {
    if (i >= oct) break;
    sum += amp * (snoise(p) * 0.5 + 0.5);
    norm += amp;
    p = TURN * p * 2.03 + 11.7;
    amp *= 0.5;
  }
  return sum / norm;
}

// clouds are drawn out along the wind: turn a little, then squeeze across the wind
vec2 along(vec2 c) { return mat2(0.966, -0.259, 0.259, 0.966) * c * vec2(uStretch, 1.0); }

float shape(float n, float lo, float width) { return smoothstep(lo, lo + width, n); }

// the big banks and the middle clouds (the layers that also throw shadows)
float bigNoise(vec2 c, vec2 w, float t) { return sfbm(along(c) * 0.9 + w * 1.4 + vec2(t, t * 0.28), 4); }
float midNoise(vec2 c, vec2 w, float t) { return sfbm(along(c) * 1.7 + w * 1.1 + vec2(-t * 1.6, t * 0.5) + 3.0, 3); }

void main() {
  float asp = uRes.x / uRes.y;
  vec2 c = (vUv - 0.5) * vec2(asp, 1.0);
  float vg = smoothstep(0.55, 1.35, length(vUv - 0.5) * 1.55) * uVignette;
  vec4 cl = vec4(0.0);
  if (uOpacity > 0.002) {
    vec2 cz = c * (1.0 + uTravel * 0.3);
    float t = uTime * uSpeed;
    // the wind: a slow smooth field that bends every layer
    vec2 w = (vec2(sfbm(cz * 0.7 + vec2(t * 0.5, 2.0), 2), sfbm(cz * 0.7 + vec2(8.0, -t * 0.45), 2)) - 0.5) * uSwirl;
    // how much sky the clouds cover breathes slowly, so the density keeps changing
    float cov = uAmount + 0.07 * sin(uTime * 0.13) + 0.05 * sin(uTime * 0.071 + 2.0);
    float hz = (uSoft - 1.0) * 0.12; // a hazier edge starts earlier, so the cloud does not thin out
    float loA = 0.70 - cov * 0.46 - hz;
    float loB = 0.70 - cov * 0.40 - hz;
    float loC = 0.70 - cov * 0.36 - hz;
    // ragged edges: a fine, quick noise eats into the thin parts of every cloud
    float e = sfbm(cz * 5.0 + vec2(t * 1.4, -t * 0.7) + w * 2.0, 3) - 0.5;
    float nA = bigNoise(cz, w, t);
    float nB = midNoise(cz, w, t);
    float nC = sfbm(cz * 2.4 * 1.0 + w * 0.8 + vec2(t * 2.4, -t * 0.9) + 9.0, 2);
    float dA = shape(nA + e * 0.16, loA, 0.36 * uSoft) * uLayers.x;
    float dB = shape(nB + e * 0.2, loB, 0.32 * uSoft) * uLayers.y;
    float dC = shape(nC + e * 0.24, loC, 0.3 * uSoft) * uLayers.z;
    float dens = 1.0 - (1.0 - dA) * (1.0 - dB) * (1.0 - dC);
    float shadow = 0.0;
    float shadeT = 0.3;
    if (uQuality > 0.5) {
      // light from the top left: the cloud is shaded where it rises toward the light, and it throws its shadow on the ground, down and to the right
      float nL = bigNoise(cz + vec2(-0.012, 0.016), w, t);
      shadeT = clamp(0.5 + (nL - nA) * 14.0, 0.0, 1.0);
      vec2 toLight = vec2(-0.05, 0.065);
      float sA = shape(bigNoise(cz + toLight, w, t), loA, 0.36 * uSoft) * uLayers.x;
      float sB = shape(midNoise(cz + toLight, w, t), loB, 0.32 * uSoft) * uLayers.y;
      shadow = (1.0 - (1.0 - sA) * (1.0 - sB)) * uShadow;
    }
    float core = smoothstep(0.15, 0.9, dens);
    vec3 col = mix(uColorLit, uColorShade, shadeT * (0.25 + 0.5 * core));
    col *= 1.0 + e * 0.35;
    float al = pow(dens, 1.25) * uOpacity * uCloudVis;
    float sh = shadow * uOpacity;
    // the cloud over its own shadow on the ground (premultiplied)
    cl = vec4(col * al, al + sh * (1.0 - al));
  }
  // the vignette is drawn over everything as black
  vec3 rgb = cl.rgb * (1.0 - vg);
  float al = cl.a + vg * (1.0 - cl.a);
  gl_FragColor = vec4(rgb, al);
}
`;
