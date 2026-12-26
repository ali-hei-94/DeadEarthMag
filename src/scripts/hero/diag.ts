/*
 * A small log of what the hero did and when (milliseconds since the page started loading). It costs nothing unless it is
 * looked at: open the home page with ?herodiag at the end of the address and a panel shows the log, the state of the
 * 3D layer and the device, with a button that copies it all as text (to send to whoever is fixing the hero).
 */
interface Entry {
  t: number;
  name: string;
  info?: unknown;
}

const entries: Entry[] = [];

export function diag(name: string, info?: unknown) {
  if (entries.length < 400) entries.push({ t: Math.round(performance.now()), name, info });
}

export function diagEntries(): readonly Entry[] {
  return entries;
}

export interface DiagState {
  mode: string;
  gl: string;
  css: boolean;
  nav: string;
  stats: () => Record<string, unknown> | null;
}

/** the name of the graphics chip, so it is clear whether the browser draws with the GPU or in software */
function gpuName(): string {
  try {
    const c = document.createElement('canvas');
    const g = (c.getContext('webgl2') || c.getContext('webgl')) as WebGLRenderingContext | null;
    if (!g) return 'no WebGL';
    const ext = g.getExtension('WEBGL_debug_renderer_info');
    const name = ext ? String(g.getParameter(ext.UNMASKED_RENDERER_WEBGL)) : 'hidden by the browser';
    g.getExtension('WEBGL_lose_context')?.loseContext();
    return name;
  } catch {
    return 'unknown';
  }
}

export function showDiagPanel(state: () => DiagState) {
  const panel = document.createElement('div');
  panel.style.cssText =
    'position:fixed;left:6px;bottom:6px;z-index:99999;max-width:min(94vw,560px);max-height:46vh;overflow:auto;padding:8px 10px;background:rgba(0,0,0,.86);color:#cfe;font:11px/1.35 ui-monospace,Consolas,monospace;border:1px solid #4a8;border-radius:6px;white-space:pre-wrap;direction:ltr;text-align:left';
  const pre = document.createElement('div');
  const copy = document.createElement('button');
  copy.textContent = 'Copy report (it is also sent by itself)';
  copy.style.cssText = 'margin:0 0 6px;padding:4px 8px;font:inherit;background:#143;color:#cfe;border:1px solid #4a8;border-radius:4px;cursor:pointer';
  panel.append(copy, pre);
  document.body.append(panel);

  const nav = navigator as Navigator & { deviceMemory?: number; connection?: { effectiveType?: string; downlink?: number; rtt?: number } };
  const env = {
    page: location.href,
    ua: navigator.userAgent,
    screen: `${innerWidth}x${innerHeight} @${devicePixelRatio}`,
    cores: navigator.hardwareConcurrency,
    memoryGB: nav.deviceMemory ?? 'n/a',
    network: nav.connection ? `${nav.connection.effectiveType} ${nav.connection.downlink}Mbit/s rtt ${nav.connection.rtt}ms` : 'n/a',
    gpu: gpuName(),
    webcodecs: typeof VideoDecoder !== 'undefined',
    reducedMotion: matchMedia('(prefers-reduced-motion: reduce)').matches,
  };

  let frames = 0;
  let fps = 0;
  let since = performance.now();
  const count = () => {
    frames++;
    requestAnimationFrame(count);
  };
  requestAnimationFrame(count);

  const report = () => {
    const s = state();
    return JSON.stringify({ env, live: { ...s, stats: s.stats(), fps, loadedAt: Math.round(performance.now()) }, events: entries }, (_k, v) => (typeof v === 'function' ? undefined : v), 1);
  };
  const paint = () => {
    const now = performance.now();
    fps = Math.round((frames * 1000) / (now - since));
    frames = 0;
    since = now;
    const s = state();
    const st = s.stats();
    pre.textContent =
      `HERO DIAG  fps ${fps}  mode ${s.mode}  3D ${s.gl}  plain-pictures ${s.css}  move ${s.nav}\n` +
      `gpu: ${env.gpu}\nscreen ${env.screen}  cores ${env.cores}  net ${env.network}\n` +
      (st ? `ready: ${(st.ready as string[]).join(' ')}  dpr ${st.dpr}\n` : '') +
      entries.slice(-14).map((e) => `${(e.t / 1000).toFixed(1)}s ${e.name}${e.info === undefined ? '' : ' ' + JSON.stringify(e.info)}`).join('\n');
  };
  copy.addEventListener('click', () => {
    const text = report();
    (navigator.clipboard?.writeText(text) ?? Promise.reject()).then(
      () => (copy.textContent = 'Copied. Paste it in the chat.'),
      () => {
        pre.textContent = text;
        copy.textContent = 'Select all of this text and copy it';
      },
    );
  });
  // in this mode (and only in it) the report is also sent to the site's own server, so nobody has to copy it
  let sentCount = -1;
  const send = () => {
    if (entries.length === sentCount) return;
    sentCount = entries.length;
    void fetch('/api/hero-report.php', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: report(), keepalive: true }).catch(() => undefined);
  };
  setInterval(send, 6000);
  addEventListener('visibilitychange', () => document.hidden && send());
  setInterval(paint, 700);
  paint();
}
