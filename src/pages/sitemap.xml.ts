import type { APIRoute } from 'astro';
import { articleRoutes } from '../lib/articles';
import { locales, localizedPath, type Locale } from '../lib/i18n';
import { site } from '../lib/site';

/* Every page of the site in every language, each with the links to its other-language twins (hreflang). The articles are
 * listed in the languages they really exist in (a page that only repeats another language's text is left out).
 * The blog page and the five category pages are listed only once there is something on them: until the first
 * story or article exists they are empty pages, and search engines treat empty pages as low quality. */
const hasNews = Object.keys(import.meta.glob('../../content/news/**/*.md')).length > 0;
const hasBlog = Object.keys(import.meta.glob('../../content/blog/**/*.md')).length > 0;
const hasFacts = Object.keys(import.meta.glob('../../content/facts/**/*.md')).length > 0;
const paths = [
  '',
  'about',
  'about/donation',
  'contact',
  'subscribe',
  'faq',
  'privacy',
  'cookies',
  'disclaimer',
  'about/corrections',
  'terms',
  ...(hasBlog ? ['blog'] : []),
  ...(hasFacts ? ['facts'] : []),
  ...(hasNews ? site.categories.map((c) => c.slug) : []),
];

export const GET: APIRoute = () => {
  const origin = site.url.replace(/\/$/, '');
  const url = (lang: string, path: string) => origin + localizedPath(lang as (typeof locales)[number], path);
  const rows = paths.flatMap((path) =>
    locales.map((lang) => {
      const alts = [...locales.map((l) => `<xhtml:link rel="alternate" hreflang="${l}" href="${url(l, path)}"/>`), `<xhtml:link rel="alternate" hreflang="x-default" href="${url('en', path)}"/>`].join('');
      return `<url><loc>${url(lang, path)}</loc>${alts}</url>`;
    }),
  );
  const articles = [...articleRoutes('news'), ...articleRoutes('blog')]
    .filter((r) => r.from === r.lang)
    .map((r) => {
      const path = `${r.kind === 'blog' ? 'blog' : r.category}/${r.slug}`;
      const twins = r.available.map((l: Locale) => `<xhtml:link rel="alternate" hreflang="${l}" href="${url(l, path)}"/>`);
      twins.push(`<xhtml:link rel="alternate" hreflang="x-default" href="${url(r.available.includes('en') ? 'en' : r.available[0], path)}"/>`);
      const mod = r.publishAt instanceof Date && !Number.isNaN(r.publishAt.getTime()) ? `<lastmod>${r.publishAt.toISOString().slice(0, 10)}</lastmod>` : '';
      return `<url><loc>${url(r.lang, path)}</loc>${mod}${twins.join('')}</url>`;
    });
  rows.push(...articles);
  const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">${rows.join('')}</urlset>\n`;
  return new Response(xml, { headers: { 'Content-Type': 'application/xml; charset=utf-8' } });
};
