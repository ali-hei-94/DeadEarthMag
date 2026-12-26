/*
 * The space above the curve in the footer.
 *  - Fine soft stars that breathe, drawn like the stars around the Earth in the last scene of the hero
 *    (StarField in hero/webgl/orbit.ts). They do not move.
 *  - On the home page only: shooting stars in the look of ff.io: a white core with a warm orange glow and a hair-thin tail, fading in
 *    and out. They fall toward the Earth at exactly 45 degrees, down-left or down-right, at random times.
 * Runs only while the footer is on screen.
 */

const STAR = [240, 245, 255];

/** a soft round point: smoothstep(1, 0, d), like the hero's star sprite */
function dotSprite() {
  const c = document.createElement('canvas');
  c.width = c.height = 32;
  const g = c.getContext('2d')!;
  const grd = g.createRadialGradient(16, 16, 0, 16, 16, 16);
  for (const [o, a] of [[0, 1], [0.25, 0.84], [0.5, 0.5], [0.75, 0.16], [1, 0]]) grd.addColorStop(o, `rgba(${STAR},${a})`);
  g.fillStyle = grd;
  g.fillRect(0, 0, 32, 32);
  return c;
}

/**
 * The comet picture of ff.io (white core r 3, orange glow r 5 blurred by 6.5, tail 0.5 wide that fades
 * out), square so that the tail runs at 45 degrees. `right` mirrors it for the comets that fall to the right.
 */
function cometImage(right: boolean) {
  const hx = right ? 183 : 18;
  const tx = right ? 11 : 190;
  const fx = right ? 165 : 0;
  const svg =
    `<svg xmlns='http://www.w3.org/2000/svg' width='201' height='201' fill='none'>` +
    `<g filter='url(#a)'><circle cx='${hx}' cy='183' r='4.989' fill='#e89d67'/></g>` +
    `<circle cx='${hx}' cy='183' r='2.993' fill='#fff'/>` +
    `<path stroke='url(#b)' stroke-linecap='round' stroke-width='.5' d='M${tx} 11 ${hx} 183'/>` +
    `<defs><linearGradient id='b' x1='${hx}' x2='${tx}' y1='183' y2='11' gradientUnits='userSpaceOnUse'>` +
    `<stop stop-color='#fff'/><stop offset='1' stop-color='#fff' stop-opacity='0'/></linearGradient>` +
    `<filter id='a' width='36' height='36' x='${fx}' y='165' color-interpolation-filters='sRGB' filterUnits='userSpaceOnUse'>` +
    `<feFlood flood-opacity='0' result='f'/><feBlend in='SourceGraphic' in2='f'/><feGaussianBlur stdDeviation='6.5'/></filter></defs></svg>`;
  return `url("data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}")`;
}

interface Star {
  x: number;
  y: number;
  sz: number; // 0..1, mostly small
  ph: number;
}

export function startFooterSpace(canvas: HTMLCanvasElement) {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const dot = dotSprite();
  const BRIGHT = 0.55;

  let seed = 20260;
  const rnd = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };

  let stars: Star[] = [];
  let w = 0;
  let h = 0;
  let dpr = 1;
  const build = () => {
    seed = 20260;
    stars = [];
    const count = Math.round(Math.min(160, Math.max(40, (w * h) / 5200)));
    for (let i = 0; i < count; i++) {
      stars.push({ x: rnd(), y: rnd(), sz: Math.pow(rnd(), 3.2), ph: rnd() * 6.28 });
    }
  };

  /*
   * ---- shooting stars ----
   * The look and the move are ff.io's (see cometImage and the keyframes); the timing is not: each comet waits
   * a random 1.5 to 8.5 seconds, then starts on a new random path (random side, random size, and down-left or
   * down-right, usually the opposite of the last one), and takes 2 to 3.5 seconds. Two never move in step.
   */
  const host = canvas.parentElement!;
  interface Comet {
    el: HTMLElement;
    right: boolean;
    timer: number;
  }
  const comets: Comet[] = [];
  let lastRight = Math.random() < 0.5;
  let visible = false;
  let lastLaunch = 0;
  /** the Earth's curve (footer.css, .site-footer__horizon::after: 240vw wide, top clamp(1.5rem, 4vw, 3rem)) */
  const earth = () => {
    const R = 1.2 * innerWidth;
    const top = Math.min(48, Math.max(24, 0.04 * innerWidth));
    return { cx: w / 2, cy: top + R, R };
  };
  const curveY = (x: number) => {
    const { cx, cy, R } = earth();
    const dx = Math.min(R - 1, Math.abs(x - cx));
    return cy - Math.sqrt(R * R - dx * dx);
  };
  /** a new random path whose end is behind the curve (the move ends 1.2 sizes down and across) */
  const place = (c: Comet) => {
    c.right = Math.random() < 0.7 ? !lastRight : lastRight;
    lastRight = c.right;
    // the sky is only tall enough at the two sides of the curve, so that is where they come down
    const side = Math.random() < 0.5 ? -1 : 1;
    const hitX = w / 2 + side * w * (0.27 + Math.random() * 0.23);
    const hitY = curveY(hitX);
    // as big as ff.io's (70 to 150 px) where there is room; the bright middle of the move has to be inside the footer
    const S = Math.max(36, Math.min((hitY - 20) / 0.8, (w < 700 ? 56 : 66) + Math.random() * (w < 700 ? 34 : 84)));
    c.el.style.width = c.el.style.height = S + 'px';
    c.el.style.left = (c.right ? hitX - 2.11 * S : hitX + 1.11 * S) + 'px';
    c.el.style.top = hitY + 0.8 * S - 2.11 * S + 'px';
    c.el.style.backgroundImage = cometImage(c.right);
  };
  const spawn = (c: Comet) => {
    if (!visible) {
      c.timer = window.setTimeout(() => spawn(c), 1500); // nothing happens while the footer is off screen
      return;
    }
    if (performance.now() - lastLaunch < 1500) {
      c.timer = window.setTimeout(() => spawn(c), 600 + Math.random() * 1800); // never two at the same moment
      return;
    }
    lastLaunch = performance.now();
    place(c);
    const dir = c.right ? 1 : -1;
    const at = (x: number, y: number, o: number) => ({ opacity: o, transform: `translate3d(${dir * x}%, ${y}%, 0)` });
    const move = c.el.animate([at(-200, -200, 0), at(-40, -40, 1), at(120, 120, 0)], { duration: 2000 + Math.random() * 1500, easing: 'linear' });
    move.onfinish = () => {
      c.timer = window.setTimeout(() => spawn(c), 1500 + Math.random() * 7000);
    };
  };
  // only the home page has them: there the footer is the end of the last scene; on the other pages the sky stays quiet
  if (!reduced && document.querySelector('[data-hero]')) {
    for (let i = 0; i < 4; i++) {
      const el = document.createElement('i');
      el.className = 'fs-comet';
      host.prepend(el);
      const c: Comet = { el, right: false, timer: 0 };
      comets.push(c);
      c.timer = window.setTimeout(() => spawn(c), 500 + Math.random() * 7000);
    }
  }

  const size = () => {
    dpr = Math.min(devicePixelRatio || 1, 2);
    w = canvas.clientWidth;
    h = canvas.clientHeight;
    canvas.width = Math.max(1, Math.round(w * dpr));
    canvas.height = Math.max(1, Math.round(h * dpr));
    build();
  };

  const draw = (t: number) => {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    ctx.globalCompositeOperation = 'lighter';
    for (const s of stars) {
      const tw = 0.7 + 0.3 * Math.sin(t * (0.6 + s.sz * 1.4) + s.ph);
      const d = 1.2 + s.sz * 2.2;
      ctx.globalAlpha = Math.min(1, (0.18 + 0.82 * s.sz) * tw * BRIGHT);
      ctx.drawImage(dot, s.x * w - d / 2, s.y * h - d / 2, d, d);
    }
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
  };

  size();
  draw(0);
  if (reduced) return;

  let raf = 0;
  const loop = (now: number) => {
    raf = visible ? requestAnimationFrame(loop) : 0;
    draw(now / 1000);
  };
  new IntersectionObserver(([e]) => {
    visible = e.isIntersecting;
    if (visible && !raf) raf = requestAnimationFrame(loop);
  }).observe(canvas);
  new ResizeObserver(() => {
    size();
    draw(performance.now() / 1000);
  }).observe(canvas);
}
