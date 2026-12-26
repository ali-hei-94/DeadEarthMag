/*
 * The choice at the start of the home page (markup in Hero.astro, look in styles/gate.css).
 *
 *   "story": the pressed card's light runs round it, the words lift off, the screen drains away from the top down and the Earth settles;
 *             then the hero starts on its first scene.
 *   "news":  the screen turns solid, the page jumps (unseen) to the latest stories, and the screen drains away there.
 *
 * html.de-gate is the "open" flag: the hero reads it to ignore the wheel, keys and swipes and to hold back the typing.
 */

const OPEN = 'de-gate';
/** px: the news lands a little below the top, so its first line clears the header bar */
const LAND = 24;

export function initGate() {
  const d = document.documentElement;
  const gate = document.querySelector<HTMLElement>('[data-gate]');
  if (!gate) return;
  if (!d.classList.contains(OPEN)) {
    gate.remove();
    return;
  }
  const latest = document.querySelector<HTMLElement>('[data-latest]');
  if (!latest) {
    // nothing to jump to (no stories yet): there is no choice to make
    d.classList.remove(OPEN);
    gate.remove();
    return;
  }
  (window as unknown as { __gateReady?: boolean }).__gateReady = true;

  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, calm ? Math.min(ms, 120) : ms));

  /* the gate starts exactly under the header, also after a turn of the phone or a menu that changes its height */
  const place = () => {
    const bar = document.querySelector<HTMLElement>('.site-header__inner') ?? document.querySelector<HTMLElement>('.site-header');
    if (bar) gate.style.setProperty('--gate-top', `${Math.round(bar.getBoundingClientRect().bottom)}px`);
  };
  addEventListener('resize', place);
  addEventListener('orientationchange', place);

  // keyboard: the screen takes the focus (no ring), so the first Tab lands on the first button
  gate.focus({ preventScroll: true });

  // a browser that cannot animate the drain (no @property) only fades the screen
  if (!('registerProperty' in CSS)) gate.classList.add('is-plain');

  let chosen = false;
  const choose = async (kind: 'story' | 'news', button: HTMLElement) => {
    if (chosen) return;
    chosen = true;
    gate.dataset.choice = kind;
    button.classList.add('is-chosen');
    gate.classList.add('is-closing');

    const finish = () => {
      d.classList.remove(OPEN, 'de-gate-settle');
      gate.remove();
      removeEventListener('resize', place);
      removeEventListener('orientationchange', place);
    };

    if (kind === 'story') {
      // the light runs round the card, the words lift off, then the screen drains away from the top and the Earth settles
      await wait(750);
      d.classList.add('de-gate-settle');
      gate.classList.add('is-reveal');
      // the scroll is freed (and the first words begin) as the screen is nearly gone
      await wait(1500);
      d.classList.remove(OPEN);
      await wait(1900);
      finish();
      return;
    }

    // news: the glass turns solid, the page jumps (unseen) to the latest stories, and the screen drains away there
    await wait(900);
    gate.classList.add('is-opaque');
    await wait(750);
    d.classList.remove(OPEN);
    // the bar tucks itself away when the page moves down: for this jump it stays where it is
    d.classList.add('de-gate-jump');
    scrollTo({ top: Math.max(0, scrollY + latest.getBoundingClientRect().top - LAND), behavior: 'instant' as ScrollBehavior });
    await wait(250);
    // the jump is done before the first frame of the reveal; the hero may still be settling behind the screen
    scrollTo({ top: Math.max(0, scrollY + latest.getBoundingClientRect().top - LAND), behavior: 'instant' as ScrollBehavior });
    document.querySelector('.site-header')?.classList.remove('is-tucked');
    requestAnimationFrame(() => requestAnimationFrame(() => d.classList.remove('de-gate-jump')));
    gate.classList.add('is-reveal');
    await wait(2500);
    finish();
    latest.setAttribute('tabindex', '-1');
    latest.focus({ preventScroll: true });
  };

  gate.querySelectorAll<HTMLElement>('[data-gate-choice]').forEach((button) => {
    button.addEventListener('click', () => void choose(button.dataset.gateChoice === 'news' ? 'news' : 'story', button));
  });
}
