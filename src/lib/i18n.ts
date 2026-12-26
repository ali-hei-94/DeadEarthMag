import en from '../../i18n/en.json';
import fa from '../../i18n/fa.json';
import ar from '../../i18n/ar.json';

export const locales = ['en', 'fa', 'ar'] as const;
export type Locale = (typeof locales)[number];

export const defaultLocale: Locale = 'en';

export const rtlLocales: ReadonlySet<Locale> = new Set(['fa', 'ar']);

const dictionaries = { en, fa, ar } as const;

export type Dictionary = typeof en;

export function isLocale(value: string): value is Locale {
  return (locales as readonly string[]).includes(value);
}

export function getLocale(value: string | undefined): Locale {
  if (value && isLocale(value)) return value;
  return defaultLocale;
}

export function getDirection(locale: Locale): 'ltr' | 'rtl' {
  return rtlLocales.has(locale) ? 'rtl' : 'ltr';
}

export function t(locale: Locale): Dictionary {
  return dictionaries[locale];
}

export function localizedPath(locale: Locale, path = ''): string {
  const clean = path.replace(/^\/+|\/+$/g, '');
  return clean ? `/${locale}/${clean}/` : `/${locale}/`;
}

/** Swap the locale segment of a path while keeping the rest (Latin slugs). */
export function switchLocalePath(currentPath: string, nextLocale: Locale): string {
  const parts = currentPath.split('/').filter(Boolean);
  if (parts.length === 0) return `/${nextLocale}/`;
  if (isLocale(parts[0])) {
    parts[0] = nextLocale;
  } else {
    parts.unshift(nextLocale);
  }
  return `/${parts.join('/')}/`;
}

export function fill(template: string, vars: Record<string, string | number>): string {
  return template.replace(/\{(\w+)\}/g, (_, key: string) => String(vars[key] ?? ''));
}
