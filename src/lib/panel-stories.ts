/**
 * The words and pictures of the photographic panels (the home page's "Latest stories" and the "Read next" row under an article):
 * one entry per story, from the article's own heading picture (no words on it) or else the picture of its topic.
 */
import { feedArt, artUrl } from './page-art';
import { t, type Locale } from './i18n';
import type { PostFile } from './posts';

export interface PanelStory {
  href: string;
  title: string;
  summary: string;
  image: string;
  topic: string;
  date: string;
  iso: string;
  impact?: string;
  minutes: string;
  number: string;
  cta: string;
}

export function panelStories(locale: Locale, files: PostFile[]): PanelStory[] {
  const dict = t(locale);
  const l = dict.latest;
  const dateFmt = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', calendar: 'gregory', timeZone: 'UTC' });
  const two = new Intl.NumberFormat(locale, { minimumIntegerDigits: 2, useGrouping: false });
  const num = new Intl.NumberFormat(locale, { useGrouping: false });
  const impactName: Record<string, string> = {
    certain: dict.article.labelCertain,
    probable: dict.article.labelProbable,
    estimate: dict.article.labelEstimate,
  };

  return files.map((f, i) => {
    const p = f.post;
    const topic = p.kind === 'blog' ? 'blog' : p.category;
    return {
      href: p.href,
      title: p.title,
      summary: f.extras.summary || p.description,
      image: f.extras.heroImage || artUrl(feedArt[topic] ?? feedArt.blog, 1600),
      topic: p.kind === 'blog' ? dict.blog.title : dict.nav[topic as keyof typeof dict.nav],
      date: dateFmt.format(p.publishAt),
      iso: p.publishAt.toISOString(),
      impact: p.kind === 'news' ? impactName[f.extras.impactLabel] : undefined,
      minutes: dict.blog.readingTime.replace('{minutes}', num.format(p.minutes)),
      number: two.format(i + 1),
      cta: p.kind === 'blog' ? l.ctaBlog : l.ctaNews,
    };
  });
}
