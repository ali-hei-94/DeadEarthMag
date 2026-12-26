/**
 * The social networks of the magazine as thin line icons (24 x 24, drawn with currentColor: no background, no box).
 * Shared by the footer and the menu. `icon` is the inside of an <svg viewBox="0 0 24 24" fill="none" stroke="currentColor">.
 * The ORDER of this list is the order on the page: Facebook, YouTube, X, Instagram, Telegram, LinkedIn (owner, 2026-12-24).
 */
import { site } from './site';
import type { Locale } from './i18n';

export interface SocialIcon {
  key: 'Facebook' | 'YouTube' | 'X' | 'Instagram' | 'Telegram' | 'LinkedIn';
  href: string;
  icon: string;
}

export const socialIcons: SocialIcon[] = [
  {
    key: 'Facebook',
    href: site.social.facebook,
    icon: '<path d="M18 2h-3a5 5 0 0 0-5 5v3H7v4h3v8h4v-8h3l1-4h-4V7a1 1 0 0 1 1-1h3z"/>',
  },
  {
    key: 'YouTube',
    href: site.social.youtube,
    icon: '<path d="M22.2 7.2a2.6 2.6 0 0 0-1.8-1.8C18.8 5 12 5 12 5s-6.8 0-8.4.4A2.6 2.6 0 0 0 1.8 7.2C1.4 8.8 1.4 12 1.4 12s0 3.2.4 4.8a2.6 2.6 0 0 0 1.8 1.8C5.2 19 12 19 12 19s6.8 0 8.4-.4a2.6 2.6 0 0 0 1.8-1.8c.4-1.6.4-4.8.4-4.8s0-3.2-.4-4.8Z"/><path d="m9.9 15.1 5.4-3.1-5.4-3.1z"/>',
  },
  {
    key: 'X',
    href: site.social.x,
    // the X mark is a solid shape, drawn a little smaller so it weighs the same as the line icons
    icon: '<path transform="translate(2.6 2.6) scale(.78)" fill="currentColor" stroke="none" d="M18.901 1.153h3.68l-8.04 9.19L24 22.846h-7.406l-5.8-7.584-6.638 7.584H.474l8.6-9.83L0 1.154h7.594l5.243 6.932ZM17.61 20.644h2.039L6.486 3.24H4.298Z"/>',
  },
  {
    key: 'Instagram',
    href: site.social.instagram,
    icon: '<rect x="2.5" y="2.5" width="19" height="19" rx="5.2"/><circle cx="12" cy="12" r="4.2"/><path d="M17.6 6.4h.01"/>',
  },
  {
    key: 'Telegram',
    href: site.social.telegram,
    icon: '<path d="M21.5 2.5 10.6 13.4"/><path d="M21.5 2.5 14.6 21.5l-4-8.1-8.1-4z"/>',
  },
  {
    key: 'LinkedIn',
    href: site.social.linkedin,
    icon: '<path d="M16 8a6 6 0 0 1 6 6v7h-4v-7a2 2 0 0 0-2-2 2 2 0 0 0-2 2v7h-4v-7a6 6 0 0 1 6-6z"/><rect x="2" y="9" width="4" height="12"/><circle cx="4" cy="4" r="2"/>',
  },
];

/** The same icons for one page language: Telegram opens the channel of that language, the other networks are the same everywhere. */
export function socialIconsFor(locale: Locale): SocialIcon[] {
  const channels = site.social.telegramByLang as Record<string, string>;
  return socialIcons.map((item) => (item.key === 'Telegram' ? { ...item, href: channels[locale] ?? item.href } : item));
}
