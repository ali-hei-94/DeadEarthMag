/*
 * Real 3D objects over the planet pictures: lit, tumbling, on tilted orbits, hidden when they pass
 * behind the planet (an invisible sphere writes depth). Everything is in "image width" units,
 * so the same objects follow whatever camera the picture uses.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

export interface PlanetGeo {
  /** centre in image uv (y down) */
  x: number;
  y: number;
  /** radius in image widths */
  r: number;
}

function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** One box/cylinder/etc. baked into a coloured piece of a bigger model. */
function piece(geo: THREE.BufferGeometry, color: number, pos: [number, number, number], rot: [number, number, number] = [0, 0, 0]) {
  const g = geo.index ? geo.toNonIndexed() : geo;
  g.applyMatrix4(new THREE.Matrix4().compose(
    new THREE.Vector3(...pos),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(...rot)),
    new THREE.Vector3(1, 1, 1),
  ));
  const c = new THREE.Color(color).convertSRGBToLinear();
  const n = g.attributes.position.count;
  const arr = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    arr[i * 3] = c.r;
    arr[i * 3 + 1] = c.g;
    arr[i * 3 + 2] = c.b;
  }
  g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  g.deleteAttribute('uv');
  return g;
}

const box = (x: number, y: number, z: number) => new THREE.BoxGeometry(x, y, z);

function comsat() {
  const parts = [
    piece(box(1, 1, 1.5), 0xb9994c, [0, 0, 0]),
    piece(box(1.04, 0.2, 1.54), 0x6f5a2c, [0, 0.45, 0]),
    piece(new THREE.CylinderGeometry(0.06, 0.06, 2.2, 6), 0x555555, [0, 0, 0], [0, 0, Math.PI / 2]),
    piece(new THREE.ConeGeometry(0.55, 0.28, 14, 1, true), 0xd7d7d2, [0, 0.82, 0.1], [0.3, 0, 0]),
    piece(new THREE.CylinderGeometry(0.03, 0.03, 0.7, 5), 0x777777, [0, 1.12, 0.1]),
  ];
  for (const side of [-1, 1]) {
    for (let i = 0; i < 3; i++) {
      const x = side * (1.35 + i * 1.12);
      parts.push(piece(box(1.04, 0.06, 1.2), i % 2 ? 0x2d4d8c : 0x253f78, [x, 0, 0]));
      parts.push(piece(box(1.08, 0.03, 0.04), 0x8f9aa8, [x, 0.03, 0.4]));
      parts.push(piece(box(1.08, 0.03, 0.04), 0x8f9aa8, [x, 0.03, -0.4]));
    }
  }
  return mergeGeometries(parts)!;
}

function cubesat() {
  const parts = [piece(box(0.6, 0.6, 1.0), 0xc9ccd0, [0, 0, 0]), piece(box(0.64, 0.64, 0.08), 0x303338, [0, 0, 0.5])];
  for (const [sx, sz] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) {
    parts.push(piece(box(0.7, 0.03, 0.46), 0x1e3366, [sx * 0.65, 0, sz * 0.26]));
  }
  return mergeGeometries(parts)!;
}

function rocketStage() {
  return mergeGeometries([
    piece(new THREE.CylinderGeometry(0.4, 0.4, 2.6, 10), 0xd9d6cc, [0, 0, 0], [0, 0, Math.PI / 2]),
    piece(new THREE.CylinderGeometry(0.405, 0.405, 0.35, 10), 0x2a2a2a, [0.6, 0, 0], [0, 0, Math.PI / 2]),
    piece(new THREE.CylinderGeometry(0.405, 0.405, 0.2, 10), 0x9a3a1e, [-0.7, 0, 0], [0, 0, Math.PI / 2]),
    piece(new THREE.ConeGeometry(0.34, 0.62, 10, 1, true), 0x1b1b1b, [-1.55, 0, 0], [0, 0, Math.PI / 2]),
    piece(new THREE.SphereGeometry(0.4, 10, 5, 0, Math.PI * 2, 0, Math.PI / 2), 0xbdbab0, [1.3, 0, 0], [0, 0, -Math.PI / 2]),
  ])!;
}

function brokenPanel() {
  const shard = new THREE.TetrahedronGeometry(1);
  shard.scale(2.2, 0.05, 1.1);
  return mergeGeometries([
    piece(shard, 0x1d3160, [0, 0, 0], [0.2, 0.4, 0.1]),
    piece(box(0.7, 0.03, 0.5), 0x24407a, [1.2, 0.05, 0.3], [0.1, 0.8, 0.3]),
    piece(new THREE.CylinderGeometry(0.02, 0.02, 1.4, 4), 0x888888, [-0.4, 0.1, 0.2], [0.5, 0.2, 1.2]),
  ])!;
}

function station() {
  const parts = [
    piece(box(9, 0.14, 0.14), 0xbdbdb6, [0, 0, 0]),
    piece(new THREE.CylinderGeometry(0.32, 0.32, 2.4, 10), 0xe4e1d8, [0, 0, 0], [0, 0, Math.PI / 2]),
    piece(new THREE.CylinderGeometry(0.28, 0.28, 1.4, 10), 0xcfcbc0, [0, 0.9, 0]),
    piece(new THREE.CylinderGeometry(0.28, 0.28, 1.4, 10), 0xcfcbc0, [0, -0.9, 0]),
  ];
  for (const x of [-3.6, -2.7, 2.7, 3.6]) {
    parts.push(piece(box(0.9, 0.04, 3.0), 0x8a6a2a, [x, 0, 1.8]));
    parts.push(piece(box(0.9, 0.04, 3.0), 0x8a6a2a, [x, 0, -1.8]));
  }
  return mergeGeometries(parts)!;
}

interface Body {
  /** orbit */
  a: number;
  ecc: number;
  u: THREE.Vector3;
  v: THREE.Vector3;
  theta: number;
  omega: number;
  /** pose */
  scale: THREE.Vector3;
  axis: THREE.Vector3;
  spin: number;
  phase: number;
  tint: THREE.Color;
}

interface Group {
  mesh: THREE.InstancedMesh;
  bodies: Body[];
}

const SUN = new THREE.Vector3(-0.8, 0.42, 0.58).normalize();

export class OrbitLayer {
  readonly root = new THREE.Group();
  private groups: Group[] = [];
  private planet: PlanetGeo;
  private center = new THREE.Vector3();
  private radius = 0.25;
  private occluder: THREE.Mesh;
  private embers: THREE.Points | null = null;
  private emberData: { x: Float32Array; y: Float32Array; vx: Float32Array; vy: Float32Array; life: Float32Array; max: Float32Array } | null = null;
  private tmpM = new THREE.Matrix4();
  private tmpQ = new THREE.Quaternion();
  private tmpP = new THREE.Vector3();
  private tmpC = new THREE.Color();
  private A: number;
  private rand = rng(7);

  constructor(planet: PlanetGeo, aspect: number, lite: boolean, withEmbers: boolean) {
    this.planet = planet;
    this.A = aspect;
    this.center.set(planet.x, (1 - planet.y) / aspect, 0);
    this.radius = planet.r;

    this.occluder = new THREE.Mesh(
      new THREE.SphereGeometry(planet.r * 0.985, 40, 28),
      new THREE.MeshBasicMaterial({ colorWrite: false }),
    );
    this.occluder.position.copy(this.center);
    this.occluder.renderOrder = -1;
    this.root.add(this.occluder);

    const mat = new THREE.MeshPhongMaterial({
      vertexColors: true,
      flatShading: true,
      shininess: 90,
      specular: new THREE.Color(0xffe2b0),
    });

    const k = lite ? 0.55 : 1;
    const make = (geo: THREE.BufferGeometry, count: number, size: [number, number], orbit: [number, number], spin: [number, number], seed: number, tints: number[], fixedAxis?: THREE.Vector3) => {
      const r = rng(seed);
      const mesh = new THREE.InstancedMesh(geo, mat, count);
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.frustumCulled = false;
      const bodies: Body[] = [];
      for (let i = 0; i < count; i++) {
        const rel = orbit[0] + (orbit[1] - orbit[0]) * r();
        const incl = (0.22 + r() * 0.3) * Math.PI;
        const phi = r() * Math.PI * 2;
        const u = new THREE.Vector3(Math.cos(phi), Math.sin(phi), 0);
        const v = new THREE.Vector3(-Math.sin(phi) * Math.cos(incl), Math.cos(phi) * Math.cos(incl), Math.sin(incl));
        if (r() < 0.5) v.multiplyScalar(-1);
        const s = size[0] + (size[1] - size[0]) * r();
        bodies.push({
          a: rel * planet.r,
          ecc: 0.02 + r() * 0.1,
          u,
          v,
          theta: r() * Math.PI * 2,
          omega: 0.05 * Math.pow(1.35 / rel, 1.5) * (0.8 + r() * 0.4),
          scale: new THREE.Vector3(s, s * (0.8 + r() * 0.4), s * (0.8 + r() * 0.4)),
          axis: fixedAxis ? fixedAxis.clone() : new THREE.Vector3(r() - 0.5, r() - 0.5, r() - 0.5).normalize(),
          spin: (r() - 0.5) * 2 * (spin[0] + (spin[1] - spin[0]) * r()),
          phase: r() * 6.28,
          tint: new THREE.Color(tints[Math.floor(r() * tints.length)]),
        });
      }
      this.groups.push({ mesh, bodies });
      this.root.add(mesh);
    };

    make(cubesat(), Math.round(7 * k), [0.0026, 0.0040], [1.12, 1.9], [0.05, 0.4], 23, [0xffffff, 0xcfcfcf, 0xbfb6a4]);
    const shard = new THREE.TetrahedronGeometry(1);
    const shardG = piece(shard, 0xffffff, [0, 0, 0]);
    make(shardG, Math.round(420 * k), [0.0005, 0.0017], [1.08, 2.05], [0.2, 1.4], 67, [0xb9b5ac, 0x7d776c, 0x5f594f, 0x91877a, 0x362f27]);

    const light = new THREE.DirectionalLight(0xfff0dc, 6.2);
    light.position.copy(SUN).multiplyScalar(5);
    this.root.add(light, new THREE.AmbientLight(0x7d665a, 3.4));

    if (withEmbers) this.buildEmbers(lite ? 70 : 140);
  }

  /** Embers lift off the lava crack (image uv polyline), tiny and slow. */
  private buildEmbers(n: number) {
    const geo = new THREE.BufferGeometry();
    const pos = new Float32Array(n * 3);
    const life = new Float32Array(n);
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('aLife', new THREE.BufferAttribute(life, 1));
    this.emberData = {
      x: new Float32Array(n),
      y: new Float32Array(n),
      vx: new Float32Array(n),
      vy: new Float32Array(n),
      life: new Float32Array(n),
      max: new Float32Array(n),
    };
    for (let i = 0; i < n; i++) this.respawn(i, true);
    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: { uScale: { value: 1 }, uPx: { value: 1 } },
      vertexShader: /* glsl */ `
        attribute float aLife;
        uniform float uScale; uniform float uPx;
        varying float vL;
        void main() {
          vL = aLife;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * mv;
          gl_PointSize = max(1.0, 2.2 * uPx * (0.4 + 0.6 * aLife) * clamp(uScale, 0.6, 3.0));
        }`,
      fragmentShader: /* glsl */ `
        varying float vL;
        void main() {
          float d = length(gl_PointCoord - 0.5) * 2.0;
          float a = smoothstep(1.0, 0.0, d) * vL * vL;
          gl_FragColor = vec4(vec3(1.0, 0.45, 0.12) * a, a);
        }`,
    });
    this.embers = new THREE.Points(geo, mat);
    this.embers.frustumCulled = false;
    this.root.add(this.embers);
  }

  private static CRACK: [number, number][] = [
    [0.54, 0.08], [0.48, 0.23], [0.47, 0.29], [0.475, 0.375], [0.4875, 0.46], [0.5, 0.57], [0.5, 0.65], [0.52, 0.74], [0.525, 0.785],
  ];

  private respawn(i: number, scatter: boolean) {
    const e = this.emberData!;
    const r = this.rand;
    const t = r() * (OrbitLayer.CRACK.length - 1);
    const k = Math.floor(t);
    const f = t - k;
    const a = OrbitLayer.CRACK[k];
    const b = OrbitLayer.CRACK[Math.min(k + 1, OrbitLayer.CRACK.length - 1)];
    const ux = a[0] + (b[0] - a[0]) * f + (r() - 0.5) * 0.012;
    const uy = a[1] + (b[1] - a[1]) * f + (r() - 0.5) * 0.012;
    e.x[i] = ux;
    e.y[i] = (1 - uy) / this.A;
    e.vx[i] = (r() - 0.5) * 0.004;
    e.vy[i] = 0.004 + r() * 0.01;
    e.max[i] = 3 + r() * 5;
    e.life[i] = scatter ? r() * e.max[i] : 0;
  }

  /** Called every frame. `t` seconds, `dt` seconds, `fade` 0..1 overall visibility. */
  update(t: number, dt: number, fade: number, ptr?: { x: number; y: number; on: number }) {
    this.root.visible = fade > 0.01;
    if (!this.root.visible) return;
    const L = SUN;
    for (const g of this.groups) {
      const mesh = g.mesh;
      for (let i = 0; i < g.bodies.length; i++) {
        const b = g.bodies[i];
        const th = b.theta + b.omega * t;
        const rr = b.a * (1 - b.ecc * b.ecc) / (1 + b.ecc * Math.cos(th));
        this.tmpP.set(0, 0, 0).addScaledVector(b.u, Math.cos(th) * rr).addScaledVector(b.v, Math.sin(th) * rr);
        // shadow of the planet (cylinder) -> dim, with a soft edge
        const along = this.tmpP.dot(L);
        let lit = 1;
        if (along < 0) {
          const perp = Math.sqrt(Math.max(0, this.tmpP.lengthSq() - along * along));
          lit = THREE.MathUtils.smoothstep(perp, this.radius * 0.96, this.radius * 1.04);
        }
        this.tmpP.add(this.center);
        if (ptr && ptr.on > 0.01) {
          // pieces near the pointer are nudged away from it, then drift back
          const dx = this.tmpP.x - ptr.x;
          const dy = this.tmpP.y - ptr.y;
          const r2 = dx * dx + dy * dy;
          const k = (Math.exp(-r2 / 0.008) * ptr.on * 0.05) / (Math.sqrt(r2) + 1e-4);
          this.tmpP.x += dx * k;
          this.tmpP.y += dy * k;
        }
        this.tmpQ.setFromAxisAngle(b.axis, b.phase + b.spin * t);
        const s = fade * ((globalThis as { __heroSatScale?: number }).__heroSatScale ?? 1);
        this.tmpM.compose(this.tmpP, this.tmpQ, new THREE.Vector3(b.scale.x * s, b.scale.y * s, b.scale.z * s));
        mesh.setMatrixAt(i, this.tmpM);
        const k = 0.2 + 0.8 * lit;
        this.tmpC.copy(b.tint).multiplyScalar(k);
        mesh.setColorAt(i, this.tmpC);
      }
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }

    if (this.embers && this.emberData) {
      const e = this.emberData;
      const pos = this.embers.geometry.attributes.position as THREE.BufferAttribute;
      const lf = this.embers.geometry.attributes.aLife as THREE.BufferAttribute;
      for (let i = 0; i < e.life.length; i++) {
        e.life[i] += dt;
        if (e.life[i] > e.max[i]) this.respawn(i, false);
        e.x[i] += (e.vx[i] + Math.sin(t * 0.7 + i) * 0.0014) * dt;
        e.y[i] += e.vy[i] * dt;
        if (ptr && ptr.on > 0.01) {
          const dx = e.x[i] - ptr.x;
          const dy = e.y[i] - ptr.y;
          const r2 = dx * dx + dy * dy;
          const k = (Math.exp(-r2 / 0.006) * ptr.on * 0.25 * dt) / (Math.sqrt(r2) + 1e-4);
          e.x[i] += dx * k;
          e.y[i] += dy * k;
        }
        pos.setXYZ(i, e.x[i], e.y[i], 0.02);
        const u = e.life[i] / e.max[i];
        lf.setX(i, Math.sin(Math.PI * Math.min(1, u)) * fade);
      }
      pos.needsUpdate = true;
      lf.needsUpdate = true;
    }
  }

  setCameraScale(scale: number, px: number) {
    if (this.embers) {
      const m = this.embers.material as THREE.ShaderMaterial;
      m.uniforms.uScale.value = scale;
      m.uniforms.uPx.value = px;
    }
  }

  dispose() {
    this.root.traverse((o) => {
      const m = o as THREE.Mesh;
      m.geometry?.dispose?.();
      const mat = m.material as THREE.Material | THREE.Material[] | undefined;
      if (Array.isArray(mat)) mat.forEach((x) => x.dispose());
      else mat?.dispose?.();
    });
  }
}

/* ---------------------------------------------------------------- stars + comets */

/**
 * Background stars that breathe, and a handful of brighter ones that shine with a faint cross of light.
 * Everything sits behind the planet.
 */
export class StarField {
  readonly points: THREE.Points;

  constructor(count: number, aspect: number, seed: number, brightness: number, shiners = 0) {
    const r = rng(seed);
    const total = count + shiners;
    const pos = new Float32Array(total * 3);
    const ph = new Float32Array(total);
    const sz = new Float32Array(total);
    const big = new Float32Array(total);
    for (let i = 0; i < total; i++) {
      pos[i * 3] = -0.6 + r() * 2.2;
      pos[i * 3 + 1] = (-0.9 + r() * 2.2) / aspect;
      pos[i * 3 + 2] = -0.6;
      ph[i] = r() * 6.28;
      const shiner = i >= count;
      sz[i] = shiner ? 0.9 + r() * 0.1 : Math.pow(r(), 3.2);
      big[i] = shiner ? 1 : 0;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('aPhase', new THREE.BufferAttribute(ph, 1));
    geo.setAttribute('aSize', new THREE.BufferAttribute(sz, 1));
    geo.setAttribute('aBig', new THREE.BufferAttribute(big, 1));
    this.points = new THREE.Points(
      geo,
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        uniforms: { uTime: { value: 0 }, uPx: { value: 1 }, uBright: { value: brightness }, uFade: { value: 1 }, uPtr: { value: new THREE.Vector2(9, 9) }, uPtrOn: { value: 0 } },
        vertexShader: /* glsl */ `
          attribute float aPhase; attribute float aSize; attribute float aBig;
          uniform float uTime; uniform float uPx; uniform float uBright; uniform vec2 uPtr; uniform float uPtrOn;
          varying float vA; varying float vBig;
          void main() {
            float slow = 0.5 + 0.5 * sin(uTime * (0.35 + aSize * 0.5) + aPhase);
            float tw = mix(0.7 + 0.3 * sin(uTime * (0.6 + aSize * 1.4) + aPhase), 0.35 + 0.65 * slow * slow, aBig);
            float near = uPtrOn * exp(-dot(position.xy - uPtr, position.xy - uPtr) / 0.03);
            vA = (0.18 + 0.82 * aSize) * tw * uBright * (1.0 + near * 1.6);
            vBig = max(aBig, step(0.5, near) * 0.5);
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
            gl_PointSize = (1.2 + aSize * 2.2) * uPx + aBig * 15.0 * uPx * (0.7 + 0.3 * slow);
          }`,
        fragmentShader: /* glsl */ `
          uniform float uFade;
          varying float vA; varying float vBig;
          void main() {
            vec2 p = gl_PointCoord - 0.5;
            float d = length(p) * 2.0;
            float core = smoothstep(1.0, 0.0, d);
            core = mix(core, pow(core, 3.0), vBig);
            // two soft, thin rays that only the shiny stars have
            float rays = (exp(-abs(p.x) * 70.0) * smoothstep(0.5, 0.0, abs(p.y)) + exp(-abs(p.y) * 70.0) * smoothstep(0.5, 0.0, abs(p.x))) * 0.4 * vBig;
            float a = (core + rays) * vA * uFade;
            gl_FragColor = vec4(vec3(0.94, 0.96, 1.0) * a, a);
          }`,
      }),
    );
    this.points.frustumCulled = false;
  }

  update(t: number, px: number, fade: number, ptr?: { x: number; y: number; on: number }) {
    const m = this.points.material as THREE.ShaderMaterial;
    m.uniforms.uTime.value = t;
    m.uniforms.uPx.value = px;
    m.uniforms.uFade.value = fade;
    if (ptr) {
      m.uniforms.uPtr.value.set(ptr.x, ptr.y);
      m.uniforms.uPtrOn.value = ptr.on;
    }
    this.points.visible = fade > 0.01;
  }
}

/**
 * Slow colour in the space around the Earth of the last scene: an aurora-like band that hugs the planet's edge
 * and a wide, very faint nebula behind it. Teal, violet, blue and a warm amber drift into each other and flow
 * around the planet. Nothing is drawn over the planet (the occluder hides it) and nothing near the screen edge
 * (it dies out with distance), so the scene still ends in plain black space for the footer.
 */
export class SpaceColor {
  readonly mesh: THREE.Mesh;

  constructor(planet: { x: number; y: number; r: number }, aspect: number) {
    const cy = (1 - planet.y) / aspect;
    this.mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(3, 3),
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        uniforms: { uTime: { value: 0 }, uFade: { value: 1 }, uC: { value: new THREE.Vector2(planet.x, cy) }, uR: { value: planet.r } },
        vertexShader: /* glsl */ `
          varying vec2 vP;
          void main() {
            vP = (modelMatrix * vec4(position, 1.0)).xy;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }`,
        fragmentShader: /* glsl */ `
          uniform float uTime; uniform float uFade; uniform vec2 uC; uniform float uR;
          varying vec2 vP;
          float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
          // smooth drifting clouds from a few turned sine waves bent into each other: no grid, so no straight edges
          float cloud(vec2 p, float t, float seed) {
            p = mat2(0.80, -0.60, 0.60, 0.80) * p + seed;
            float a = sin(p.x * 1.7 + t * 0.30 + sin(p.y * 1.3 - t * 0.20 + seed) * 1.4);
            float b = sin(p.y * 2.1 - t * 0.25 + sin(p.x * 1.1 + t * 0.15 - seed) * 1.6);
            float c = sin((p.x + p.y) * 1.4 + t * 0.20 + sin((p.x - p.y) * 0.9 - t * 0.10) * 1.2);
            return 0.5 + 0.5 * (a + b + c) / 3.0;
          }
          void main() {
            vec2 q = vP - uC;
            float d = length(q) / uR;
            float ang = atan(q.y, q.x);
            float outside = smoothstep(0.985, 1.025, d);
            vec2 sp = q / uR;
            // clouds that slowly drift, one set one way and one the other
            float n1 = cloud(sp * 0.9, uTime, 0.0);
            float n2 = cloud(sp * 1.3, -uTime * 0.8, 5.0);
            // the band along the edge: it ripples like curtains and breathes
            float curtain = 0.5 + 0.5 * sin(ang * 6.0 + uTime * 0.3 + n1 * 5.0);
            float breathe = 0.82 + 0.18 * sin(uTime * 0.45);
            float band = exp(-(d - 1.0) * 7.0) * outside * (0.45 + 0.55 * curtain) * (0.55 + 0.9 * n1) * breathe;
            // the wide, faint nebula behind it
            float wide = exp(-(d - 1.0) * 1.7) * outside * n2 * n2 * 2.2;
            // colours that slowly turn into each other, and change along the edge
            vec3 teal = vec3(0.14, 0.78, 0.62);
            vec3 blue = vec3(0.22, 0.42, 0.95);
            vec3 violet = vec3(0.55, 0.28, 0.85);
            vec3 amber = vec3(1.0, 0.56, 0.26);
            float k1 = 0.5 + 0.5 * sin(uTime * 0.07 + ang * 1.2 + n1 * 3.0);
            float k2 = 0.5 + 0.5 * sin(uTime * 0.05 - ang * 0.8 + n2 * 3.0 + 2.0);
            float k3 = smoothstep(0.55, 1.0, 0.5 + 0.5 * sin(uTime * 0.04 + ang + 1.0));
            vec3 bandCol = mix(mix(teal, blue, k1), amber, k3 * 0.7);
            vec3 wideCol = mix(mix(violet, blue, k2), teal, k1 * 0.5);
            vec3 col = bandCol * band * 0.5 + wideCol * wide * 0.2;
            // keeps the glow off the very edge of the picture
            col *= 1.0 - smoothstep(0.6, 1.45, max(abs(q.x), abs(q.y) * 1.2));
            col += (hash(gl_FragCoord.xy) - 0.5) * 2.0 / 255.0 * step(0.002, max(col.r, max(col.g, col.b)));
            gl_FragColor = vec4(max(col, 0.0) * uFade, 1.0);
          }`,
      }),
    );
    this.mesh.position.set(planet.x, cy, -0.02);
    this.mesh.frustumCulled = false;
  }

  update(t: number, fade: number) {
    const m = this.mesh.material as THREE.ShaderMaterial;
    m.uniforms.uTime.value = t;
    m.uniforms.uFade.value = fade;
    this.mesh.visible = fade > 0.01;
  }
}

/**
 * The stars of the last scene. All of them drift toward the planet, slowly and evenly: each one starts far out,
 * fades in, glides in along a straight line to the centre of the planet (a little slower the closer it gets, so
 * the stars stay evenly spread over the sky) and fades out at its edge; then it starts again somewhere else.
 * The cycles of the stars are spread in time, so there are always the same number of them and no two move in
 * step. The picture of the planet has its own stars taken out (renderer / shaders.ts), so these are all there are.
 */
export class DriftStars {
  readonly points: THREE.Points;
  private rMin: number;

  constructor(count: number, planet: { x: number; y: number; r: number }, aspect: number, seed: number, brightness: number, shiners = 0, cycle = 100) {
    const r = rng(seed);
    const total = count + shiners;
    const theta = new Float32Array(total);
    const off = new Float32Array(total);
    const ph = new Float32Array(total);
    const sz = new Float32Array(total);
    const big = new Float32Array(total);
    const pos = new Float32Array(total * 3); // unused by the shader (it works out the place), but three needs it
    for (let i = 0; i < total; i++) {
      theta[i] = r() * Math.PI * 2;
      off[i] = r();
      ph[i] = r() * 6.28;
      const shiner = i >= count;
      sz[i] = shiner ? 0.9 + r() * 0.1 : Math.pow(r(), 3.2);
      big[i] = shiner ? 1 : 0;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('aTheta', new THREE.BufferAttribute(theta, 1));
    geo.setAttribute('aOff', new THREE.BufferAttribute(off, 1));
    geo.setAttribute('aPhase', new THREE.BufferAttribute(ph, 1));
    geo.setAttribute('aSize', new THREE.BufferAttribute(sz, 1));
    geo.setAttribute('aBig', new THREE.BufferAttribute(big, 1));
    const cy = (1 - planet.y) / aspect;
    const rMin = planet.r * 1.02;
    this.rMin = rMin;
    const rMax = 0.82;
    this.points = new THREE.Points(
      geo,
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        uniforms: {
          uTime: { value: 0 },
          uPx: { value: 1 },
          uBright: { value: brightness },
          uFade: { value: 1 },
          uPtr: { value: new THREE.Vector2(9, 9) },
          uPtrOn: { value: 0 },
          uC: { value: new THREE.Vector2(planet.x, cy) },
          uRmax: { value: rMax },
          uLn: { value: Math.log(rMax / rMin) },
          uCycle: { value: cycle },
        },
        vertexShader: /* glsl */ `
          attribute float aTheta; attribute float aOff; attribute float aPhase; attribute float aSize; attribute float aBig;
          uniform float uTime; uniform float uPx; uniform float uBright; uniform vec2 uPtr; uniform float uPtrOn;
          uniform vec2 uC; uniform float uRmax; uniform float uLn; uniform float uCycle;
          varying float vA; varying float vBig;
          void main() {
            // where this star is on its way in: 0 at the far end, 1 at the planet
            float cyc = fract(uTime / uCycle + aOff);
            float rad = uRmax * exp(-uLn * cyc);
            vec2 p = uC + rad * vec2(cos(aTheta), sin(aTheta));
            float env = smoothstep(0.0, 0.1, cyc) * (1.0 - smoothstep(0.78, 0.99, cyc));
            float slow = 0.5 + 0.5 * sin(uTime * (0.35 + aSize * 0.5) + aPhase);
            float tw = mix(0.7 + 0.3 * sin(uTime * (0.6 + aSize * 1.4) + aPhase), 0.35 + 0.65 * slow * slow, aBig);
            vA = (0.55 + 0.45 * aSize) * tw * uBright * env;
            vBig = aBig;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(p, -0.6, 1.0);
            gl_PointSize = (1.7 + aSize * 2.3) * uPx + aBig * 15.0 * uPx * (0.7 + 0.3 * slow);
          }`,
        fragmentShader: /* glsl */ `
          uniform float uFade;
          varying float vA; varying float vBig;
          void main() {
            vec2 p = gl_PointCoord - 0.5;
            float d = length(p) * 2.0;
            float core = smoothstep(1.0, 0.0, d);
            core = mix(core, pow(core, 3.0), vBig);
            float rays = (exp(-abs(p.x) * 70.0) * smoothstep(0.5, 0.0, abs(p.y)) + exp(-abs(p.y) * 70.0) * smoothstep(0.5, 0.0, abs(p.x))) * 0.4 * vBig;
            float a = (core + rays) * vA * uFade;
            // alpha 1: the additive blend already multiplies the colour by the alpha it is given, so the colour carries the brightness
            gl_FragColor = vec4(vec3(0.94, 0.96, 1.0) * a, 1.0);
          }`,
      }),
    );
    this.points.frustumCulled = false;
  }

  /** the stars start at the edge of what is on screen (a corner of the screen, in picture widths from the planet), so every screen shape shows as many of them */
  setReach(rMax: number) {
    const m = this.points.material as THREE.ShaderMaterial;
    m.uniforms.uRmax.value = rMax;
    m.uniforms.uLn.value = Math.log(rMax / this.rMin);
  }

  update(t: number, px: number, fade: number, ptr?: { x: number; y: number; on: number }) {
    const m = this.points.material as THREE.ShaderMaterial;
    m.uniforms.uTime.value = t;
    m.uniforms.uPx.value = px;
    m.uniforms.uFade.value = fade;
    if (ptr) {
      m.uniforms.uPtr.value.set(ptr.x, ptr.y);
      m.uniforms.uPtrOn.value = ptr.on;
    }
    this.points.visible = fade > 0.01;
  }
}

interface Comet {
  mesh: THREE.Mesh;
  start: number; // when its next move begins (seconds)
  dur: number;
  placed: boolean;
  from: THREE.Vector2; // where its head begins
  to: THREE.Vector2; // and where it ends
  dir: THREE.Vector2;
  angle: number;
  tail: number; // length of the tail, in image widths
  peak: number; // how bright it gets
}

/**
 * Shooting stars: a white core with a warm orange glow and a hair-thin tail (the look of ff.io), fading in and
 * out. Every one is different: it falls to the left or to the right at its own slant (flat, steep or in
 * between), has its own length, speed and brightness, and takes its own path. About half of them come down
 * to the planet and sink behind its edge; the others cross the empty space around it. The waits between two
 * are random too: usually a few seconds, now and then two close together, now and then a long quiet. Sizes
 * and places are in image widths, like everything else here.
 */
export class Comets {
  readonly root = new THREE.Group();
  private items: Comet[] = [];

  constructor(private planet: { x: number; y: number; r: number }, private aspect: number) {
    // the picture of the comet: the head at the right end (480 of 512), the tail running off to the left; drawn at twice the size
    const cv = document.createElement('canvas');
    cv.width = 512;
    cv.height = 128;
    const g = cv.getContext('2d')!;
    g.scale(2, 2);
    const glow = g.createRadialGradient(240, 32, 0, 240, 32, 22);
    for (let i = 0; i <= 8; i++) {
      const rr = (i / 8) * 22;
      glow.addColorStop(i / 8, `rgba(232,157,103,${(0.34 * Math.exp(-(rr * rr) / (2 * 6.5 * 6.5))).toFixed(3)})`);
    }
    g.fillStyle = glow;
    g.fillRect(200, 0, 56, 64);
    const tail = g.createLinearGradient(240, 32, 8, 32);
    tail.addColorStop(0, 'rgba(255,255,255,1)');
    tail.addColorStop(1, 'rgba(255,255,255,0)');
    g.strokeStyle = tail;
    g.lineWidth = 0.8;
    g.lineCap = 'round';
    g.beginPath();
    g.moveTo(8, 32);
    g.lineTo(240, 32);
    g.stroke();
    g.fillStyle = '#fff';
    g.beginPath();
    g.arc(240, 32, 2.993, 0, 6.2832);
    g.fill();
    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.generateMipmaps = true;
    tex.minFilter = THREE.LinearMipmapLinearFilter;

    for (let i = 0; i < 3; i++) {
      const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, opacity: 0 });
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), mat);
      mesh.visible = false;
      mesh.frustumCulled = false;
      this.root.add(mesh);
      this.items.push({
        mesh,
        start: 1.2 + Math.random() * 3.5,
        dur: 2,
        placed: false,
        from: new THREE.Vector2(),
        to: new THREE.Vector2(),
        dir: new THREE.Vector2(),
        angle: 0,
        tail: 0.1,
        peak: 1,
      });
    }
  }

  /** a random wait before the next one */
  private gap() {
    const r = Math.random;
    if (r() < 0.12) return 0.3 + r() * 0.6; // sometimes a second one right behind
    return Math.min(8, 1.2 + -Math.log(1 - r()) * 2.4);
  }

  /** a new path, different every time */
  private place(c: Comet) {
    const r = Math.random;
    const cx = this.planet.x;
    const cy = (1 - this.planet.y) / this.aspect;
    const R = this.planet.r;
    // falling to the left or to the right; mostly 18 to 66 degrees below the horizontal, sometimes almost flat, sometimes steep
    const slant = (r() < 0.15 ? r() * 18 : r() < 0.22 ? 66 + r() * 22 : 18 + r() * 48) * (Math.PI / 180);
    c.angle = r() < 0.5 ? Math.PI + slant : -slant;
    c.dir.set(Math.cos(c.angle), Math.sin(c.angle));
    c.tail = 0.06 + r() * 0.13;
    c.peak = 0.6 + r() * 0.4;
    const length = 0.22 + r() * 0.4;
    if (r() < 0.55) {
      // down to the planet: it ends at a point of the edge facing the side it comes from, half a tail behind it
      const facing = c.angle + Math.PI + (r() - 0.5) * Math.PI * 0.8;
      const ex = cx + R * Math.cos(facing) + c.dir.x * c.tail * 0.5;
      const ey = cy + R * Math.sin(facing) + c.dir.y * c.tail * 0.5;
      c.to.set(ex, ey);
      c.from.set(ex - c.dir.x * length, ey - c.dir.y * length);
    } else {
      // across the empty space around it
      const a = r() * Math.PI * 2;
      const rad = R * (1.15 + r() * 1.5);
      const px = cx + rad * Math.cos(a);
      const py = cy + rad * Math.sin(a);
      c.from.set(px - (c.dir.x * length) / 2, py - (c.dir.y * length) / 2);
      c.to.set(px + (c.dir.x * length) / 2, py + (c.dir.y * length) / 2);
    }
    // its own speed: between 0.12 and 0.34 picture widths a second
    c.dur = Math.min(4.2, Math.max(1.1, length / (0.12 + r() * 0.22)));
  }

  update(t: number, fade: number) {
    for (const c of this.items) {
      if (fade <= 0.01 || t < c.start) {
        c.mesh.visible = false;
        continue;
      }
      if (!c.placed) {
        c.placed = true;
        this.place(c);
      }
      const u = (t - c.start) / c.dur;
      if (u >= 1) {
        c.mesh.visible = false;
        c.placed = false;
        c.start = t + this.gap();
        continue;
      }
      const hx = c.from.x + (c.to.x - c.from.x) * u;
      const hy = c.from.y + (c.to.y - c.from.y) * u;
      const w = c.tail / 0.906; // the tail is 232 of the picture's 256 units
      // the head is at 0.9375 of the picture's width, so the picture's centre lies 0.4375 widths behind it
      c.mesh.position.set(hx - c.dir.x * 0.4375 * w, hy - c.dir.y * 0.4375 * w, -0.3);
      c.mesh.rotation.z = c.angle;
      c.mesh.scale.set(w, w / 4, 1);
      (c.mesh.material as THREE.MeshBasicMaterial).opacity = (u < 0.3 ? u / 0.3 : (1 - u) / 0.7) * c.peak * fade;
      c.mesh.visible = true;
    }
  }

  dispose() {
    this.root.traverse((o) => {
      const m = o as THREE.Mesh;
      m.geometry?.dispose?.();
      (m.material as THREE.MeshBasicMaterial | undefined)?.dispose?.();
    });
  }
}

/* ---------------------------------------------------------------- vehicles and birds */

/**
 * Small things that cross the city pictures: blinking flying vehicles over the dirty city (they curve away
 * from the pointer), flocks of birds over the green one (they scatter from it). Positions are in image
 * widths, like everything else here.
 */
export class Fliers {
  readonly root = new THREE.Group();
  private veh: THREE.Points;
  private bird: THREE.Points;
  private vx: Float32Array;
  private vy: Float32Array;
  private ox: Float32Array;
  private oy: Float32Array;
  private bx: Float32Array;
  private by: Float32Array;
  private bvx: Float32Array;
  private sx: Float32Array;
  private sy: Float32Array;
  private A: number;
  private nVeh: number;
  private nBird: number;

  constructor(aspect: number, lite: boolean) {
    this.A = aspect;
    const r = rng(77);
    this.nVeh = lite ? 8 : 14;
    this.nBird = lite ? 11 : 20;
    const nv = this.nVeh;
    const nb = this.nBird;

    this.vx = new Float32Array(nv * 3); // x, speed, depth
    this.vy = new Float32Array(nv * 2); // base y (image v), phase
    this.ox = new Float32Array(nv);
    this.oy = new Float32Array(nv);
    for (let i = 0; i < nv; i++) {
      const dir = r() < 0.5 ? -1 : 1;
      this.vx[i * 3] = r() * 1.2 - 0.1;
      this.vx[i * 3 + 1] = dir * (0.008 + r() * 0.02);
      this.vx[i * 3 + 2] = r(); // depth: small and slow far away, bigger near
      this.vy[i * 2] = 0.3 + r() * 0.3;
      this.vy[i * 2 + 1] = r() * 6.28;
    }
    const vGeo = new THREE.BufferGeometry();
    vGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(nv * 3), 3));
    vGeo.setAttribute('aSeed', new THREE.BufferAttribute(Float32Array.from({ length: nv }, () => r() * 6.28), 1));
    vGeo.setAttribute('aDepth', new THREE.BufferAttribute(Float32Array.from({ length: nv }, (_, i) => this.vx[i * 3 + 2]), 1));
    this.veh = new THREE.Points(
      vGeo,
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        depthTest: false,
        blending: THREE.AdditiveBlending,
        uniforms: { uTime: { value: 0 }, uPx: { value: 1 }, uA: { value: 0 } },
        vertexShader: /* glsl */ `
          attribute float aSeed; attribute float aDepth;
          uniform float uPx;
          varying float vSeed; varying float vDepth;
          void main() {
            vSeed = aSeed; vDepth = aDepth;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
            gl_PointSize = (3.0 + aDepth * 5.0) * uPx;
          }`,
        fragmentShader: /* glsl */ `
          uniform float uTime; uniform float uA;
          varying float vSeed; varying float vDepth;
          void main() {
            float d = length(gl_PointCoord - 0.5) * 2.0;
            float glow = smoothstep(1.0, 0.0, d);
            float blink = 0.35 + 0.65 * step(0.0, sin(uTime * 3.2 + vSeed * 5.0));
            vec3 c = mix(vec3(1.0, 0.92, 0.8), vec3(1.0, 0.35, 0.2), step(0.5, fract(vSeed * 3.7)));
            float a = pow(glow, 2.2) * blink * uA;
            gl_FragColor = vec4(c * a, a);
          }`,
      }),
    );
    this.veh.frustumCulled = false;
    this.veh.renderOrder = 5;

    this.bx = new Float32Array(nb);
    this.by = new Float32Array(nb);
    this.bvx = new Float32Array(nb);
    this.sx = new Float32Array(nb);
    this.sy = new Float32Array(nb);
    const flocks = [
      { x: 0.1, y: 0.32, v: 0.03 },
      { x: 0.6, y: 0.22, v: 0.022 },
      { x: 0.9, y: 0.44, v: 0.036 },
    ];
    for (let i = 0; i < nb; i++) {
      const fl = flocks[i % flocks.length];
      this.bx[i] = fl.x + (r() - 0.5) * 0.12;
      this.by[i] = fl.y + (r() - 0.5) * 0.06;
      this.bvx[i] = fl.v * (0.9 + r() * 0.2);
    }
    const bGeo = new THREE.BufferGeometry();
    bGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(nb * 3), 3));
    bGeo.setAttribute('aSeed', new THREE.BufferAttribute(Float32Array.from({ length: nb }, () => r() * 6.28), 1));
    bGeo.setAttribute('aSize', new THREE.BufferAttribute(Float32Array.from({ length: nb }, () => 0.6 + r() * 0.8), 1));
    this.bird = new THREE.Points(
      bGeo,
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        depthTest: false,
        uniforms: { uTime: { value: 0 }, uPx: { value: 1 }, uA: { value: 0 } },
        vertexShader: /* glsl */ `
          attribute float aSeed; attribute float aSize;
          uniform float uPx;
          varying float vSeed;
          void main() {
            vSeed = aSeed;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
            gl_PointSize = (11.0 + aSize * 14.0) * uPx;
          }`,
        fragmentShader: /* glsl */ `
          uniform float uTime; uniform float uA;
          varying float vSeed;
          void main() {
            vec2 q = (gl_PointCoord - 0.5) * 2.0;
            float flap = sin(uTime * 8.0 + vSeed * 4.0);
            // two thin wings that rise and fall
            float wing = abs(q.y + 0.18 - abs(q.x) * (0.55 + 0.45 * flap));
            float body = smoothstep(0.13, 0.0, wing) * smoothstep(1.0, 0.55, abs(q.x));
            gl_FragColor = vec4(vec3(0.07, 0.09, 0.08), body * uA * 0.85);
          }`,
      }),
    );
    this.bird.frustumCulled = false;
    this.bird.renderOrder = 6;
    this.root.add(this.veh, this.bird);
  }

  /** a: vehicle visibility, b: bird visibility; ptr in world units */
  update(t: number, dt: number, px: number, a: number, b: number, ptr?: { x: number; y: number; on: number }) {
    this.veh.visible = a > 0.01;
    this.bird.visible = b > 0.01;
    const A = this.A;
    if (this.veh.visible) {
      const pos = this.veh.geometry.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < this.nVeh; i++) {
        const sp = this.vx[i * 3 + 1] * (0.5 + this.vx[i * 3 + 2]);
        this.vx[i * 3] += sp * dt;
        if (this.vx[i * 3] > 1.15) this.vx[i * 3] = -0.15;
        if (this.vx[i * 3] < -0.15) this.vx[i * 3] = 1.15;
        let x = this.vx[i * 3];
        let y = (1 - (this.vy[i * 2] + Math.sin(t * 0.4 + this.vy[i * 2 + 1]) * 0.012)) / A;
        // curve away from the pointer, then ease back
        if (ptr && ptr.on > 0.01) {
          const dx = x - ptr.x;
          const dy = y - ptr.y;
          const r2 = dx * dx + dy * dy;
          if (r2 < 0.03) {
            const k = (Math.exp(-r2 / 0.006) * ptr.on * 0.4 * dt) / (Math.sqrt(r2) + 1e-4);
            this.ox[i] += dx * k;
            this.oy[i] += dy * k;
          }
        }
        this.ox[i] *= 1 - Math.min(1, dt * 0.9);
        this.oy[i] *= 1 - Math.min(1, dt * 0.9);
        x += this.ox[i];
        y += this.oy[i];
        pos.setXYZ(i, x, y, 0.03);
      }
      pos.needsUpdate = true;
      const m = this.veh.material as THREE.ShaderMaterial;
      m.uniforms.uTime.value = t;
      m.uniforms.uPx.value = px;
      m.uniforms.uA.value = a;
    }
    if (this.bird.visible) {
      const pos = this.bird.geometry.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < this.nBird; i++) {
        this.bx[i] += this.bvx[i] * dt;
        if (this.bx[i] > 1.12) this.bx[i] = -0.12;
        let x = this.bx[i] + this.sx[i];
        let y = (1 - (this.by[i] + Math.sin(t * 0.7 + i) * 0.008)) / A + this.sy[i];
        if (ptr && ptr.on > 0.01) {
          const dx = x - ptr.x;
          const dy = y - ptr.y;
          const r2 = dx * dx + dy * dy;
          if (r2 < 0.04) {
            const k = (Math.exp(-r2 / 0.01) * ptr.on * 0.9 * dt) / (Math.sqrt(r2) + 1e-4);
            this.sx[i] += dx * k;
            this.sy[i] += dy * k;
          }
        }
        this.sx[i] *= 1 - Math.min(1, dt * 0.5);
        this.sy[i] *= 1 - Math.min(1, dt * 0.5);
        x = this.bx[i] + this.sx[i];
        y = (1 - (this.by[i] + Math.sin(t * 0.7 + i) * 0.008)) / A + this.sy[i];
        pos.setXYZ(i, x, y, 0.04);
      }
      pos.needsUpdate = true;
      const m = this.bird.material as THREE.ShaderMaterial;
      m.uniforms.uTime.value = t;
      m.uniforms.uPx.value = px;
      m.uniforms.uA.value = b;
    }
  }
}
