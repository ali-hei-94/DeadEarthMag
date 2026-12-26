// Mixes one story's voice files with the DeadEarth "breaking news" sound.
//   node scripts/video-mix.mjs video/audio/shorts/2026-10-26-intelligence [en|fa|ar]
// Needs: <folder>/narration.<lang>.mp3 (body only), video/audio/outro/outro.<lang>.mp3 (fixed ending: brand + slogan)
//        and video/audio/intro/intro.<lang>.mp3 (fixed welcome line, optional). Both are voiced once, never per story.
// Writes: <folder>/mix.<lang>.mp3 (welcome + voice + sound + outro, ready to lay under the picture)
//
// The sound (made in code, so it is the same in every language and has no licence):
//   - opening: a rising whoosh, then a hit with a tense minor chord stab
//   - under the voice: a steady pulse (plucked low A on eighth notes, soft ticks, a thin pad);
//     it gets quieter by itself while the voice speaks (side-chain) and swells in the gaps
//   - ending: the same hit with the chord resolved to major under the brand name, then it rings out
// ffmpeg comes from video/node_modules (npm install in video/), so the website build is untouched.
// Debug: BED_ONLY=1 writes bedonly.<lang>.mp3 (no voice, no loudness step) to measure the bed level.
import { writeFileSync, readFileSync, mkdirSync, existsSync, rmSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { createRequire } from 'node:module';
import { spawnSync } from 'node:child_process';

const require = createRequire(resolve('video/package.json'));
const ffmpeg = require('ffmpeg-static');

const SR = 44100;
const HIT_AT = 1.15;    // where the hit is inside the opening sting
const OPEN = 1.65;      // seconds before the voice starts
const INTRO_GAP = 0.35; // pause between the fixed welcome line and the body
const CLOSE_LEAD = 0.1; // pause after the narration before the closing riser starts
const CLOSE_RISE = 0.55; // length of the closing riser; the closing hit lands at its end
const CLOSE_AFTER = 0.8; // seconds between the closing hit and the brand name
const TAIL = 2.2;       // seconds the sound rings after the slogan
const BPM = 96;
const BED_DB = -4;      // bed level in the gaps, dB below the voice (it ducks about 8 dB under the voice)
const STING_PEAK_DB = 9; // peak of the stings, dB above the voice's mean level

const dir = resolve(process.argv[2] || '');
const langs = process.argv[3] ? [process.argv[3]] : ['en', 'fa', 'ar'];
// Two sounds: "news" (breaking news, for the daily stories) and "calm" (owner chose calm-c on 2026-10-30 for the
// Saturday long videos and the weekly Shorts: a breathing low drone, soft wind and far chimes, no rhythm).
// Folders under video/audio/long/ and *-weekly use calm by themselves; SOUND=news|calm overrides.
// Third sound "wnews" (owner chose "Newsroom lite" on 2026-11-13 for the Saturday whole-news long video): the news pulse at 84 BPM,
// quieter, and the four newsroom pings + a short whoosh + a soft hit in the pause between two stories (chapters.<lang>.json,
// from scripts/video-long-join.mjs). Folders video/audio/long/<year-Wnn>-news use it by themselves; SOUND=wnews forces it.
const WNEWS = (process.env.SOUND || (/[\\/]long[\\/][^\\/]*-news$/.test(dir) ? 'wnews' : '')) === 'wnews';
const W_BPM = 84;
const W_BED_DB = -11;     // wnews: bed level below the voice
const W_MARK_DB = 4;      // wnews: peak of the story-change sound, dB above the voice's mean level
const W_MARK_AFTER = 0.2; // wnews: seconds after a section ends when the story-change sound starts
// Fourth sound "facts" (owner picked sample A "Curious lab" on 2026-11-27, for the Facts long video): kalimba-like plucks on a C major pentatonic
// over a warm bright pad at 66 BPM, three rising plucks + a soft swell in the pause between two facts. Calm timing. SOUND=facts forces it.
const FACTS = process.env.SOUND === 'facts';
const F_MARK_DB = 2;      // facts: peak of the fact-change sound, dB above the voice's mean level
const CALM = FACTS || (!WNEWS && (process.env.SOUND || (/[\\/]long[\\/]|-weekly$/.test(dir) ? 'calm' : 'news')) === 'calm');
// Fifth sound "light" (plan 2026-12-14, video/PLAN-2026-12-style-test.md; SOUND=light, or STYLE=v2 for a daily story): the voice starts at 0.25 s
// (no 1.5 s sting, no fixed welcome line), one short low hit instead of pings + whoosh + double hit, a quieter bed, the same closing riser and hit.
// NO_CHIMES=1 leaves out the far chimes of the calm sound (long videos, weekly Shorts).
// OPEN=bells (owner, 2026-12-15): no hit at the start (it sounded like breaking glass); a bell rings three times, then the voice
const BELLS = process.env.OPEN === 'bells';
const BELL_N = +(process.env.BELL_N || 4);   // owner, 2026-12-15: four rings
const L_OPEN = BELLS ? 0.42 * (BELL_N - 1) + 0.66 : 0.25;      // light: seconds before the voice starts
const L_BED_DB = -12;     // light: bed level below the voice
const C_LEAD = 3.0;       // calm: seconds of bed alone before the voice
// MIX_TAG=name writes mix.<lang>.<name>.mp3 and timeline.<lang>.<name>.json next to the normal files (a test of a new look on an old story; video-short.mjs reads the same MIX_TAG)
const TAG = process.env.MIX_TAG ? '.' + process.env.MIX_TAG : '';
const LIGHT = process.env.SOUND === 'light' || (process.env.STYLE === 'v2' && !CALM && !WNEWS);
const C_CHIME_AT = 0.8;   // calm: the opening chime
const C_CLOSE_LEAD = 0.8; // calm: pause after the narration before the closing chime
const C_CLOSE_AFTER = 1.6; // calm: seconds between the closing chime and the brand name
const C_TAIL = 4.0;       // calm: seconds the sound rings after the slogan
const C_BED_DB = -15;     // calm: bed level below the voice
if (!process.argv[2] || !existsSync(dir)) {
  console.error('Usage: node scripts/video-mix.mjs <story folder under video/audio/> [en|fa|ar]');
  process.exit(1);
}

// ---- small synth ---------------------------------------------------------------------------
let seed = 20261025;
const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return (seed / 2 ** 32) * 2 - 1; };
const buf = (sec) => new Float32Array(Math.round(sec * SR));
const lp = (fc) => 1 - Math.exp((-2 * Math.PI * fc) / SR);

function add(dst, at, src, gain = 1) {
  const o = Math.round(at * SR);
  for (let i = 0; i < src.length && o + i < dst.length; i++) dst[o + i] += src[i] * gain;
}

// rising noise: the cut-off climbs from 250 Hz to 7 kHz while it gets louder
function whoosh(sec) {
  const out = buf(sec); let y = 0, z = 0;
  for (let i = 0; i < out.length; i++) {
    const p = i / out.length;
    const a = lp(250 * 28 ** p);
    y += a * (rnd() - y); z += lp(180) * (y - z);        // band between 180 Hz and the sweep
    out[i] = (y - z) * (p ** 2.2) * 2.4;
  }
  return out;
}

// kick-like hit: a falling sine and a short noise burst
function hit(sec = 0.7) {
  const out = buf(sec); let n = 0, ph = 0;
  for (let i = 0; i < out.length; i++) {
    const t = i / SR;
    ph += (2 * Math.PI * (48 + 110 * Math.exp(-t / 0.045))) / SR;
    n += lp(3500) * (rnd() - n);
    out[i] = Math.sin(ph) * Math.exp(-t / 0.2) * 0.9 + n * Math.exp(-t / 0.035) * 0.8;
  }
  return out;
}

// chord stab: harmonics that fade faster the higher they are (bright start, dull end)
function stab(freqs, sec) {
  const out = buf(sec);
  for (const f of freqs) {
    for (let h = 1; h <= 9; h++) {
      if (f * h > 9000) break;
      const amp = 1 / h, dec = 0.5 / (1 + 0.35 * (h - 1));
      for (let i = 0; i < out.length; i++) {
        const t = i / SR;
        out[i] += amp * Math.sin(2 * Math.PI * f * h * t) * Math.min(1, t / 0.006) * Math.exp(-t / dec) * 0.22;
      }
    }
  }
  return out;
}

// a few soft echoes so the sting rings in a room instead of stopping dead
function room(src) {
  const out = Float32Array.from(src);
  [[0.061, 0.34], [0.127, 0.26], [0.203, 0.19], [0.311, 0.13], [0.449, 0.08]].forEach(([d, g]) => add(out, d, src, g));
  return out;
}

const A_MINOR = [220, 329.63, 440, 523.25];   // A  E  A  C
const A_MAJOR = [220, 329.63, 440, 554.37];   // A  E  A  C#

// four quick rising pings, like a newsroom alert, to catch the ear before the hit
function blips() {
  const out = buf(0.8);
  [440, 523.25, 659.25, 880].forEach((f, j) => {
    for (let i = 0; i < Math.round(0.14 * SR); i++) {
      const t = i / SR;
      out[Math.round((0.1 * j) * SR) + i] += (Math.sin(2 * Math.PI * f * t) + 0.35 * Math.sin(2 * Math.PI * f * 2 * t))
        * Math.min(1, t / 0.004) * Math.exp(-t / 0.05);
    }
  });
  return out;
}

// bright airy tail (high-passed noise) that opens up after the hit
function shimmer(sec) {
  const out = buf(sec); let n = 0;
  for (let i = 0; i < out.length; i++) {
    const t = i / SR;
    n += lp(5000) * (rnd() - n);
    out[i] = (rnd() - n) * Math.min(1, t / 0.01) * Math.exp(-t / 0.55);
  }
  return out;
}

// opening: pings, a long rising whoosh, then a double hit (dum-DUM) with a big bright chord
function openingSting() {
  const out = buf(HIT_AT + 2.6);
  add(out, 0, blips(), 0.5);
  add(out, 0.3, whoosh(HIT_AT - 0.3), 0.7);
  add(out, HIT_AT, hit(), 1);
  add(out, HIT_AT, stab(A_MINOR, 2.6), 1);
  add(out, HIT_AT, shimmer(1.4), 0.35);
  add(out, HIT_AT + 0.24, hit(0.5), 0.6);
  add(out, HIT_AT + 0.24, stab(A_MINOR.map((f) => f * 2), 1.8), 0.7);
  return room(out);
}

// light opening: one short low hit with a soft A minor colour under it (the voice starts 0.25 s in)
function lightOpen() {
  if (BELLS) { const o = buf(0.42 * BELL_N + 3); for (let k = 0; k < BELL_N; k++) add(o, 0.42 * k, bell(880, 3), 1); return o; }
  const out = buf(1.2);
  add(out, 0, hit(0.45), 1);
  add(out, 0, stab([A_MINOR[0], A_MINOR[1]], 0.9), 0.35);
  return room(out);
}

// new beds for the light sound (owner asked on 2026-12-14 for a different news music; BED_STYLE=pad|glass|deep, default = the old pulse):
//   pad   = warm night: slow soft chords (Am F C G, 8 s each) and a faint low heartbeat every 2 s
//   glass = glass pulse: a low drone and a quiet kalimba arpeggio on A minor pentatonic, 72 BPM, with echo
//   deep  = deep tension: a very low drone, a slow soft heartbeat (60 BPM) and a high airy swell every 8 s
function lightBed(seconds, style) {
  const out = buf(seconds);
  if (style === 'pad') {
    const chords = [[110, 164.81, 220, 261.63], [87.31, 130.81, 174.61, 220], [130.81, 196, 261.63, 329.63], [98, 146.83, 196, 246.94]], len = 8;
    for (let k = 0; k * len < seconds + len; k++) chords[k % 4].forEach((f) => add(out, k * len - 1.5, padNote(f, len + 3, 3.2, 0.14), 1));
    for (let t = 0.5; t < seconds; t += 2) add(out, t, hit(0.5), 0.1);
    return out;
  }
  if (style === 'glass') {
    for (let i = 0; i < out.length; i++) { const t = i / SR; out[i] = 0.35 * (0.6 + 0.4 * Math.sin(TAU * t / 9)) * (Math.sin(TAU * 55 * t) + 0.5 * Math.sin(TAU * 82.4 * t)); }
    const notes = [440, 523.25, 659.25, 880, 659.25, 523.25, 392, 523.25], step = 60 / 72 / 2;
    for (let k = 0; k * step < seconds; k++) add(out, k * step, echoOf(kalimba(notes[k % notes.length], 1.4), [[0.3, 0.3], [0.6, 0.15]]), k % 4 === 0 ? 0.55 : 0.32);
    return out;
  }
  if (style === 'deep') {
    for (let i = 0; i < out.length; i++) { const t = i / SR; out[i] = (0.6 + 0.4 * Math.sin(TAU * t / 12)) * (Math.sin(TAU * 41.2 * t) + 0.6 * Math.sin(TAU * 61.7 * t + 1) + 0.25 * Math.sin(TAU * 123.5 * t)); }
    for (let t = 0; t < seconds; t += 1) add(out, t, hit(0.6), t % 2 ? 0.12 : 0.2);
    for (let t = 4; t < seconds; t += 8) add(out, t, softSwell(4, 400, 5000), 0.2);
    return out;
  }
  return bed(seconds);
}

// closing: a short riser, then the hit with the chord resolved to major. The brand name comes after it.
function closingSting() {
  const out = buf(CLOSE_RISE + TAIL + 1.4);
  add(out, 0, whoosh(CLOSE_RISE), 0.55);
  add(out, CLOSE_RISE, hit(), 0.95);
  add(out, CLOSE_RISE, stab(A_MAJOR, TAIL + 1.4), 1);
  add(out, CLOSE_RISE, shimmer(1.2), 0.25);
  return room(out);
}

// the bed: plucked low A on eighth notes (a little step up now and then), ticks on the off-beats, a thin pad
function bed(seconds, bpm = BPM) {
  const out = buf(seconds);
  const step = 60 / bpm / 2;
  const accents = [1, 0.5, 0.75, 0.5, 0.95, 0.5, 0.75, 0.6];
  const notes = [110, 110, 110, 110, 110, 110, 130.81, 110];
  for (let k = 0; k * step < seconds; k++) {
    const f = notes[k % 8], g = accents[k % 8];
    const pl = buf(0.7);
    for (let h = 1; h <= 7; h++) {
      for (let i = 0; i < pl.length; i++) {
        const t = i / SR;
        pl[i] += (1 / h) * Math.sin(2 * Math.PI * f * h * t) * Math.exp(-t / (0.2 / (1 + 0.5 * (h - 1)))) * 0.5;
      }
    }
    add(out, k * step, pl, g);
    if (k % 2 === 1) {                                   // a tick between the plucks
      const tk = buf(0.03); let n = 0;
      for (let i = 0; i < tk.length; i++) { n += lp(6000) * (rnd() - n); tk[i] = (rnd() - n) * Math.exp(-i / SR / 0.007) * 0.35; }
      add(out, k * step, tk, 0.6);
    }
  }
  [[220, 0], [261.63, 1.3], [329.63, 2.6]].forEach(([f, ph], j) => {
    const lfo = 1 / (6 + j * 2.1);
    for (let i = 0; i < out.length; i++) {
      const t = i / SR;
      out[i] += 0.16 * (0.6 + 0.4 * Math.sin(2 * Math.PI * lfo * t + ph)) * Math.sin(2 * Math.PI * f * t);
    }
  });
  return out;
}

// ---- calm sound (same as calm-c from scripts/video-calm-samples.mjs) -----------------------------
const TAU = 2 * Math.PI;
// a bell: sine + an inharmonic partial, soft attack, long decay, with an echo
function bell(f, sec = 3.2) {
  const out = buf(sec);
  for (let i = 0; i < out.length; i++) {
    const t = i / SR;
    out[i] = (Math.sin(TAU * f * t) + 0.35 * Math.sin(TAU * f * 2.76 * t) * Math.exp(-t / 0.5)) * Math.min(1, t / 0.012) * Math.exp(-t / 1.1);
  }
  const wet = Float32Array.from(out);
  [[0.37, 0.4], [0.74, 0.25], [1.2, 0.14]].forEach(([d, g]) => add(wet, d, out, g));
  return wet;
}
// breathing drone (D and A, an open fifth), soft drifting wind, and far chimes on a D major pentatonic every `every` seconds
function calmBed(seconds, every, from, until) {
  const out = buf(seconds);
  for (let i = 0; i < out.length; i++) {
    const t = i / SR;
    const swell = 0.55 + 0.45 * Math.sin(TAU * t / 10 - 1.2);
    out[i] = swell * (0.5 * Math.sin(TAU * 73.42 * t) + 0.3 * Math.sin(TAU * 110 * t + 0.5) + 0.12 * Math.sin(TAU * 146.83 * t + 1));
  }
  let a = 0, b = 0;
  for (let i = 0; i < out.length; i++) {
    const t = i / SR;
    const fc = 350 + 250 * Math.sin(TAU * t / 13);
    a += lp(fc) * (rnd() - a); b += lp(fc * 0.35) * (a - b);
    out[i] += (a - b) * (0.25 + 0.15 * Math.sin(TAU * t / 9 + 2)) * 1.6;
  }
  const scale = [587.33, 659.25, 739.99, 880, 987.77];
  let last = -1;
  for (let t = from; t < until; t += every * (0.85 + 0.3 * (rnd() * 0.5 + 0.5))) {
    let j; do { j = Math.floor((rnd() * 0.5 + 0.5) * scale.length) % scale.length; } while (j === last);
    last = j;
    add(out, t, bell(scale[j]), 0.35);
  }
  return out;
}
// wnews: the story-change sound = four rising newsroom pings, a short whoosh, a soft hit
function storyChange() {
  const o = buf(2.2);
  add(o, 0, blips(), 1); add(o, 0.35, whoosh(0.9), 0.5); add(o, 1.0, hit(0.5), 0.35);
  return o;
}
// opening chime (two bells, the second a fifth up) and closing chime (rising D major, resolved)
function calmOpen() { const o = buf(C_CHIME_AT + 4); if (FACTS) return factsOpen(); add(o, C_CHIME_AT, bell(587.33, 4), 1); add(o, C_CHIME_AT + 0.22, bell(880, 3.6), 0.7); return o; }
function calmClose() { const o = buf(5); if (FACTS) return factsClose(); add(o, 0, bell(587.33, 4.5), 0.8); add(o, 0.18, bell(739.99, 4.3), 0.7); add(o, 0.36, bell(880, 4.1), 0.6); return o; }

// ---- facts sound "Curious lab" (owner picked A on 2026-11-27): light kalimba-like plucks on a C major pentatonic with an echo, over a warm
// bright pad at 66 BPM. Fact change = three rising plucks + a soft swell. Opening = the same three plucks, closing = a longer rising figure.
const echoOf = (src, taps) => { const o = Float32Array.from(src); taps.forEach(([d, g]) => add(o, d, src, g)); return o; };
function padNote(f, sec, fade, amp) {                                   // soft pad note: detuned sines, long attack and release
  const out = buf(sec);
  for (let i = 0; i < out.length; i++) {
    const t = i / SR, env = Math.min(1, t / fade) * Math.min(1, (sec - t) / fade), trem = 0.85 + 0.15 * Math.sin(TAU * 0.11 * t + f);
    out[i] = (Math.sin(TAU * f * t) + Math.sin(TAU * f * 1.0017 * t + 1) + Math.sin(TAU * f * 0.9983 * t + 2) + 0.2 * Math.sin(TAU * f * 2 * t)) * env * env * trem * amp;
  }
  return out;
}
function kalimba(f, sec = 1.6) {                                        // plucked tine: bright start, quick fall, a faint high partial
  const out = buf(sec);
  for (let i = 0; i < out.length; i++) { const t = i / SR; out[i] = (Math.sin(TAU * f * t) * Math.exp(-t / 0.55) + 0.28 * Math.sin(TAU * f * 5.4 * t) * Math.exp(-t / 0.06) + 0.12 * Math.sin(TAU * f * 2 * t) * Math.exp(-t / 0.25)) * Math.min(1, t / 0.003); }
  return out;
}
function softSwell(sec, from, to) {                                     // filtered noise that rises
  const out = buf(sec); let y = 0, z = 0;
  for (let i = 0; i < out.length; i++) { const p = i / out.length, fc = from * (to / from) ** p; y += lp(fc) * (rnd() - y); z += lp(fc * 0.4) * (y - z); out[i] = (y - z) * Math.sin(Math.PI * p) ** 2 * 2.2; }
  return out;
}
const PENTA = [523.25, 587.33, 659.25, 783.99, 880, 1046.5];
function factsBed(seconds, from, until) {
  const chords = [[130.81, 196, 246.94, 329.63], [110, 164.81, 261.63, 329.63], [87.31, 174.61, 220, 329.63], [98, 196, 246.94, 293.66]], len = 8;
  const out = buf(seconds);
  for (let k = 0; k * len < seconds + len; k++) chords[k % chords.length].forEach((f) => add(out, k * len - 1.5, padNote(f, len + 3, 3.2, 0.14), 1));
  const step = 60 / 66 / 2; let last = -1;
  for (let k = 0; k * step < seconds; k++) {
    const t = k * step, r = (rnd() + 1) / 2;
    if (t < from || t > until || r > 0.5) continue;
    let j; do { j = Math.floor(((rnd() + 1) / 2) * PENTA.length) % PENTA.length; } while (j === last); last = j;
    add(out, t, echoOf(kalimba(PENTA[j]), [[0.375, 0.34], [0.75, 0.16]]), 0.55 + 0.3 * ((rnd() + 1) / 2));
  }
  return out;
}
function factsChange() {                                                // three rising plucks + a soft swell
  const o = buf(2.4);
  [783.99, 987.77, 1318.51].forEach((f, i) => add(o, 0.15 * i, echoOf(kalimba(f, 1.8), [[0.3, 0.4], [0.6, 0.2]]), 1));
  add(o, 0, softSwell(1.8, 300, 3000), 0.18);
  return o;
}
function factsOpen() { const o = buf(C_CHIME_AT + 3); add(o, C_CHIME_AT, factsChange(), 1); return o; }
function factsClose() {                                                 // a longer rising figure that resolves on a high C
  const o = buf(5);
  [523.25, 659.25, 783.99, 987.77, 1046.5].forEach((f, i) => add(o, 0.17 * i, echoOf(kalimba(f, 2.2), [[0.3, 0.4], [0.6, 0.22], [0.95, 0.1]]), 1));
  add(o, 0, softSwell(2.4, 300, 3000), 0.16);
  return o;
}

const rmsDb = (s) => 20 * Math.log10(Math.sqrt(s.reduce((a, v) => a + v * v, 0) / s.length) || 1e-9);
const peakDb = (s) => 20 * Math.log10(s.reduce((a, v) => Math.max(a, Math.abs(v)), 1e-9));
const gainTo = (s, db, measure) => { const g = 10 ** ((db - measure(s)) / 20); return s.map((v) => v * g); };

function writeWav(file, mono) {
  const data = Buffer.alloc(mono.length * 4); // stereo 16 bit
  for (let i = 0; i < mono.length; i++) {
    const v = Math.max(-1, Math.min(1, mono[i])) * 32767;
    data.writeInt16LE(v, i * 4); data.writeInt16LE(v, i * 4 + 2);
  }
  const h = Buffer.alloc(44);
  h.write('RIFF', 0); h.writeUInt32LE(36 + data.length, 4); h.write('WAVEfmt ', 8); h.writeUInt32LE(16, 16);
  h.writeUInt16LE(1, 20); h.writeUInt16LE(2, 22); h.writeUInt32LE(SR, 24); h.writeUInt32LE(SR * 4, 28);
  h.writeUInt16LE(4, 32); h.writeUInt16LE(16, 34); h.write('data', 36); h.writeUInt32LE(data.length, 40);
  writeFileSync(file, Buffer.concat([h, data]));
}

// ---- helpers -----------------------------------------------------------------------------------
const run = (args) => spawnSync(ffmpeg, args, { encoding: 'utf8', maxBuffer: 1 << 26 });
function seconds(file) {
  const m = /Duration: (\d+):(\d+):([\d.]+)/.exec(run(['-i', file]).stderr);
  return +m[1] * 3600 + +m[2] * 60 + +m[3];
}
function meanDb(file) {
  const m = /mean_volume: (-?[\d.]+) dB/.exec(run(['-i', file, '-af', 'volumedetect', '-f', 'null', '-']).stderr);
  return +m[1];
}

// ---- mix -----------------------------------------------------------------------------------------
const tmp = resolve('video/.tmp'); mkdirSync(tmp, { recursive: true });
const debug = !!process.env.BED_ONLY;
for (const lang of langs) {
  let narr = join(dir, `narration.${lang}.mp3`);
  const outro = resolve('video/audio/outro', `outro.${lang}.mp3`);
  if (!existsSync(narr) || !existsSync(outro)) { console.warn(`skip ${lang}: narration or outro missing`); continue; }

  // The welcome line is a fixed clip (video/audio/intro/, voiced once) laid before the body, like the outro after it.
  // Scripts that still carry the welcome line in their own text (26 Oct to 2 Nov) and the calm sound (long videos, weekly Shorts) are left alone.
  const introMp3 = resolve('video/audio/intro', `intro.${lang}.mp3`), introTxt = resolve('video/audio/intro', `intro.${lang}.txt`);
  const bodyTxt = join(dir, `narration.${lang}.txt`);
  const hasOwnWelcome = existsSync(introTxt) && existsSync(bodyTxt) && readFileSync(bodyTxt, 'utf8').trim().startsWith(readFileSync(introTxt, 'utf8').trim());
  if (!CALM && !WNEWS && !LIGHT && existsSync(introMp3) && !hasOwnWelcome) {
    const joined = join(tmp, `voice.${lang}.wav`);
    const f = run(['-y', '-i', introMp3, '-i', narr, '-filter_complex',
      `[0:a]aformat=sample_rates=44100:channel_layouts=stereo,apad=pad_dur=${INTRO_GAP}[a];[1:a]aformat=sample_rates=44100:channel_layouts=stereo[b];[a][b]concat=n=2:v=0:a=1[o]`,
      '-map', '[o]', joined]);
    if (f.status !== 0) { console.error(f.stderr.split('\n').slice(-10).join('\n')); process.exit(1); }
    narr = joined;
  }

  const dN = seconds(narr), dO = seconds(outro);
  const tail = CALM ? C_TAIL : TAIL;
  const nStart = LIGHT ? L_OPEN : CALM ? C_LEAD : OPEN;
  const cStart = nStart + dN + (CALM ? C_CLOSE_LEAD : CLOSE_LEAD);          // closing riser (news) or chime (calm) starts
  const hitClose = cStart + (CALM ? 0 : CLOSE_RISE);
  const oStart = hitClose + (CALM ? C_CLOSE_AFTER : CLOSE_AFTER); // brand name starts after the closing hit
  const total = oStart + dO + tail;
  const voiceDb = meanDb(narr);

  // wnews: the sections of the long video (start/end inside the narration) -> chapter times inside the finished mix
  const chFile = join(dir, `chapters.${lang}.json`);
  const chapters = (WNEWS || FACTS) && existsSync(chFile) ? JSON.parse(readFileSync(chFile, 'utf8')) : [];

  // the picture follows the sound: video-short.mjs reads this file
  if (!debug) {
    writeFileSync(join(dir, `timeline.${lang}${TAG}.json`), JSON.stringify({
      ...(LIGHT ? { light: true } : {}), hitOpen: LIGHT ? 0.1 : CALM ? C_CHIME_AT : HIT_AT, voiceStart: nStart, voiceEnd: nStart + dN, closeStart: cStart,
      hitClose, brandName: oStart, total: +total.toFixed(3),
      ...(chapters.length ? { chapters: chapters.map((c) => ({ n: c.n, title: c.title, start: +(nStart + c.start).toFixed(3), end: +(nStart + c.end).toFixed(3) })) } : {}),
    }, null, 2) + '\n');
  }

  const bedFile = join(tmp, `bed.${lang}.wav`), openFile = join(tmp, 'open.wav'), closeFile = join(tmp, 'close.wav');
  if (CALM) {
    // one chime every ~11 s in a Short, every ~20 s in a long video; none in the first or last seconds
    const every = FACTS ? 14 : dN > 120 ? 20 : 11;
    const cb = gainTo(FACTS ? factsBed(total, 1.5, cStart - 3) : calmBed(total, every, nStart + 5, process.env.NO_CHIMES ? 0 : cStart - 4), voiceDb + C_BED_DB, rmsDb);
    if (FACTS) { const mark = gainTo(factsChange(), voiceDb + F_MARK_DB - 1, peakDb); chapters.slice(0, -1).forEach((c) => add(cb, nStart + c.end + W_MARK_AFTER, mark, 1)); }
    writeWav(bedFile, cb);
    writeWav(openFile, gainTo(calmOpen(), voiceDb + 3, peakDb));
    writeWav(closeFile, gainTo(calmClose(), voiceDb + 3, peakDb));
  } else if (LIGHT) {
    writeWav(bedFile, gainTo(lightBed(total, process.env.BED_STYLE || ''), voiceDb + L_BED_DB, rmsDb));
    writeWav(openFile, gainTo(lightOpen(), voiceDb + 2, peakDb));
    writeWav(closeFile, gainTo(closingSting(), voiceDb + STING_PEAK_DB - 2, peakDb));
  } else if (WNEWS) {
    const b = gainTo(bed(total, W_BPM), voiceDb + W_BED_DB, rmsDb);
    const mark = gainTo(storyChange(), voiceDb + W_MARK_DB, peakDb);
    chapters.slice(0, -1).forEach((c) => add(b, nStart + c.end + W_MARK_AFTER, mark, 1));  // one between every two sections
    writeWav(bedFile, b);
    writeWav(openFile, gainTo(openingSting(), voiceDb + STING_PEAK_DB, peakDb));   // the Shorts' pings, softer (3 dB lower than a Short's)
    writeWav(closeFile, gainTo(closingSting(), voiceDb + STING_PEAK_DB - 5, peakDb));
  } else {
    writeWav(bedFile, gainTo(bed(total), voiceDb + BED_DB, rmsDb));
    writeWav(openFile, gainTo(openingSting(), voiceDb + STING_PEAK_DB + 3, peakDb));
    writeWav(closeFile, gainTo(closingSting(), voiceDb + STING_PEAK_DB - 2, peakDb));
  }

  const ms = (s) => Math.round(s * 1000);
  const fmt = 'aformat=sample_rates=44100:channel_layouts=stereo';
  const voiceVol = debug ? 'volume=0' : 'volume=1';
  const filter = [
    `[0:a]${fmt},adelay=${ms(nStart)}|${ms(nStart)},apad=whole_dur=${total}[v0]`,
    `[1:a]${fmt},adelay=${ms(oStart)}|${ms(oStart)},apad=whole_dur=${total}[v1]`,
    `[v0][v1]amix=inputs=2:duration=longest:dropout_transition=0,volume=2,asplit=2[vk][vm]`,
    `[vm]${voiceVol}[vo]`,
    `[2:a]${fmt},apad=whole_dur=${total}[s0]`,
    `[3:a]${fmt},adelay=${ms(cStart)}|${ms(cStart)},apad=whole_dur=${total}[s1]`,
    `[4:a]${fmt},atrim=0:${total},afade=t=in:st=${CALM || LIGHT ? 0 : 0.8}:d=${CALM ? 2.5 : LIGHT ? 0.6 : 1.0},afade=t=out:st=${oStart + dO - 0.4}:d=${tail + 0.4},apad=whole_dur=${total}[bedraw]`,
    // the voice is the key: the bed drops while it speaks and comes back in the gaps (calm: gently)
    `[bedraw][vk]sidechaincompress=${CALM || WNEWS ? 'threshold=0.03:ratio=2.5:attack=60:release=900' : 'threshold=0.02:ratio=4:attack=25:release=450'}:makeup=1[bed]`,
    `[vo][s0][s1][bed]amix=inputs=4:duration=longest:dropout_transition=0,volume=4${debug ? '' : ',loudnorm=I=-16:TP=-1.5:LRA=11'}[out]`,
  ].join(';');

  const out = join(dir, `${debug ? 'bedonly' : 'mix'}.${lang}${TAG}.mp3`);
  const r = run(['-y', '-i', narr, '-i', outro, '-i', openFile, '-i', closeFile, '-i', bedFile,
    '-filter_complex', filter, '-map', '[out]', '-t', String(total), '-ar', '44100', '-b:a', '192k', out]);
  if (r.status !== 0) { console.error(r.stderr.split('\n').slice(-14).join('\n')); process.exit(1); }
  console.log(`${lang}: voice ${dN.toFixed(1)} s + outro ${dO.toFixed(1)} s -> ${total.toFixed(1)} s  (voice mean ${voiceDb} dB)  ${out}`);
}
rmSync(tmp, { recursive: true, force: true });
