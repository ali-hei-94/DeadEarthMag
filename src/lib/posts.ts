/**
 * The published articles of a page (a category page or the blog page), newest first.
 *
 * Article files (see CURSOR-PROMPT.md, section 8; the same files the social feed reads):
 *   content/news/<yyyy>/<mm>/<dd>/<category>-<slug>.<lang>.md   -> /<lang>/<category>/<slug>/
 *   content/blog/<yyyy>/<week>/<slug>.<lang>.md                 -> /<lang>/blog/<slug>/
 * Front matter used by the cards: title, publishAt, image (a path on the site, or https), description, category (news), draft.
 * A file in the future or with draft: true is left out.
 *
 * DEADEARTH_SAMPLE=1 (a local design preview only, never the real build) fills every list with made-up articles
 * so the arrangement of the cards can be looked at before the first real article exists.
 */
import YAML from 'yaml';
import { site } from './site';
import { samplePosts } from './sample-posts';
import { buildNow } from './now';
import type { Locale } from './i18n';

export interface Post {
  kind: 'news' | 'blog';
  category: string;
  slug: string;
  title: string;
  description: string;
  image: string;
  publishAt: Date;
  minutes: number;
  href: string;
}

const files = {
  ...(import.meta.glob('../../content/news/**/*.md', { query: '?raw', import: 'default', eager: true }) as Record<string, string>),
  ...(import.meta.glob('../../content/blog/**/*.md', { query: '?raw', import: 'default', eager: true }) as Record<string, string>),
};

const CATEGORIES = site.categories.map((c) => c.slug);

/** the rest of an article's front matter, used by the article page (src/lib/articles.ts) */
export interface PostExtras {
  summary: string;
  /** the text of the browser tab and the search result (50-60 characters); when empty the title is used */
  metaTitle: string;
  author: string;
  /** who supervised the piece (news: the owner); shown as "Supervised by ..." */
  supervisor: string;
  imageAlt: string;
  /** the picture of this article's own heading (a path on the site); empty = the picture of its topic */
  heroImage: string;
  /** where the heading picture is centred, "x% y%" (e.g. "88% 60%"): on a phone only part of the picture shows, this keeps the subject in it; empty = the middle */
  heroFocus: string;
  tags: string[];
  /** certain | probable | estimate (the Planet Impact Statement's label), or '' */
  impactLabel: string;
  impactNotes: string;
  /** "ai" when the text is an AI translation (a small note is shown) */
  translationStatus: string;
}

export interface PostFile {
  post: Post;
  extras: PostExtras;
  path: string;
  /** the Markdown text of the article, without the front matter */
  body: string;
}

const text = (v: unknown) => (typeof v === 'string' ? v.trim() : '');

/** "assets/media/x.webp" and "public/assets/media/x.webp" both mean the site address /assets/media/x.webp */
const imagePath = (v: unknown) => {
  const s = text(v);
  if (!s || /^https?:\/\//i.test(s)) return s;
  return '/' + s.replace(/^\/+/, '').replace(/^public\//, '');
};

function read(path: string, raw: string, locale: Locale, now: Date): PostFile | null {
  const file = /\/content\/(news|blog)\/(?:.+\/)?([^/]+)\.([a-z]{2})\.md$/.exec(path.replace(/\\/g, '/'));
  if (!file || file[3] !== locale) return null;
  const kind = file[1] as 'news' | 'blog';
  const block = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/.exec(raw);
  if (!block) return null;
  let fm: Record<string, unknown>;
  try {
    fm = (YAML.parse(block[1]) ?? {}) as Record<string, unknown>;
  } catch {
    return null;
  }
  if (fm.draft === true) return null;
  const at = new Date(String(fm.publishAt ?? ''));
  if (Number.isNaN(at.getTime()) || at > now) return null;

  const base = file[2];
  let category = '';
  let slug = base;
  if (kind === 'news') {
    category = String(fm.category ?? CATEGORIES.find((c) => base.startsWith(`${c}-`)) ?? '');
    if (!CATEGORIES.includes(category)) return null;
    if (slug.startsWith(`${category}-`)) slug = slug.slice(category.length + 1);
  }
  const words = block[2].split(/\s+/).filter(Boolean).length;
  const summary = text(fm.summary);
  return {
    path,
    body: block[2],
    post: {
      kind,
      category,
      slug,
      title: String(fm.title ?? slug),
      // the Content session writes `summary`; `description` is accepted too
      description: text(fm.description) || summary,
      image: imagePath(fm.image),
      publishAt: at,
      minutes: Math.max(1, Math.round(words / 200)),
      href: `/${locale}/${kind === 'blog' ? 'blog' : category}/${slug}/`,
    },
    extras: {
      summary: summary || text(fm.description),
      metaTitle: text(fm.metaTitle),
      author: text(fm.author),
      supervisor: text(fm.supervisor),
      imageAlt: text(fm.imageAlt),
      heroImage: imagePath(fm.heroImage),
      heroFocus: /^\d{1,3}%\s+\d{1,3}%$/.test(text(fm.heroFocus)) ? text(fm.heroFocus) : '',
      tags: Array.isArray(fm.tags) ? fm.tags.map((x) => String(x)) : [],
      impactLabel: text(fm.impactLabel),
      impactNotes: text(fm.impactNotes),
      translationStatus: text(fm.translationStatus),
    },
  };
}

/** every published article file of one language (the real ones; the design preview has none), as read from disk */
export function postFiles(locale: Locale): PostFile[] {
  const now = buildNow();
  return Object.entries(files)
    .map(([path, raw]) => read(path, raw, locale, now))
    .filter((p): p is PostFile => p !== null);
}

/** the articles of one category (kind 'news' + its slug) or of the blog ('blog'), newest first */
export function postsFor(locale: Locale, where: string): Post[] {
  if (process.env.DEADEARTH_SAMPLE === '1') return samplePosts(locale, where);
  return postFiles(locale)
    .map((f) => f.post)
    .filter((p) => (where === 'blog' ? p.kind === 'blog' : p.kind === 'news' && p.category === where))
    .sort((a, b) => b.publishAt.getTime() - a.publishAt.getTime());
}

/** every article of one language, newest first (news of every topic and the blog) */
export function allPosts(locale: Locale): Post[] {
  const where = ['blog', ...CATEGORIES];
  return where.flatMap((w) => postsFor(locale, w)).sort((a, b) => b.publishAt.getTime() - a.publishAt.getTime());
}
