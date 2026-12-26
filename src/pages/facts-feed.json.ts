import type { APIRoute } from 'astro';
import { existsSync } from 'node:fs';
import path from 'node:path';
import YAML from 'yaml';
import { site } from '../lib/site';
import { buildNow } from '../lib/now';

/*
 * The list of published Facts for the social posting script (scripts/facts-post.php).
 * One entry a day (Monday to Saturday), built from content/facts/<yyyy>/<mm>/<dd>.en.md. Public on purpose: it holds only what is already on the site.
 * The pictures are the files public/assets/media/fact-<yyyy-mm-dd>-story.jpg (Instagram and Facebook Story, 1080x1920) and
 * fact-<yyyy-mm-dd>-story-fb.jpg (Facebook Page Story, English only, optional: without it Facebook gets the same picture as Instagram) and
 * fact-<yyyy-mm-dd>-tg-<lang>.jpg (Telegram, 1080x1080); a picture that does not exist is null and the script leaves that network alone.
 * `socialDone` in the English fact file (a list such as [instagram, facebook]) tells the script that a network was posted by hand.
 */
const files = import.meta.glob('../../content/facts/**/*.en.md', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;

const LANGS = ['en', 'fa', 'ar'] as const;
const NETWORKS = ['telegram', 'instagram', 'facebook'];

const picture = (name: string): string | null =>
  existsSync(path.join(process.cwd(), 'public', 'assets', 'media', name)) ? `${site.url}/assets/media/${name}` : null;

export const GET: APIRoute = () => {
  const now = buildNow();
  const items: Record<string, unknown>[] = [];
  for (const [file, raw] of Object.entries(files)) {
    const m = /\/(\d{4})\/(\d{2})\/(\d{2})\.en\.md$/.exec(file.replace(/\\/g, '/'));
    const block = /^---\r?\n([\s\S]*?)\r?\n---/.exec(raw);
    if (!m || !block) continue;
    let fm: Record<string, any>;
    try {
      fm = (YAML.parse(block[1]) ?? {}) as Record<string, any>;
    } catch {
      continue;
    }
    const at = new Date(String(fm.publishAt ?? ''));
    if (fm.draft === true || Number.isNaN(at.getTime()) || at > now) continue;
    const day = `${m[1]}-${m[2]}-${m[3]}`;
    const done = (Array.isArray(fm.socialDone) ? fm.socialDone : fm.socialDone === true ? NETWORKS : []).map(String).filter((n: string) => NETWORKS.includes(n));
    items.push({
      id: `fact-${day}`,
      day,
      publishAt: at.toISOString().replace(/\.\d{3}Z$/, 'Z'),
      done,
      urls: Object.fromEntries(LANGS.map((l) => [l, `${site.url}/${l}/facts/`])),
      story: picture(`fact-${day}-story.jpg`),
      storyFacebook: picture(`fact-${day}-story-fb.jpg`),
      telegram: Object.fromEntries(LANGS.map((l) => [l, picture(`fact-${day}-tg-${l}.jpg`)])),
    });
  }
  items.sort((a, b) => String(a.publishAt).localeCompare(String(b.publishAt)));
  return new Response(JSON.stringify({ items }, null, 1), { headers: { 'Content-Type': 'application/json; charset=utf-8' } });
};
