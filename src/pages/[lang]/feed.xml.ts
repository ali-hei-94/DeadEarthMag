import type { APIRoute } from 'astro';
import { locales, localizedPath, t, type Locale } from '../../lib/i18n';
import { allPosts } from '../../lib/posts';
import { factsFor, SLOTS } from '../../lib/facts';
import { site } from '../../lib/site';

/*
 * One RSS feed per language: /en/feed.xml, /fa/feed.xml, /ar/feed.xml. The newest 40 entries of that language: the articles (news and
 * the Saturday blog) and the daily Facts mixed, newest first. Each has its title, address, date, topic and summary (the whole article
 * stays on the site; a fact is short, so its full text and its source go into the feed). A fact links to its own line on the Facts page,
 * which opens by itself. Every page points to its language's feed from the <head> (BaseLayout.astro), and the footer links to it, so
 * readers' apps and search engines find it.
 */
export function getStaticPaths() {
  return locales.map((lang) => ({ params: { lang } }));
}

const LIMIT = 40;

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

interface Entry {
  at: Date;
  xml: string;
}

export const GET: APIRoute = ({ params }) => {
  const locale = (params.lang ?? 'en') as Locale;
  const dict = t(locale);
  const origin = site.url.replace(/\/$/, '');
  const home = origin + localizedPath(locale, '');

  const entries: Entry[] = allPosts(locale).map((p) => {
    const link = origin + p.href;
    const topic = p.kind === 'blog' ? dict.blog.title : dict.nav[p.category as keyof typeof dict.nav];
    return {
      at: p.publishAt,
      xml: `<item><title>${esc(p.title)}</title><link>${link}</link><guid isPermaLink="true">${link}</guid><pubDate>${p.publishAt.toUTCString()}</pubDate><category>${esc(topic)}</category><description>${esc(p.description)}</description></item>`,
    };
  });

  /* the facts: the link ends with #<section>-<number>, the same id the Facts page gives that fact (the number counts the section's facts from the first one) */
  const facts = factsFor(locale);
  const factsPage = origin + localizedPath(locale, 'facts');
  for (const slot of SLOTS) {
    const inSlot = facts.filter((f) => f.slot === slot); // newest first
    inSlot.forEach((f, i) => {
      const link = `${factsPage}#${slot}-${inSlot.length - i}`;
      const source = f.source ? ` (${dict.pages.factsSource}: ${f.sourceName || f.source})` : '';
      entries.push({
        at: f.publishAt,
        xml: `<item><title>${esc(f.title)}</title><link>${link}</link><guid isPermaLink="true">${link}</guid><pubDate>${f.publishAt.toUTCString()}</pubDate><category>${esc(dict.nav.facts)}</category><description>${esc(f.text + source)}</description></item>`,
      });
    });
  }

  entries.sort((a, b) => b.at.getTime() - a.at.getTime());
  const shown = entries.slice(0, LIMIT);
  const built = shown[0]?.at; // nothing yet: no build date either, so the file stays the same from build to build
  const xml =
    `<?xml version="1.0" encoding="UTF-8"?>\n` +
    `<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom"><channel>` +
    `<title>${esc(site.fullName)}</title><link>${home}</link><description>${esc(dict.meta.tagline)}</description>` +
    `<language>${locale}</language>${built ? `<lastBuildDate>${built.toUTCString()}</lastBuildDate>` : ''}` +
    `<atom:link href="${origin}/${locale}/feed.xml" rel="self" type="application/rss+xml"/>` +
    `${shown.map((e) => e.xml).join('')}</channel></rss>\n`;
  return new Response(xml, { headers: { 'Content-Type': 'application/rss+xml; charset=utf-8' } });
};
