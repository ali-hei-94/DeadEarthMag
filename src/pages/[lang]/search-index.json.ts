import type { APIRoute } from 'astro';
import { localizedPath, locales, t, type Locale } from '../../lib/i18n';
import { allPosts, postFiles } from '../../lib/posts';
import { factsFor } from '../../lib/facts';

/*
 * What the search in the header looks through: the pages, and the topics (the menu). Written when the site is
 * built, one file for every language. The articles are added from content/news and content/blog (src/lib/posts.ts).
 */
const pages = import.meta.glob('../../../content/pages/*.md', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;

export function getStaticPaths() {
  return locales.map((lang) => ({ params: { lang } }));
}

const front = (raw: string) => {
  const m = /^---\n([\s\S]*?)\n---\n?([\s\S]*)$/.exec(raw);
  const meta: Record<string, string> = {};
  for (const line of (m?.[1] ?? '').split('\n')) {
    const k = /^([A-Za-z]+):\s*(.*)$/.exec(line);
    if (k) meta[k[1]] = k[2].replace(/^["']|["']$/g, '');
  }
  return { meta, body: (m?.[2] ?? raw).replace(/[#*_>\[\]()`|-]/g, ' ').replace(/\s+/g, ' ').trim() };
};

/* the questions and answers of a page (donation, faq) are part of what the search looks through */
const questions = (raw: string) =>
  [...raw.matchAll(/^\s+(?:- )?(?:q|a):\s*"(.*)"\s*$/gm)].map((m) => m[1].replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')).join(' ');

export const GET: APIRoute = ({ params }) => {
  const locale = (params.lang ?? 'en') as Locale;
  const dict = t(locale);
  const items: { t: string; d: string; u: string; k: 'page' | 'topic'; x: string }[] = [];

  for (const key of ['intelligence', 'decentralized', 'sustainability', 'cosmos', 'robotics', 'blog'] as const) {
    items.push({ t: dict.nav[key], d: '', u: localizedPath(locale, key), k: 'topic', x: '' });
  }
  for (const [file, raw] of Object.entries(pages)) {
    const m = /\/([a-z-]+)\.([a-z]{2})\.md$/.exec(file);
    if (!m || m[2] !== locale) continue;
    const { meta, body } = front(raw);
    // the words of the daily facts belong to the Facts page
    const qa = m[1] === 'facts' ? factsFor(locale).map((f) => f.text).join(' ') : questions(raw);
    items.push({ t: meta.title ?? m[1], d: meta.description ?? '', u: localizedPath(locale, m[1] === 'donation' ? 'about/donation' : m[1]), k: 'page', x: qa ? `${body} ${qa}`.trim().slice(0, 8000) : body.slice(0, 1500) });
  }
  // the words of an article: its summary, the impact statement and the text (the first part of it)
  const written = new Map(postFiles(locale).map((f) => [f.post.href, `${f.extras.summary} ${f.extras.impactNotes} ${f.body}`]));
  for (const p of allPosts(locale)) {
    const words = (written.get(p.href) ?? p.description).replace(/[#*_>\[\]()`|-]/g, ' ').replace(/\s+/g, ' ').trim();
    items.push({ t: p.title, d: p.description, u: p.href, k: 'page', x: words.slice(0, 3000) });
  }
  return new Response(JSON.stringify(items), { headers: { 'Content-Type': 'application/json; charset=utf-8' } });
};
