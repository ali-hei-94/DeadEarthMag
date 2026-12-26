/*
 * The one picture of each inner page: shown in a part of the page with faded outlines (see pages.css).
 * `side` is the side of the page it sits on (it flips for right-to-left languages); `fx`/`fy` are the part of the picture
 * that is shown (percent) and `zoom` how close, so the same picture looks different on two pages.
 */
export interface PageArt {
  /** file name in public/assets/pages (without -900 / -1600 and .webp) */
  file: string;
  side: 'start' | 'end';
  fx: number;
  fy: number;
  zoom: number;
}

export const pageArt: Record<string, PageArt> = {
  about: { file: 'earth-green', side: 'end', fx: 50, fy: 50, zoom: 1.05 },
  donation: { file: 'city-river', side: 'end', fx: 62, fy: 52, zoom: 1.15 },
  contact: { file: 'city-clouds', side: 'start', fx: 42, fy: 48, zoom: 1.1 },
  privacy: { file: 'earth-dead', side: 'start', fx: 50, fy: 50, zoom: 1.05 },
  cookies: { file: 'city-slope', side: 'end', fx: 38, fy: 52, zoom: 1.25 },
  disclaimer: { file: 'city-clouds', side: 'end', fx: 82, fy: 40, zoom: 1.6 },
  subscribe: { file: 'earth-green', side: 'end', fx: 40, fy: 50, zoom: 1.35 },
  faq: { file: 'city-valley', side: 'end', fx: 28, fy: 50, zoom: 1.2 },
  terms: { file: 'city-valley', side: 'start', fx: 60, fy: 55, zoom: 1.3 },
  facts: { file: 'facts-book', side: 'end', fx: 50, fy: 55, zoom: 1.05 },
  // the five topics and the blog (the pages that list articles)
  intelligence: { file: 'city-clouds', side: 'end', fx: 60, fy: 45, zoom: 1.2 },
  decentralized: { file: 'city-river', side: 'end', fx: 40, fy: 55, zoom: 1.25 },
  sustainability: { file: 'earth-green', side: 'end', fx: 50, fy: 50, zoom: 1.2 },
  cosmos: { file: 'earth-dead', side: 'end', fx: 50, fy: 50, zoom: 1.3 },
  robotics: { file: 'city-valley', side: 'end', fx: 50, fy: 50, zoom: 1.3 },
  blog: { file: 'city-slope', side: 'end', fx: 50, fy: 50, zoom: 1.3 },
};

/**
 * The picture at the top of the five topic pages and the blog page (the lists of articles). Only those pages use it: an article keeps
 * the picture of its topic above (or its own heroImage). Files: public/assets/pages/topic-<name>-900.webp and -1600.webp.
 */
export const feedArt: Record<string, PageArt> = {
  intelligence: { file: 'topic-intelligence', side: 'end', fx: 50, fy: 50, zoom: 1 },
  decentralized: { file: 'topic-decentralized', side: 'end', fx: 50, fy: 50, zoom: 1 },
  sustainability: { file: 'topic-sustainability', side: 'end', fx: 50, fy: 50, zoom: 1 },
  cosmos: { file: 'topic-cosmos', side: 'end', fx: 50, fy: 32, zoom: 1 },
  robotics: { file: 'topic-robotics', side: 'end', fx: 50, fy: 50, zoom: 1 },
  blog: { file: 'topic-blog', side: 'end', fx: 50, fy: 50, zoom: 1 },
};

export const artUrl = (art: PageArt, w: 900 | 1600) => `/assets/pages/${art.file}-${w}.webp`;
