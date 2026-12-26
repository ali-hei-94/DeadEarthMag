import siteConfig from '../../config/site.json';
import donateConfig from '../../config/donate.json';

export const site = siteConfig;
export const donate = donateConfig;

export type CategoryId =
  | 'intelligence'
  | 'decentralized'
  | 'sustainability'
  | 'cosmos'
  | 'robotics';

export const categorySlugs = site.categories.map((c) => c.slug);

export const legalSlugs = [
  'about',
  'contact',
  'privacy',
  'cookies',
  'disclaimer',
  'terms',
] as const;

export type LegalSlug = (typeof legalSlugs)[number];
