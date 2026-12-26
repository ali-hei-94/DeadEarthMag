/**
 * The article pages: which pages exist, and what each one shows.
 *
 *   content/news/<yyyy>/<mm>/<dd>/<category>-<slug>.<lang>.md   -> /<lang>/<category>/<slug>/
 *   content/blog/<yyyy>/<week>/<slug>.<lang>.md                 -> /<lang>/blog/<slug>/
 *
 * An article that is not translated yet still gets a page in every language (so the language switcher never leads to a 404):
 * it shows the text in the language it exists in, with the "this translation is not ready" note, and search engines are told
 * to skip it (ArticlePage.astro). The cards on the topic pages list only the real translations (posts.ts).
 */
import { allPosts, postFiles, postsFor, type Post, type PostExtras } from './posts';
import { articleSample, sampleRoutes } from './sample-posts';
import { locales, type Locale } from './i18n';

export interface ArticleView {
  post: Post;
  extras: PostExtras;
  /** the language the text is written in; differs from the page's language when the page shows a fallback */
  textLocale: Locale;
  /** the article's body: the Markdown component, or ready HTML (design preview only) */
  Content?: any;
  html?: string;
}

export interface ArticleRoute {
  lang: Locale;
  kind: 'news' | 'blog';
  category: string;
  slug: string;
  /** the language the text comes from */
  from: Locale;
  /** the languages in which the article really exists */
  available: Locale[];
  /** when it went live (the sitemap's lastmod) */
  publishAt?: Date;
}

const modules = {
  ...(import.meta.glob('../../content/news/**/*.md', { eager: true }) as Record<string, { Content: any }>),
  ...(import.meta.glob('../../content/blog/**/*.md', { eager: true }) as Record<string, { Content: any }>),
};

const sample = () => process.env.DEADEARTH_SAMPLE === '1';
const key = (p: { kind: string; category: string; slug: string }) => `${p.kind}/${p.category}/${p.slug}`;

/** every page to build for one kind of article ('news' or 'blog'), in every language */
export function articleRoutes(kind: 'news' | 'blog'): ArticleRoute[] {
  if (sample()) return sampleRoutes(kind);
  const byKey = new Map<string, { post: Post; langs: Locale[] }>();
  for (const lang of locales) {
    for (const f of postFiles(lang)) {
      if (f.post.kind !== kind) continue;
      const k = key(f.post);
      const row = byKey.get(k) ?? { post: f.post, langs: [] };
      row.langs.push(lang);
      byKey.set(k, row);
    }
  }
  return [...byKey.values()].flatMap(({ post, langs }) =>
    locales.map((lang): ArticleRoute => ({
      lang,
      kind,
      category: post.category,
      slug: post.slug,
      from: langs.includes(lang) ? lang : langs.includes('en') ? 'en' : langs[0],
      available: langs,
      publishAt: post.publishAt,
    })),
  );
}

/** the article as one language holds it, or null */
export function loadArticle(from: Locale, kind: 'news' | 'blog', category: string, slug: string): ArticleView | null {
  if (sample()) return articleSample(from, kind, category, slug);
  const found = postFiles(from).find((f) => key(f.post) === `${kind}/${category}/${slug}`);
  if (!found) return null;
  return { post: found.post, extras: found.extras, textLocale: from, Content: modules[found.path]?.Content };
}

/** the article just before this one (older) and just after (newer), in the same topic or the blog */
export function neighbours(locale: Locale, post: Post): { older: Post | null; newer: Post | null } {
  const list = postsFor(locale, post.kind === 'blog' ? 'blog' : post.category); // newest first
  const i = list.findIndex((p) => p.slug === post.slug);
  if (i < 0) return { older: null, newer: null };
  return { older: list[i + 1] ?? null, newer: list[i - 1] ?? null };
}

/** up to `count` other articles to read next: the same topic first, then the newest of the others */
export function related(locale: Locale, post: Post, count = 3): Post[] {
  const same = postsFor(locale, post.kind === 'blog' ? 'blog' : post.category).filter((p) => p.slug !== post.slug);
  if (same.length >= count) return same.slice(0, count);
  const rest = allPosts(locale).filter((p) => p.slug !== post.slug && !same.includes(p));
  return [...same, ...rest].slice(0, count);
}
