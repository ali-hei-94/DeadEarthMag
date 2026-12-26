/**
 * The daily facts (the Facts page). One file for each day and language:
 *   content/facts/<yyyy>/<mm>/<dd>.<lang>.md
 * Front matter: publishAt (ISO time, 12:00 UTC, Monday to Saturday), and three possible entries top, middle and bottom (Up, Ground, Down); a day fills only one, each with
 *   title (a few words), text (three sentences at most), source (the address of the source) and sourceName (what the link says).
 * A day in the future (or draft: true) is left out of the build; scripts/deploy.mjs stages it on the host
 * and it goes live at its time, like a scheduled article.
 */
import YAML from 'yaml';
import { buildNow } from './now';
import type { Locale } from './i18n';

export const SLOTS = ['top', 'middle', 'bottom'] as const;
export type Slot = (typeof SLOTS)[number];

export interface Fact {
  /** the day, yyyy-mm-dd */
  day: string;
  publishAt: Date;
  slot: Slot;
  /** the short title shown on the closed line (the text opens when it is clicked) */
  title: string;
  text: string;
  source: string;
  sourceName: string;
}

const files = import.meta.glob('../../content/facts/**/*.md', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;

const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '');

/** every published fact of one language, newest day first */
export function factsFor(locale: Locale): Fact[] {
  const now = buildNow();
  const out: Fact[] = [];
  for (const [path, raw] of Object.entries(files)) {
    const m = /\/(\d{4})\/(\d{2})\/(\d{2})\.([a-z]{2})\.md$/.exec(path.replace(/\\/g, '/'));
    if (!m || m[4] !== locale) continue;
    const block = /^---\r?\n([\s\S]*?)\r?\n---/.exec(raw);
    if (!block) continue;
    let fm: Record<string, any>;
    try {
      fm = (YAML.parse(block[1]) ?? {}) as Record<string, any>;
    } catch {
      continue;
    }
    if (fm.draft === true) continue;
    const at = new Date(String(fm.publishAt ?? ''));
    if (Number.isNaN(at.getTime()) || at > now) continue;
    for (const slot of SLOTS) {
      const f = fm[slot];
      const text = str(f?.text);
      if (!text) continue;
      out.push({ day: `${m[1]}-${m[2]}-${m[3]}`, publishAt: at, slot, title: str(f.title) || text.split(/(?<=[.!?؟])\s/)[0], text, source: str(f.source), sourceName: str(f.sourceName) });
    }
  }
  return out.sort((a, b) => b.publishAt.getTime() - a.publishAt.getTime());
}
