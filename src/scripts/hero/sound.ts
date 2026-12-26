/*
 * The sound of the hero, made live with the Web Audio API: no audio files to download, license or keep in step with the
 * pictures. Every sound is built from oscillators and filtered noise.
 *
 *   - a bed for each of the six scenes (a scorched planet, smoke, a city, a green city, clean air, a living Earth) that
 *     the next one melts into while the camera moves;
 *   - a swell for each of the five moves between the scenes, and a soft landing on the scene it arrives at;
 *   - a key click for every letter that is typed.
 *
 * Everything is in one key, A: A minor for the dark scenes and A major for the bright ones (same tonic, so the story
 * "turns on the light" without changing key). Pitched sounds use only notes of A (A 55 / 110 / 220 / 440 / 880 Hz, E,
 * C, C#, B); the birds sing the notes of an A pentatonic scale; even the clicks of the typing are tuned to A.
 *
 * Browsers only let a page make sound after the visitor has clicked, touched or pressed a key on it (scrolling with a wheel
 * does not count), so the sound starts at the first such gesture, and the button in the corner of the hero says so until then.
 * The choice (on / off) is kept in this browser. Replace any of these with a recorded file later by changing only this file.
 */

const KEY = 'de-hero-sound';
/** the whole mix: everything below is balanced against this one number */
const MASTER = 0.55;
/** the level of the scene beds, and what they give way to while letters are typed */
const BED = 0.55;
const BED_DUCKED = 0.3;

type Bed = { stop(): void };

const rand = (a: number, b: number) => a + Math.random() * (b - a);
const pick = <T,>(list: T[]): T => list[Math.floor(Math.random() * list.length)];

export interface HeroSound {
  /** the scene the page now rests on (or is about to): its bed fades in, the old one fades out */
  scene(i: number): void;
  /** a move between two scenes starts and lasts `dur` seconds */
  move(from: number, to: number, dur: number): void;
  /** the move is over and the page rests on scene i */
  arrive(i: number): void;
  /** one letter was typed */
  tick(kind: 'head' | 'sub', ch: string, n: number): void;
  /** false while the hero is out of sight (the footer is on screen): the sound fades away */
  setActive(on: boolean): void;
  /** the button in the corner of the hero */
  bind(button: HTMLButtonElement): void;
  /** for ?herodebug */
  debug(): Record<string, unknown>;
}

export function createHeroSound(): HeroSound | null {
  const AC: typeof AudioContext | undefined = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AC) return null;

  let want = true; // the visitor's choice
  try {
    want = localStorage.getItem(KEY) !== 'off';
  } catch {
    /* private window: on, for this visit */
  }
  const save = () => {
    try {
      localStorage.setItem(KEY, want ? 'on' : 'off');
    } catch {
      /* not kept */
    }
  };

  let ctx: AudioContext | null = null;
  let master: GainNode;
  let bedBus: GainNode;
  let fxBus: GainNode;
  let analyser: AnalyserNode;
  let noise: AudioBuffer; // white
  let brown: AudioBuffer;
  let bed: { i: number; bus: GainNode; bed: Bed } | null = null;
  let wantScene = 0;
  let active = true;
  let button: HTMLButtonElement | null = null;

  const running = () => !!ctx && ctx.state === 'running';
  const audible = () => want && running() && active;

  /* ---------------------------------------------------------------- building blocks */

  const makeBuffers = (c: AudioContext) => {
    const len = c.sampleRate * 3;
    noise = c.createBuffer(1, len, c.sampleRate);
    brown = c.createBuffer(1, len, c.sampleRate);
    const w = noise.getChannelData(0);
    const b = brown.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) {
      const white = Math.random() * 2 - 1;
      w[i] = white;
      last = (last + 0.02 * white) / 1.02;
      b[i] = last * 3.5;
    }
    // make the loops seamless: the last 0.1 s fade into the first
    const x = Math.floor(c.sampleRate * 0.1);
    for (const d of [w, b]) for (let i = 0; i < x; i++) d[len - x + i] = d[len - x + i] * (1 - i / x) + d[i] * (i / x);
  };

  const loopSource = (buf: AudioBuffer, rate = 1) => {
    const s = ctx!.createBufferSource();
    s.buffer = buf;
    s.loop = true;
    s.playbackRate.value = rate;
    s.start(0, Math.random() * 2);
    return s;
  };

  const gain = (v: number) => {
    const g = ctx!.createGain();
    g.gain.value = v;
    return g;
  };

  const filter = (type: BiquadFilterType, f: number, q = 0.7) => {
    const b = ctx!.createBiquadFilter();
    b.type = type;
    b.frequency.value = f;
    b.Q.value = q;
    return b;
  };

  const osc = (type: OscillatorType, f: number, detune = 0) => {
    const o = ctx!.createOscillator();
    o.type = type;
    o.frequency.value = f;
    o.detune.value = detune;
    o.start();
    return o;
  };

  /** a slow wobble on a parameter: param = its value + depth * sin(rate) */
  const lfo = (param: AudioParam, rate: number, depth: number) => {
    const o = ctx!.createOscillator();
    o.frequency.value = rate;
    const g = gain(depth);
    o.connect(g).connect(param);
    o.start();
    return o;
  };

  /** collects everything a bed makes, so stopping it cleans all of it up */
  const kit = () => {
    const nodes: (AudioScheduledSourceNode | AudioNode)[] = [];
    const timers: number[] = [];
    return {
      keep<T extends AudioNode>(n: T): T {
        nodes.push(n);
        return n;
      },
      every(fn: () => void, min: number, max: number) {
        const loop = () => {
          fn();
          timers.push(window.setTimeout(loop, rand(min, max) * 1000));
        };
        timers.push(window.setTimeout(loop, rand(min, max) * 600));
      },
      stop() {
        timers.forEach((t) => clearTimeout(t));
        for (const n of nodes) {
          try {
            (n as AudioScheduledSourceNode).stop?.();
          } catch {
            /* already stopped */
          }
          try {
            n.disconnect();
          } catch {
            /* already gone */
          }
        }
      },
    };
  };

  /** one short envelope on a gain: attack, then an exponential decay */
  const pluck = (g: GainNode, t: number, peak: number, attack: number, decay: number) => {
    g.gain.cancelScheduledValues(t);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay);
  };

  /** a short burst of filtered noise (a crackle, a click) */
  const burst = (out: AudioNode, at: number, dur: number, f: number, q: number, peak: number, type: BiquadFilterType = 'bandpass') => {
    const s = ctx!.createBufferSource();
    s.buffer = noise;
    const fl = filter(type, f, q);
    const g = gain(0);
    s.connect(fl).connect(g).connect(out);
    pluck(g, at, peak, Math.min(0.003, dur / 3), dur);
    s.start(at, Math.random() * 2, dur + 0.05);
    s.stop(at + dur + 0.08);
  };

  /** a tone with a soft bell-like decay */
  const bell = (out: AudioNode, at: number, f: number, peak: number, decay: number, type: OscillatorType = 'sine') => {
    const o = ctx!.createOscillator();
    o.type = type;
    o.frequency.value = f;
    const g = gain(0);
    o.connect(g).connect(out);
    pluck(g, at, peak, 0.012, decay);
    o.start(at);
    o.stop(at + decay + 0.1);
  };

  /** a bird: a few quick rising or falling whistles */
  const chirp = (out: AudioNode, level: number) => {
    const t = ctx!.currentTime + 0.02;
    const base = pick([2217, 2637, 2960, 3520, 3951]); // C#7 E7 F#7 A7 B7: A major pentatonic
    const n = pick([1, 2, 3, 3, 4]);
    const up = Math.random() < 0.6;
    for (let k = 0; k < n; k++) {
      const at = t + k * rand(0.085, 0.14);
      const o = ctx!.createOscillator();
      o.type = 'sine';
      const f0 = base * (up ? 0.82 : 1.15) * (1 + k * 0.02);
      o.frequency.setValueAtTime(f0, at);
      o.frequency.exponentialRampToValueAtTime(f0 * (up ? 1.45 : 0.7), at + 0.07);
      const g = gain(0);
      const pan = ctx!.createStereoPanner();
      pan.pan.value = rand(-0.8, 0.8);
      o.connect(g).connect(pan).connect(out);
      pluck(g, at, level, 0.012, 0.06);
      o.start(at);
      o.stop(at + 0.11);
    }
  };

  /** a heavy, dull beat (a press, an engine stroke): a sine that falls an octave, with a puff of low noise */
  const thump = (out: AudioNode, at: number, level: number, f = 110) => {
    const o = ctx!.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(f, at);
    o.frequency.exponentialRampToValueAtTime(f / 2, at + 0.2);
    const g = gain(0);
    o.connect(g).connect(out);
    pluck(g, at, level, 0.004, 0.22);
    o.start(at);
    o.stop(at + 0.3);
    burst(out, at, 0.08, 280, 0.8, level * 0.5, 'lowpass');
  };

  /** a short flat tone (a warning beep) */
  const beep = (out: AudioNode, at: number, f: number, level: number, dur: number) => {
    const o = ctx!.createOscillator();
    o.type = 'square';
    o.frequency.value = f;
    const g = gain(0);
    g.gain.setValueAtTime(0.0001, at);
    g.gain.linearRampToValueAtTime(level, at + 0.01);
    g.gain.setValueAtTime(level, at + dur);
    g.gain.linearRampToValueAtTime(0.0001, at + dur + 0.015);
    o.connect(g).connect(out);
    o.start(at);
    o.stop(at + dur + 0.03);
  };

  /** a vehicle going past: the noise of its engine and tyres rising and falling */
  const pass = (out: AudioNode, level: number, dur: number) => {
    const t = ctx!.currentTime;
    const s = ctx!.createBufferSource();
    s.buffer = noise;
    const f = filter('bandpass', 300, 1.2);
    f.frequency.setValueAtTime(260, t);
    f.frequency.linearRampToValueAtTime(rand(700, 1100), t + dur * 0.45);
    f.frequency.linearRampToValueAtTime(240, t + dur);
    const g = gain(0);
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(level, t + dur * 0.45);
    g.gain.linearRampToValueAtTime(0, t + dur);
    s.connect(f).connect(g).connect(out);
    s.start(t, Math.random() * 2, dur + 0.2);
    s.stop(t + dur + 0.2);
  };

  /* ---------------------------------------------------------------- the six beds */

  const BEDS: ((out: AudioNode) => Bed)[] = [
    // 0 - the dead Earth: a deep, uneasy drone, a slow rumble, the crackle of lava
    (out) => {
      const k = kit();
      const lp = k.keep(filter('lowpass', 150, 0.6));
      const d1 = k.keep(osc('sawtooth', 55));
      const d2 = k.keep(osc('sawtooth', 55, 7));
      const sub = k.keep(osc('sine', 27.5));
      const dg = k.keep(gain(0.22));
      d1.connect(lp);
      d2.connect(lp);
      lp.connect(dg).connect(out);
      const sg = k.keep(gain(0.3));
      sub.connect(sg).connect(out);
      const rum = k.keep(loopSource(brown));
      const rl = k.keep(filter('lowpass', 110));
      const rg = k.keep(gain(0.5));
      rum.connect(rl).connect(rg).connect(out);
      k.keep(lfo(rg.gain, 0.07, 0.18));
      // two thin notes far away, a minor third apart (A and C): something watching from the dark
      const w1 = k.keep(osc('sine', 220));
      const w2 = k.keep(osc('sine', 261.6));
      const wg = k.keep(gain(0.018));
      w1.connect(wg);
      w2.connect(wg);
      wg.connect(out);
      k.keep(lfo(wg.gain, 0.05, 0.012));
      k.every(
        () => {
          const t = ctx!.currentTime;
          const n = pick([1, 1, 2, 3]);
          for (let j = 0; j < n; j++) burst(out, t + j * rand(0.02, 0.07), rand(0.006, 0.03), rand(1400, 5200), rand(0.8, 2), rand(0.05, 0.16));
        },
        0.18,
        1.1,
      );
      return k;
    },
    // 1 - the smoke seen from above: the far-off work of a city (an engine, a heavy rhythm, traffic), no wind
    (out) => {
      const k = kit();
      const lp = k.keep(filter('lowpass', 280, 0.8));
      k.keep(lfo(lp.frequency, 0.13, 70));
      const s1 = k.keep(osc('sawtooth', 55));
      const s2 = k.keep(osc('sawtooth', 55.3, 8));
      const g = k.keep(gain(0.2));
      s1.connect(lp);
      s2.connect(lp);
      lp.connect(g).connect(out);
      // far-off traffic: a low, steady roar
      const tr = k.keep(loopSource(brown, 0.9));
      const tl = k.keep(filter('lowpass', 360, 0.5));
      const tg = k.keep(gain(0.15));
      tr.connect(tl).connect(tg).connect(out);
      k.keep(lfo(tg.gain, 0.08, 0.02));
      const h1 = k.keep(osc('sine', 110));
      const h2 = k.keep(osc('sine', 165));
      const hg = k.keep(gain(0.035));
      h1.connect(hg);
      h2.connect(hg);
      hg.connect(out);
      // a heavy, steady rhythm, like a press or a big engine somewhere in the haze
      k.every(() => thump(out, ctx!.currentTime + 0.01, 0.1), 0.5, 0.58);
      // vehicles passing, far away
      k.every(() => pass(out, rand(0.008, 0.016), rand(2, 3)), 3, 8);
      // a little noise: a fine hiss of dust and ash, and now and then a dry crackle
      const ash = k.keep(loopSource(noise, 1.1));
      const ahp = k.keep(filter('highpass', 1800, 0.5));
      const abp = k.keep(filter('lowpass', 7000, 0.4));
      const ag = k.keep(gain(0.012));
      ash.connect(ahp).connect(abp).connect(ag).connect(out);
      k.keep(lfo(ag.gain, 0.17, 0.005));
      k.every(
        () => {
          const t = ctx!.currentTime;
          const n = pick([1, 2, 2, 3]);
          for (let j = 0; j < n; j++) burst(out, t + j * rand(0.02, 0.09), rand(0.004, 0.02), rand(2200, 6000), rand(0.8, 1.6), rand(0.02, 0.055));
        },
        0.35,
        1.8,
      );
      return k;
    },
    // 2 - the dirty city: traffic and machines, with the small electronic sounds of a technological city; no wind
    (out) => {
      const k = kit();
      const tr = k.keep(loopSource(brown, 0.9));
      const lp = k.keep(filter('lowpass', 480, 0.5));
      const tg = k.keep(gain(0.12));
      tr.connect(lp).connect(tg).connect(out);
      k.keep(lfo(tg.gain, 0.11, 0.02));
      const hum = k.keep(osc('sawtooth', 55));
      const hl = k.keep(filter('lowpass', 160));
      const hmg = k.keep(gain(0.1));
      hum.connect(hl).connect(hmg).connect(out);
      // a little grit: a fine hiss and a dry crackle, kept low so it never sounds like wind
      const hiss = k.keep(loopSource(noise));
      const hp = k.keep(filter('bandpass', 2600, 0.5));
      const hg = k.keep(gain(0.012));
      hiss.connect(hp).connect(hg).connect(out);
      k.keep(lfo(hg.gain, 0.2, 0.005));
      k.every(
        () => {
          const t = ctx!.currentTime;
          const n = pick([1, 2, 3]);
          for (let j = 0; j < n; j++) burst(out, t + j * rand(0.02, 0.1), rand(0.005, 0.03), rand(900, 4200), rand(0.7, 1.5), rand(0.025, 0.06));
        },
        0.3,
        1.5,
      );
      // machines: a steady mechanical beat
      k.every(() => thump(out, ctx!.currentTime + 0.01, 0.09, 82.4), 0.85, 1.05);
      // cars passing, close and far
      k.every(() => pass(out, rand(0.014, 0.026), rand(1.8, 2.6)), 2, 5);
      k.every(
        () => {
          // a car horn from somewhere far off
          const t = ctx!.currentTime + 0.02;
          const f = pick([220, 329.6, 440]);
          const far = ctx!.createBiquadFilter();
          far.type = 'lowpass';
          far.frequency.value = 900;
          far.connect(out);
          const dur = rand(0.22, 0.5);
          for (const r of [1, 1.189]) bell(far, t, f * r, 0.018, dur, 'triangle'); // A and the C above it
          window.setTimeout(() => far.disconnect(), (dur + 0.5) * 1000);
        },
        3,
        9,
      );
      // a truck reversing: a row of beeps on A
      k.every(
        () => {
          const t = ctx!.currentTime + 0.02;
          const far = ctx!.createBiquadFilter();
          far.type = 'lowpass';
          far.frequency.value = 2400;
          far.connect(out);
          const n = pick([3, 4, 5]);
          for (let j = 0; j < n; j++) beep(far, t + j * 0.36, 880, 0.011, 0.17);
          window.setTimeout(() => far.disconnect(), (n * 0.36 + 0.6) * 1000);
        },
        7,
        14,
      );
      // an electric motor spinning up: a thin whine rising an octave (A3 to A4)
      k.every(
        () => {
          const t = ctx!.currentTime + 0.02;
          const o = ctx!.createOscillator();
          o.type = 'sawtooth';
          o.frequency.setValueAtTime(220, t);
          o.frequency.exponentialRampToValueAtTime(440, t + 1.2);
          const f = filter('lowpass', 1400, 0.6);
          const g = gain(0);
          o.connect(f).connect(g).connect(out);
          g.gain.setValueAtTime(0.0001, t);
          g.gain.linearRampToValueAtTime(0.012, t + 0.5);
          g.gain.linearRampToValueAtTime(0.0001, t + 1.4);
          o.start(t);
          o.stop(t + 1.5);
        },
        5,
        11,
      );
      // the electronic layer: a pulsing synth bass on A, a running pattern of blips, data chatter, glitches and pings
      const sb = k.keep(osc('square', 55));
      const sbl = k.keep(filter('lowpass', 240, 0.8));
      const sbg = k.keep(gain(0.026));
      sb.connect(sbl).connect(sbg).connect(out);
      k.keep(lfo(sbg.gain, 1.9, 0.024));
      k.keep(lfo(sbl.frequency, 0.12, 110));
      const notes = [440, 523.3, 587.3, 659.3, 784, 880, 1046.5, 1174.7, 1318.5, 1568, 1760]; // A minor pentatonic
      // blips: steady, a few at a time
      k.every(
        () => {
          const t = ctx!.currentTime + 0.02;
          const n = pick([2, 3, 4, 6]);
          const step = pick([0.125, 0.25]);
          for (let j = 0; j < n; j++) bell(out, t + j * step, pick(notes), 0.014, 0.12, 'square');
        },
        0.7,
        2,
      );
      // data chatter: a fast row of tiny ticks that jumps about
      k.every(
        () => {
          const t = ctx!.currentTime + 0.02;
          const n = pick([8, 12, 16]);
          for (let j = 0; j < n; j++) bell(out, t + j * 0.045, pick(notes.slice(4)), 0.008, 0.05, 'square');
        },
        2.5,
        6,
      );
      // digital glitches: short bursts of hard clicks
      k.every(
        () => {
          const t = ctx!.currentTime + 0.01;
          const n = pick([3, 5, 7]);
          for (let j = 0; j < n; j++) burst(out, t + j * rand(0.012, 0.04), 0.003, rand(3500, 8000), rand(2, 5), rand(0.05, 0.1), 'bandpass');
        },
        2,
        5,
      );
      // a sonar-like ping on A, with a long tail
      k.every(() => bell(out, ctx!.currentTime + 0.02, pick([880, 1760]), 0.016, 1.4), 4, 9);
      return k;
    },
    // 3 - the green city: soft, almost still air, a little water, and birds; a warm chord
    (out) => {
      const k = kit();
      const air = k.keep(loopSource(brown, 0.8));
      const al = k.keep(filter('lowpass', 420, 0.4));
      const ag = k.keep(gain(0.1));
      air.connect(al).connect(ag).connect(out);
      k.keep(lfo(ag.gain, 0.05, 0.04));
      // the canal: only just there
      const wat = k.keep(loopSource(noise, 1.3));
      const wb = k.keep(filter('bandpass', 1500, 1.4));
      const wag = k.keep(gain(0.0022));
      wat.connect(wb).connect(wag).connect(out);
      k.keep(lfo(wag.gain, 6.5, 0.001));
      k.keep(lfo(wb.frequency, 0.4, 300));
      const lp = k.keep(filter('lowpass', 900, 0.4));
      const pg = k.keep(gain(0.05));
      lp.connect(pg).connect(out);
      for (const [f, d] of [[110, -4], [164.8, 3], [220, -2], [277.2, 5]] as const) {
        const o = k.keep(osc('triangle', f, d));
        o.connect(lp);
      }
      k.keep(lfo(lp.frequency, 0.05, 200));
      k.every(() => chirp(out, rand(0.07, 0.11)), 0.5, 1.7);
      return k;
    },
    // 4 - the green city seen from above: clean air, high and open; a very soft wind that comes and goes
    (out) => {
      const k = kit();
      const air = k.keep(loopSource(noise, 0.8));
      const bp = k.keep(filter('bandpass', 420, 0.5));
      const ag = k.keep(gain(0.004));
      air.connect(bp).connect(ag).connect(out);
      // the gusts: each one rises and falls on its own time, to a level of its own (never a regular swell)
      const gust = () => {
        const t = ctx!.currentTime;
        ag.gain.cancelScheduledValues(t);
        ag.gain.setTargetAtTime(pick([0.004, 0.02, 0.05, 0.085, 0.11]), t, rand(1.1, 2.6));
        bp.frequency.cancelScheduledValues(t);
        bp.frequency.setTargetAtTime(rand(260, 720), t, rand(1.5, 3));
      };
      gust();
      k.every(gust, 3.2, 8);
      const lp = k.keep(filter('lowpass', 1000, 0.4));
      const pg = k.keep(gain(0.07));
      lp.connect(pg).connect(out);
      for (const [f, d] of [[110, 3], [164.8, -3], [246.9, 4], [329.6, -4]] as const) {
        const o = k.keep(osc('triangle', f, d));
        o.connect(lp);
      }
      k.keep(lfo(lp.frequency, 0.04, 260));
      k.every(() => bell(out, ctx!.currentTime + 0.02, pick([880, 1108.7, 1318.5, 1760]), 0.016, 2.8), 3, 7);
      return k;
    },
    // 5 - the living Earth: a warm, wide pad, a deep sub, a shimmer
    (out) => {
      const k = kit();
      const lp = k.keep(filter('lowpass', 1200, 0.5));
      k.keep(lfo(lp.frequency, 0.035, 320));
      const pg = k.keep(gain(0.075));
      lp.connect(pg).connect(out);
      for (const [f, d, t] of [[110, -5, 'sine'], [164.8, 4, 'triangle'], [220, -3, 'triangle'], [277.2, 5, 'sine'], [329.6, -4, 'sine']] as const) {
        const o = k.keep(osc(t, f, d));
        o.connect(lp);
      }
      const sub = k.keep(osc('sine', 55));
      const sg = k.keep(gain(0.2));
      sub.connect(sg).connect(out);
      k.keep(lfo(sg.gain, 0.05, 0.06));
      const sh1 = k.keep(osc('sine', 1760));
      const sh2 = k.keep(osc('sine', 2217.5));
      const shg = k.keep(gain(0.006));
      sh1.connect(shg);
      sh2.connect(shg);
      shg.connect(out);
      k.keep(lfo(shg.gain, 0.11, 0.005));
      const wind = k.keep(loopSource(brown, 0.8));
      const wl = k.keep(filter('lowpass', 260));
      const wg = k.keep(gain(0.35));
      wind.connect(wl).connect(wg).connect(out);
      k.keep(lfo(wg.gain, 0.04, 0.1));
      k.every(() => bell(out, ctx!.currentTime + 0.02, pick([880, 1108.7, 1318.5, 1760]), 0.016, 2.8), 2.5, 6);
      return k;
    },
  ];

  /* ---------------------------------------------------------------- the engine */

  const start = () => {
    if (ctx) return;
    ctx = new AC();
    makeBuffers(ctx);
    master = ctx.createGain();
    master.gain.value = 0;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -18;
    comp.knee.value = 24;
    comp.ratio.value = 4;
    comp.attack.value = 0.01;
    comp.release.value = 0.3;
    analyser = ctx.createAnalyser();
    analyser.fftSize = 1024;
    master.connect(comp).connect(analyser).connect(ctx.destination);
    bedBus = ctx.createGain();
    bedBus.gain.value = BED;
    bedBus.connect(master);
    fxBus = ctx.createGain();
    fxBus.gain.value = 0.95;
    fxBus.connect(master);
    ctx.addEventListener('statechange', refresh);
  };

  /** brings the loudness and the bed in line with the choice, the unlock state and the visibility of the hero */
  function refresh() {
    paintButton();
    if (!ctx) return;
    const on = audible();
    const t = ctx.currentTime;
    master.gain.cancelScheduledValues(t);
    master.gain.setTargetAtTime(on ? MASTER : 0, t, on ? 0.25 : 0.2);
    if (on) setBed(wantScene);
    else if (bed && !want) {
      // switched off: the bed is let go after it has faded
      const old = bed;
      bed = null;
      window.setTimeout(() => old.bed.stop(), 700);
    }
  }

  function setBed(i: number) {
    if (!ctx || !running()) return;
    if (bed && bed.i === i) return;
    const t = ctx.currentTime;
    const old = bed;
    if (old) {
      old.bus.gain.cancelScheduledValues(t);
      old.bus.gain.setValueAtTime(old.bus.gain.value, t);
      old.bus.gain.linearRampToValueAtTime(0, t + 2.2);
      window.setTimeout(() => {
        old.bed.stop();
        old.bus.disconnect();
      }, 2500);
    }
    const bus = ctx.createGain();
    bus.gain.value = 0;
    bus.connect(bedBus);
    const made = BEDS[i](bus);
    bus.gain.setValueAtTime(0, t);
    bus.gain.linearRampToValueAtTime(1, t + 2.2);
    bed = { i, bus, bed: made };
  }

  /** a gesture of the visitor: now the browser lets the page make sound */
  const unlock = () => {
    if (!want) return;
    start();
    if (ctx!.state !== 'running') void ctx!.resume().then(refresh, () => undefined);
    refresh();
  };

  // wheel and touchstart do not count as a click for the browser, but a browser that has learned to trust the site lets them through
  const gestures = ['pointerdown', 'keydown', 'touchend', 'click', 'wheel', 'touchstart'] as const;
  let lastTry = 0;
  const onGesture = (e: Event) => {
    if ((e.target as HTMLElement | null)?.closest?.('.hero__sound')) return; // the button decides for itself
    if (e.type === 'wheel' || e.type === 'touchstart') {
      if (performance.now() - lastTry < 1000) return;
      lastTry = performance.now();
    }
    if (e.type === 'keydown' && ['Shift', 'Control', 'Alt', 'Meta', 'Escape'].includes((e as KeyboardEvent).key)) return;
    unlock();
    if (running()) gestures.forEach((g) => removeEventListener(g, onGesture, true));
  };
  gestures.forEach((g) => addEventListener(g, onGesture, { capture: true, passive: true }));

  document.addEventListener('visibilitychange', () => {
    if (!ctx) return;
    if (document.hidden) void ctx.suspend();
    else if (want) void ctx.resume();
  });

  /* ---------------------------------------------------------------- the button */

  function paintButton() {
    if (!button) return;
    const locked = want && !running();
    button.setAttribute('aria-pressed', String(want && running()));
    button.classList.toggle('is-on', want && running());
    button.classList.toggle('is-off', !want);
    button.classList.toggle('is-locked', locked);
  }

  /* ---------------------------------------------------------------- what the story calls */

  const swell = (from: number, to: number, dur: number) => {
    if (!audible()) return;
    const c = ctx!;
    const t = c.currentTime + 0.02;
    const up = to > from;
    const i = Math.min(from, to);
    const hop = Math.abs(to - from) > 1;
    // per move: [start Hz, end Hz of the sweep, loudness, depth of the sub swell]
    const shape = [
      [90, 1100, 0.6, 1], // the dive through the smoke
      [1900, 260, 0.42, 0.4], // down into the city
      [500, 3600, 0.34, 0.2], // the city heals
      [320, 2300, 0.4, 0.4], // up to the map
      [200, 1900, 0.5, 1], // out to the whole Earth
    ][hop ? 4 : i];
    let [f0, f1] = shape;
    const [, , level, sub] = shape;
    if (!up) [f0, f1] = [f1, f0];
    const s = c.createBufferSource();
    s.buffer = noise;
    s.loop = true;
    const bp = filter('bandpass', f0, 0.9);
    bp.frequency.setValueAtTime(f0, t);
    bp.frequency.exponentialRampToValueAtTime(f1, t + dur);
    const g = gain(0);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(level, t + dur * 0.5);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(bp).connect(g).connect(fxBus);
    s.start(t, Math.random() * 2, dur + 0.1);
    s.stop(t + dur + 0.12);
    if (sub > 0.01) {
      const o = c.createOscillator();
      o.type = 'sine';
      o.frequency.setValueAtTime(up ? 55 : 110, t);
      o.frequency.exponentialRampToValueAtTime(up ? 110 : 55, t + dur);
      const og = gain(0);
      og.gain.setValueAtTime(0.0001, t);
      og.gain.exponentialRampToValueAtTime(0.32 * sub, t + dur * 0.55);
      og.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.connect(og).connect(fxBus);
      o.start(t);
      o.stop(t + dur + 0.05);
    }
    // the healing: a run of soft chimes under the sweep
    if (i === 2 && !hop) {
      const notes = up ? [440, 554.4, 659.3, 880, 1108.7] : [1108.7, 880, 659.3, 554.4, 440];
      notes.forEach((f, k) => bell(fxBus, t + dur * (0.3 + k * 0.1), f, 0.045, 1.6));
    }
  };

  const landing = (i: number) => {
    if (!audible()) return;
    const c = ctx!;
    const t = c.currentTime + 0.01;
    const weight = [0.5, 0.34, 0.36, 0.16, 0.14, 0.46][i] ?? 0.3;
    const o = c.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(110, t);
    o.frequency.exponentialRampToValueAtTime(55, t + 0.7);
    const g = gain(0);
    o.connect(g).connect(fxBus);
    pluck(g, t, weight, 0.015, 0.8);
    o.start(t);
    o.stop(t + 0.9);
    if (i >= 3) {
      // the green scenes and the Earth land on a bright, open chord
      const chord = i === 5 ? [110, 220, 329.6, 554.4] : [220, 277.2, 329.6, 440];
      chord.forEach((f, k) => bell(fxBus, t + k * 0.05, f, 0.035, 2.4));
    }
  };

  /** the bed gives way a little while letters are typed, so the clicks stand above it */
  let duckTimer = 0;
  const duck = () => {
    const t = ctx!.currentTime;
    bedBus.gain.cancelScheduledValues(t);
    bedBus.gain.setTargetAtTime(BED_DUCKED, t, 0.05);
    clearTimeout(duckTimer);
    duckTimer = window.setTimeout(() => {
      if (ctx) bedBus.gain.setTargetAtTime(BED, ctx.currentTime, 0.7);
    }, 650);
  };

  const key = (kind: 'head' | 'sub', ch: string, n: number) => {
    if (!audible()) return;
    const space = ch === ' ' || ch === '‌';
    if (kind === 'sub' && (n % 2 !== 0 || space)) return; // the details come fast: a click for every second letter reads as typing, not as a buzz
    const c = ctx!;
    const t = c.currentTime + 0.005;
    const head = kind === 'head';
    duck();
    // loud enough to stand above the bed; the clicks are tuned to the key of the piece (A6 C#7 E7 / A7 B7 C#8)
    const v = (head ? 0.5 : 0.26) * (space ? 0.55 : 1) * rand(0.8, 1.1);
    burst(fxBus, t, head ? 0.024 : 0.016, head ? pick([1760, 2217.5, 2637]) : pick([3520, 3951, 4435]), head ? 3 : 4, v);
    if (head) {
      // the body of the key: a short, low knock on A
      const o = c.createOscillator();
      o.type = 'sine';
      o.frequency.setValueAtTime(220, t);
      o.frequency.exponentialRampToValueAtTime(110, t + 0.035);
      const g = gain(0);
      o.connect(g).connect(fxBus);
      pluck(g, t, v * 0.45, 0.002, 0.05);
      o.start(t);
      o.stop(t + 0.07);
    }
  };

  // sound is on by default: try to start it right now (a browser that already trusts the site allows it), otherwise it starts at the first click, key or touch
  if (want) {
    try {
      start();
      void ctx!.resume().then(refresh, () => undefined);
    } catch {
      /* the first gesture tries again */
    }
  }

  return {
    scene(i) {
      wantScene = i;
      if (audible()) setBed(i);
    },
    move: swell,
    arrive: landing,
    tick: key,
    setActive(on) {
      if (active === on) return;
      active = on;
      refresh();
    },
    bind(b) {
      button = b;
      b.hidden = false;
      paintButton();
      b.addEventListener('click', () => {
        if (want && !running()) {
          unlock(); // the first click is "yes, sound" (the browser has not allowed it yet)
          return;
        }
        want = !want;
        save();
        if (want) unlock();
        else refresh();
      });
    },
    debug: () => {
      const buf = new Float32Array(1024);
      let rms = 0;
      if (analyser) {
        analyser.getFloatTimeDomainData(buf);
        rms = Math.sqrt(buf.reduce((a, x) => a + x * x, 0) / buf.length);
      }
      return { state: ctx?.state ?? 'none', want, active, bed: bed?.i ?? null, rms: +rms.toFixed(4), master: master?.gain.value };
    },
  };
}
