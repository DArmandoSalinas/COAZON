/**
 * Locale-aware date and time display.
 *
 * Dates follow the language the app is shown in (not the phone's language),
 * keep the phone's region for details like the 12/24-hour clock, and are shown
 * in the phone's own time zone. Server timestamps are UTC; a value without an
 * offset is read as UTC so it never shows up shifted.
 */
import { getLocales } from 'expo-localization';

export type AppLang = 'es' | 'en';

const DEFAULT_REGION: Record<AppLang, string> = { es: 'MX', en: 'US' };

function deviceRegion(): string | null {
  try {
    const region = getLocales()?.[0]?.regionCode;
    return region && /^[A-Z]{2}$/.test(region) ? region : null;
  } catch {
    return null;
  }
}

/** BCP-47 tag built from the app language and, when known, the phone's region. */
export function intlLocale(lang: AppLang, region: string | null = deviceRegion()): string {
  return `${lang}-${region ?? DEFAULT_REGION[lang]}`;
}

const NAIVE_ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?$/;

/** Parse a server timestamp. Values with no offset are treated as UTC. */
export function parseServerDate(value: string | Date): Date {
  if (value instanceof Date) return value;
  const s = value.trim();
  return new Date(NAIVE_ISO.test(s) ? `${s}Z` : s);
}

function safe(d: Date, lang: AppLang, fn: (locale: string) => string, fallback: () => string): string {
  if (Number.isNaN(d.getTime())) return '';
  try {
    return fn(intlLocale(lang));
  } catch {
    try {
      return fn(lang === 'en' ? 'en-US' : 'es-MX');
    } catch {
      return fallback();
    }
  }
}

export function formatDate(value: string | Date, lang: AppLang, opts?: Intl.DateTimeFormatOptions): string {
  const d = parseServerDate(value);
  return safe(d, lang, (loc) => d.toLocaleDateString(loc, opts), () => d.toDateString());
}

export function formatTime(value: string | Date, lang: AppLang, opts: Intl.DateTimeFormatOptions = { hour: '2-digit', minute: '2-digit' }): string {
  const d = parseServerDate(value);
  return safe(d, lang, (loc) => d.toLocaleTimeString(loc, opts), () => d.toTimeString().slice(0, 5));
}

export function formatDateTime(
  value: string | Date,
  lang: AppLang,
  opts: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' },
): string {
  const d = parseServerDate(value);
  return safe(d, lang, (loc) => d.toLocaleString(loc, opts), () => d.toString());
}
