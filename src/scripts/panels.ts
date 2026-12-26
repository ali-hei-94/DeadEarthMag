/*
 * The photographic panels (components/Panels.astro): the heading and the panels rise into view once, and the open panel changes by
 * itself every few seconds while the panels are on screen (a thin line along the open panel shows the time), and at once when a
 * panel is pointed at, focused or held with a finger.
 */

export function initPanels(root: HTMLElement) {
  const section = root.closest<HTMLElement>('section') ?? root.parentElement ?? root;
  const panels = [...root.querySelectorAll<HTMLElement>('.panel')];
  const motion = document.documentElement.classList.contains('de-motion');
  const TICK = 5600;
  root.style.setProperty('--tick', `${TICK}ms`);

  /* the heading and the panels rise into view once (only when the page uses motion) */
  const parts = [section.querySelector<HTMLElement>('.latest__head'), root].filter((x): x is HTMLElement => !!x);
  if ('IntersectionObserver' in window) {
    const rise = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (e.isIntersecting) {
            e.target.classList.add('is-in');
            rise.unobserve(e.target);
          }
        }
      },
      { rootMargin: '0px 0px -8% 0px', threshold: 0.12 },
    );
    parts.forEach((p) => rise.observe(p));
  } else {
    parts.forEach((p) => p.classList.add('is-in'));
  }

  /* which panel is open: the next one every few seconds while the section is on screen, and the one pointed at or focused */
  let current = 0;
  let visible = false;
  let paused = false;
  let timer = 0;
  const running = () => motion && visible && !paused && !document.hidden && panels.length > 1;
  const open = (i: number) => {
    current = i;
    panels.forEach((p, k) => p.classList.toggle('is-active', k === i));
  };
  const schedule = () => {
    clearTimeout(timer);
    root.classList.remove('is-playing');
    if (!running()) return;
    void root.offsetWidth; /* restart the line */
    root.classList.add('is-playing');
    timer = window.setTimeout(() => {
      open((current + 1) % panels.length);
      schedule();
    }, TICK);
  };
  /* a finger: holding a closed panel for a moment opens it; the first tap on a closed panel only opens it, and a tap on the open
     panel goes to the story. A swipe that scrolls the page cancels it. After a touch the automatic change waits a while. */
  let resume = 0;
  const settle = () => {
    window.clearTimeout(resume);
    resume = window.setTimeout(() => {
      paused = false;
      schedule();
    }, 9000);
  };
  panels.forEach((p, i) => {
    let hold = 0;
    p.addEventListener('mouseenter', () => {
      paused = true;
      open(i);
      schedule();
    });
    p.addEventListener('focus', () => {
      paused = true;
      open(i);
      schedule();
    });
    p.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'mouse') {
        p.dataset.firstTap = '';
        return;
      }
      p.dataset.firstTap = p.classList.contains('is-active') ? '' : '1';
      window.clearTimeout(hold);
      hold = window.setTimeout(() => {
        paused = true;
        open(i);
        schedule();
      }, 120);
    });
    const lift = () => {
      window.clearTimeout(hold);
      if (paused) settle();
    };
    p.addEventListener('pointerup', lift);
    p.addEventListener('pointercancel', lift);
    p.addEventListener('click', (e) => {
      if (p.dataset.firstTap === '1') {
        e.preventDefault();
        p.dataset.firstTap = '';
        paused = true;
        open(i);
        schedule();
        settle();
      }
    });
    /* holding a link on a phone would open its menu */
    p.addEventListener('contextmenu', (e) => {
      if (matchMedia('(hover: none)').matches) e.preventDefault();
    });
  });
  root.addEventListener('mouseleave', () => {
    paused = false;
    schedule();
  });
  root.addEventListener('focusout', (e) => {
    if (!root.contains(e.relatedTarget as Node | null)) {
      paused = false;
      schedule();
    }
  });
  document.addEventListener('visibilitychange', schedule);
  if ('IntersectionObserver' in window) {
    new IntersectionObserver(
      (entries) => {
        visible = entries.some((e) => e.isIntersecting);
        schedule();
      },
      { threshold: 0.35 },
    ).observe(root);
  }
}
