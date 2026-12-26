/**
 * What the social posting script reads: every published article, one entry per language, with the short text the
 * Content session wrote for social media (`socialText`), the graphic of the Media session, the link and the hashtags.
 * Written when the site is built (src/pages/social-feed.json.ts) and read by scripts/telegram-post.php.
 *
 * Article files (see CURSOR-PROMPT.md, section 8):
 *   content/news/<yyyy>/<mm>/<dd>/<category>-<slug>.<lang>.md     -> /<lang>/<category>/<slug>/
 *   content/blog/<yyyy>/<week>/<slug>.<lang>.md                   -> /<lang>/blog/<slug>/
 * If the article pages use other addresses, change articleUrl() below, nothing else.
 */
import YAML from 'yaml';
import { site } from './site';
import { t, type Locale } from './i18n';

export interface FeedItem {
  id: string;
  kind: 'news' | 'blog';
  lang: Locale;
  publishAt: string;
  title: string;
  url: string;
  /** the short post text, written in the magazine's voice by the Content session; empty when it is not written yet */
  text: string;
  /** the Instagram caption (frontmatter `socialInstagram`, English only), shared to the Facebook Page too; empty when it is not written yet */
  instagram: string;
  /** the picture's alt text (frontmatter `imageAlt`) */
  alt: string;
  /** false (frontmatter `socialFacebook: false`) when the Facebook post is made or scheduled by hand: the script then leaves Facebook alone */
  facebook: boolean;
  /** networks the script must leave alone for this file because the post was made by hand (frontmatter `socialDone: true`, or a list such as `socialDone: [instagram, facebook]`): telegram, instagram, facebook */
  done: string[];
  /** the graphic made by the Media session (frontmatter `socialImage`, else `image`), a full address, or null */
  image: string | null;
  hashtags: string[];
}

const LOCALES = ['en', 'fa', 'ar'];
const NETWORKS = ['telegram', 'instagram', 'facebook'];
const CATEGORIES = site.categories.map((c) => c.slug);
const MAX_HASHTAGS = 5;
const BRAND = '#DeadEarth';
/** A post is one Telegram message (1024 characters under the graphic). With the link, address and hashtags about 300 characters are used, so the short text should stay under this. */
export const SOCIAL_TEXT_ADVICE = 700;

/** "data center" -> #DataCenter, "هوش مصنوعی" -> #هوش_مصنوعی (Telegram hashtags are letters, digits and underscores). */
export function hashtag(raw: string): string | null {
  const clean = String(raw ?? '').replace(/^#+/, '').trim();
  if (!clean) return null;
  const words = clean
    .split(/[\s‌‏_\-./]+/)
    .map((w) => w.replace(/[^\p{L}\p{N}\p{M}]/gu, ''))
    .filter(Boolean);
  if (!words.length) return null;
  const latin = /^[\x00-\x7F]+$/.test(clean);
  const joined = latin ? words.map((w) => w[0].toUpperCase() + w.slice(1)).join('') : words.join('_');
  return /^\p{N}+$/u.test(joined) ? null : `#${joined}`;
}

export function articleUrl(kind: 'news' | 'blog', lang: string, category: string, slug: string): string {
  return `${site.url}/${lang}/${kind === 'blog' ? 'blog' : category}/${slug}/`;
}

const absolute = (value: unknown): string | null => {
  const v = typeof value === 'string' ? value.trim() : '';
  if (/^https:\/\//i.test(v)) return v;
  if (v.startsWith('/')) return site.url + v;
  return null;
};

function parseFile(path: string, raw: string, now: Date): FeedItem | null {
  const file = /\/content\/(news|blog)\/(?:.+\/)?([^/]+)\.([a-z]{2})\.md$/.exec(path.replace(/\\/g, '/'));
  if (!file || !LOCALES.includes(file[3])) return null;
  const kind = file[1] as 'news' | 'blog';
  // Owner's rule (2026-10-30): the weekly (Saturday) article is NOT posted on Telegram, Instagram or Facebook. It gets its
  // own YouTube videos instead (social-kit/blog/<date>/youtube-*.md). Only the daily news goes into the feed.
  if (kind === 'blog') return null;
  const lang = file[3] as Locale;
  const block = /^---\r?\n([\s\S]*?)\r?\n---/.exec(raw);
  if (!block) return null;
  let fm: Record<string, unknown>;
  try {
    fm = (YAML.parse(block[1]) ?? {}) as Record<string, unknown>;
  } catch {
    return null;
  }
  if (fm.draft === true) return null;

  const at = new Date(String(fm.publishAt ?? ''));
  if (Number.isNaN(at.getTime()) || at > now) return null; // not published yet: the build leaves it out too

  const base = file[2];
  let category = '';
  let slug = base;
  if (kind === 'news') {
    category = String(fm.category ?? CATEGORIES.find((c) => base.startsWith(`${c}-`)) ?? '');
    if (!CATEGORIES.includes(category)) return null;
    if (slug.startsWith(`${category}-`)) slug = slug.slice(category.length + 1);
  }

  const dict = t(lang);
  const tags = Array.isArray(fm.tags) ? fm.tags : [];
  // the topic name first, then the article's own tags; the brand tag always closes the list
  const seen = new Set<string>([BRAND.toLowerCase()]);
  const hashtags: string[] = [];
  for (const w of [dict.nav[kind === 'blog' ? 'blog' : (category as 'intelligence')], ...tags]) {
    const h = hashtag(String(w));
    if (h && !seen.has(h.toLowerCase())) {
      seen.add(h.toLowerCase());
      hashtags.push(h);
    }
  }
  const final = [...hashtags.slice(0, MAX_HASHTAGS - 1), BRAND];

  const done = fm.socialDone === true ? NETWORKS : Array.isArray(fm.socialDone) ? NETWORKS.filter((n) => (fm.socialDone as unknown[]).some((x) => String(x).toLowerCase() === n)) : [];

  return {
    id: `${kind}:${slug}:${lang}`,
    kind,
    lang,
    publishAt: at.toISOString(),
    title: String(fm.title ?? slug),
    url: articleUrl(kind, lang, category, slug),
    text: typeof fm.socialText === 'string' ? fm.socialText.replace(/\r\n/g, '\n').trim() : '',
    instagram: typeof fm.socialInstagram === 'string' ? fm.socialInstagram.replace(/\r\n/g, '\n').trim() : '',
    alt: typeof fm.imageAlt === 'string' ? fm.imageAlt.trim() : '',
    facebook: fm.socialFacebook !== false,
    done,
    image: absolute(fm.socialImage) ?? absolute(fm.image),
    hashtags: final,
  };
}

export function buildFeed(files: Record<string, string>, now: Date = new Date()) {
  const items = Object.entries(files)
    .map(([path, raw]) => parseFile(path, raw, now))
    .filter((i): i is FeedItem => i !== null)
    .sort((a, b) => a.publishAt.localeCompare(b.publishAt) || a.id.localeCompare(b.id));
  return { items };
}
