import type { APIRoute } from 'astro';
import { buildFeed, SOCIAL_TEXT_ADVICE } from '../lib/social-feed';
import { buildNow } from '../lib/now';

/*
 * The list of published articles for the social posting script (scripts/telegram-post.php).
 * Public on purpose: it holds only what is already on the site, plus the short social text of each article.
 */
const files = {
  ...(import.meta.glob('../../content/news/**/*.md', { query: '?raw', import: 'default', eager: true }) as Record<string, string>),
  ...(import.meta.glob('../../content/blog/**/*.md', { query: '?raw', import: 'default', eager: true }) as Record<string, string>),
};

export const GET: APIRoute = () => {
  const feed = buildFeed(files, buildNow());
  for (const item of feed.items) {
    if ([...item.text].length > SOCIAL_TEXT_ADVICE) {
      console.warn(`[social-feed] ${item.id}: socialText is ${[...item.text].length} characters; keep it under ${SOCIAL_TEXT_ADVICE} or the Telegram post will be cut at the last full sentence.`);
    }
  }
  return new Response(JSON.stringify(feed, null, 1), {
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  });
};
