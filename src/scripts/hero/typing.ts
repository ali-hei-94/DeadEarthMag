/*
 * The words of every scene are typed, not faded in. When the scroll comes to rest on a scene the headline is typed
 * first and then, in front of it (beside it, not under it), the details. While it types, a thin caret runs after the
 * letters.
 *
 * Nothing moves while it types: the full text is laid out invisibly (the "ghost") and the typed letters are drawn over
 * it, so the words never wrap or shift as they appear. Screen readers read the ghost; the typed copy is hidden from them.
 * Without JavaScript, or when the page is not in motion mode, none of this exists and the words are plain text.
 */

export type TypeKind = 'head' | 'sub';

interface Line {
  typed: Text;
  caret: HTMLElement;
  chars: string[];
  shown: number;
}

interface SceneType {
  head: Line;
  sub: Line;
  phase: 'idle' | 'wait' | 'head' | 'gap' | 'sub' | 'done';
  /** time spent in the phase, and the time carried over toward the next letter */
  t: number;
  acc: number;
  period: number;
  /** letters typed in this scene (for the click that goes with every few of them) */
  n: number;
}

/** seconds: before the first letter on the very first scene (the page is still arriving), and on every other scene */
const FIRST_DELAY = 0.8;
const DELAY = 0.32;
/** seconds per letter of the headline, and of the details; a pause between the two */
const HEAD_STEP = 0.065;
const SUB_STEP = 0.021;
const GAP = 0.3;
/** how long the caret keeps blinking after the last letter */
const CARET_AFTER = 1.8;

/** letters as a reader sees them (a letter and its marks together), so Persian and Arabic are never cut in the middle of one */
const letters = (text: string): string[] => {
  const Seg = (Intl as unknown as { Segmenter?: new (l?: string, o?: { granularity: 'grapheme' }) => { segment(s: string): Iterable<{ segment: string }> } }).Segmenter;
  if (Seg) return [...new Seg(undefined, { granularity: 'grapheme' }).segment(text)].map((x) => x.segment);
  return Array.from(text);
};

function makeLine(el: HTMLElement): Line {
  const text = (el.textContent ?? '').replace(/\s+/g, ' ').trim();
  el.textContent = '';
  const ghost = document.createElement('span');
  ghost.className = 'hero__ghost';
  ghost.textContent = text;
  const typedBox = document.createElement('span');
  typedBox.className = 'hero__typed';
  typedBox.setAttribute('aria-hidden', 'true');
  const typed = document.createTextNode('');
  const caret = document.createElement('i');
  caret.className = 'hero__caret';
  typedBox.append(typed, caret);
  el.append(ghost, typedBox);
  return { typed, caret, chars: letters(text), shown: 0 };
}

export interface Typist {
  /**
   * Called every frame. `at` is the scene the page rests on (-1 while it moves); `visible` is how much of each scene's
   * words is on screen (0..1). `ready` is false until the first picture is on screen: the very first headline is not
   * typed before the hero can be seen. The scene it rests on is typed; a scene that has faded out is wiped so it types again next time.
   */
  update(dt: number, at: number, visible: number[], ready: boolean): void;
  /** the words of this scene are all typed */
  settled(scene: number): boolean;
}

export function createTypist(captions: HTMLElement[], onChar: (kind: TypeKind, ch: string, n: number) => void): Typist {
  const scenes: SceneType[] = captions.map((cap) => {
    const h = cap.querySelector<HTMLElement>('.hero__headline');
    const s = cap.querySelector<HTMLElement>('.hero__subline');
    if (!h || !s) throw new Error('hero caption without words');
    return { head: makeLine(h), sub: makeLine(s), phase: 'idle', t: 0, acc: 0, period: HEAD_STEP, n: 0 };
  });
  let first = true;

  const show = (l: Line) => {
    l.typed.data = l.chars.slice(0, l.shown).join('');
  };
  const caretOn = (l: Line, on: boolean) => l.caret.classList.toggle('is-on', on);
  const wipe = (sc: SceneType) => {
    sc.phase = 'idle';
    sc.t = sc.acc = sc.n = 0;
    for (const l of [sc.head, sc.sub]) {
      l.shown = 0;
      show(l);
      caretOn(l, false);
    }
  };
  const jitter = (base: number) => base * (0.7 + Math.random() * 0.7);

  return {
    update(dt, at, visible, ready) {
      scenes.forEach((sc, i) => {
        if (i !== at) {
          // gone from the screen: ready to be typed again
          if (sc.phase !== 'idle' && (visible[i] ?? 0) < 0.02) wipe(sc);
          return;
        }
        sc.t += dt;
        switch (sc.phase) {
          case 'idle':
            sc.phase = 'wait';
            sc.t = 0;
            break;
          case 'wait':
            // the opening scene waits for the picture to be on screen, so the words never run ahead of it
            if (first && !ready) sc.t = 0;
            if (sc.t >= (first ? FIRST_DELAY : DELAY)) {
              first = false;
              sc.phase = 'head';
              sc.t = sc.acc = 0;
              sc.period = jitter(HEAD_STEP);
              caretOn(sc.head, true);
            }
            break;
          case 'head':
          case 'sub': {
            const kind: TypeKind = sc.phase;
            const line = kind === 'head' ? sc.head : sc.sub;
            const step = kind === 'head' ? HEAD_STEP : SUB_STEP;
            sc.acc += dt;
            let changed = false;
            while (sc.acc >= sc.period && line.shown < line.chars.length) {
              sc.acc -= sc.period;
              sc.period = jitter(step);
              const ch = line.chars[line.shown++];
              sc.n++;
              changed = true;
              onChar(kind, ch, sc.n);
            }
            if (changed) show(line);
            if (line.shown >= line.chars.length) {
              sc.t = sc.acc = 0;
              if (kind === 'head') {
                sc.phase = 'gap';
              } else {
                sc.phase = 'done';
              }
            }
            break;
          }
          case 'gap':
            if (sc.t >= GAP) {
              sc.phase = 'sub';
              sc.t = sc.acc = 0;
              sc.period = jitter(SUB_STEP);
              caretOn(sc.head, false);
              caretOn(sc.sub, true);
            }
            break;
          case 'done':
            if (sc.t >= CARET_AFTER) caretOn(sc.sub, false);
            break;
        }
      });
    },
    settled(scene) {
      return scenes[scene]?.phase === 'done';
    },
  };
}

/**
 * On a wide screen the details sit in one line beside the headline. A line of text is as long as it is, so where the
 * room is short the details are set a little smaller until they fit (never below 14 px: then they take two lines).
 * Runs again whenever the stage changes size and once the fonts have arrived.
 */
export function fitWords(captions: HTMLElement[], stage: HTMLElement) {
  const wide = matchMedia('(min-width: 1000px)');
  const button = (stage.closest('.hero') ?? stage).querySelector<HTMLElement>('.hero__sound');
  const run = () => {
    const rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
    for (const cap of captions) {
      const copy = cap.querySelector<HTMLElement>('.hero__copy');
      const head = cap.querySelector<HTMLElement>('.hero__headline');
      const rule = cap.querySelector<HTMLElement>('.hero__rule');
      const sub = cap.querySelector<HTMLElement>('.hero__subline');
      if (!copy || !head || !rule || !sub) continue;
      sub.style.removeProperty('font-size');
      copy.classList.remove('is-wrapped');
      if (!wide.matches) continue;
      const gap = parseFloat(getComputedStyle(copy).columnGap) || 0;
      // the sound button lives at the end of the same row: keep clear of it
      const room = copy.clientWidth - (button?.offsetWidth ?? 3 * rem) - 1.75 * rem - head.offsetWidth - rule.offsetWidth - 2 * gap;
      const natural = sub.offsetWidth;
      if (natural <= room) continue;
      const base = parseFloat(getComputedStyle(sub).fontSize);
      const size = (base * room) / natural;
      if (size < 14) copy.classList.add('is-wrapped');
      else sub.style.fontSize = `${size.toFixed(2)}px`;
    }
  };
  new ResizeObserver(run).observe(stage);
  wide.addEventListener('change', run);
  addEventListener('resize', run);
  void document.fonts?.ready.then(run);
  run();
}
