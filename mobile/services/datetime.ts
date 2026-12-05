/**
 * Locale-aware date and time display.
 *
 * Dates follow the language the app is shown in (not the phone's language).
 * The phone's region is used only when it is a region of that language
 * (English on a UK phone reads "4 Dec", English on a Mexican phone reads
 * "Dec 4", as an English reader expects). The phone's 12/24-hour setting is
 * kept for times. Everything is shown in the phone's own time zone. Server
 * timestamps are UTC; a value without an offset is read as UTC so it never
 * shows up shifted.
 */
import { getCalendars, getLocales } from 'expo-localization';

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

/** Regions where each app language is a native date convention. */
const LANG_REGIONS: Record<AppLang, ReadonlySet<string>> = {
  en: new Set(['US', 'GB', 'CA', 'AU', 'NZ', 'IE', 'IN', 'ZA', 'SG', 'PH', 'NG', 'KE', 'JM', 'MT']),
  es: new Set([
    'MX', 'ES', 'US', 'AR', 'BO', 'CL', 'CO', 'CR', 'CU', 'DO', 'EC', 'GQ', 'GT', 'HN',
    'NI', 'PA', 'PE', 'PR', 'PY', 'SV', 'UY', 'VE',
  ]),
};

/**
 * BCP-47 tag built from the app language and the phone's region when that
 * region uses the language; otherwise the language's default region.
 */
export function intlLocale(lang: AppLang, region: string | null = deviceRegion()): string {
  const r = region && LANG_REGIONS[lang].has(region) ? region : DEFAULT_REGION[lang];
  return `${lang}-${r}`;
}

/** The phone's 12/24-hour preference, or null when unknown. */
export function deviceUses24h(): boolean | null {
  try {
    const v = getCalendars()?.[0]?.uses24hourClock;
    return typeof v === 'boolean' ? v : null;
  } catch {
    return null;
  }
}

/** Add the phone's clock preference to options that show an hour. */
export function withDeviceClock(
  opts: Intl.DateTimeFormatOptions | undefined,
  uses24h: boolean | null = deviceUses24h(),
): Intl.DateTimeFormatOptions | undefined {
  if (!opts || opts.hour === undefined || opts.hour12 !== undefined || opts.hourCycle !== undefined) return opts;
  if (uses24h == null) return opts;
  return { ...opts, hour12: !uses24h };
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
  return safe(d, lang, (loc) => d.toLocaleTimeString(loc, withDeviceClock(opts)), () => d.toTimeString().slice(0, 5));
}

export function formatDateTime(
  value: string | Date,
  lang: AppLang,
  opts: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' },
): string {
  const d = parseServerDate(value);
  return safe(d, lang, (loc) => d.toLocaleString(loc, withDeviceClock(opts)), () => d.toString());
}

/**
 * A calendar day stored as "YYYY-MM-DD" (no time, no zone), shown in the app
 * language. Read as a local day so it never slips to the day before.
 */
export function formatISODay(
  iso: string | null | undefined,
  lang: AppLang,
  opts: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short', year: 'numeric' },
): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec((iso ?? '').trim());
  if (!m) return iso ?? '';
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12, 0, 0);
  return formatDate(d, lang, opts) || iso || '';
}
