/**
 * Helpers for backdating measurements.
 *
 * Patients often log at midnight (or days later). These helpers pick sensible
 * defaults and build a timezone-correct `measured_at` for the API.
 */
import { formatDate, type AppLang } from './datetime';
import { addDaysISO, localISODate, parseISODateLocal } from './dates';

export type DayPart = 'now' | 'am' | 'pm';

/** True roughly midnight–4:59 — "yesterday evening" is the usual intent. */
export function isLateNight(now: Date = new Date()): boolean {
  const h = now.getHours();
  return h >= 0 && h < 5;
}

export function defaultMorningHour(): number { return 8; }
export function defaultEveningHour(): number { return 20; }

/** Build an ISO-8601 timestamp in UTC from a local calendar day + clock time. */
export function buildMeasuredAtISO(
  dayISO: string,
  hour: number,
  minute: number = 0,
): string {
  const d = parseISODateLocal(dayISO);
  if (!d) return new Date().toISOString();
  d.setHours(hour, minute, 0, 0);
  return d.toISOString();
}

export interface WhenState {
  dayISO: string;
  part: DayPart;
  /** Used only when part === 'now'. */
  now: Date;
}

/** Smart default when opening the metric form. */
export function defaultWhenState(
  opts: { context?: 'am' | 'pm' | ''; date?: string; now?: Date; diary?: boolean } = {},
): WhenState {
  const now = opts.now ?? new Date();
  const today = localISODate(now);
  const late = isLateNight(now);
  // Glucose and weight are logged when measured: no AM/PM diary slots, no midnight catch-up.
  const diary = opts.diary !== false;

  if (opts.date && parseISODateLocal(opts.date)) {
    const part: DayPart = opts.context === 'am' ? 'am' : opts.context === 'pm' ? 'pm' : 'pm';
    return { dayISO: opts.date, part, now };
  }

  if (!diary) return { dayISO: today, part: 'now', now };

  // Midnight catch-up: evening diary almost always means *yesterday*.
  if (late && (opts.context === 'pm' || !opts.context)) {
    return { dayISO: addDaysISO(today, -1), part: 'pm', now };
  }
  if (opts.context === 'am') return { dayISO: today, part: 'am', now };
  if (opts.context === 'pm') return { dayISO: today, part: 'pm', now };

  // Midday → morning default feels wrong; evening → evening; else now.
  const h = now.getHours();
  if (h >= 5 && h < 12) return { dayISO: today, part: 'am', now };
  if (h >= 17) return { dayISO: today, part: 'pm', now };
  return { dayISO: today, part: 'now', now };
}

export function resolveMeasuredAt(when: WhenState): string {
  if (when.part === 'now') return when.now.toISOString();
  const hour = when.part === 'am' ? defaultMorningHour() : defaultEveningHour();
  const iso = buildMeasuredAtISO(when.dayISO, hour, 0);
  // "Evening" chosen at 6 p.m. must not save a reading two hours in the future.
  return new Date(iso).getTime() > when.now.getTime() ? when.now.toISOString() : iso;
}

export function resolveContext(when: WhenState): 'am' | 'pm' | '' {
  if (when.part === 'am') return 'am';
  if (when.part === 'pm') return 'pm';
  const h = when.now.getHours();
  if (h < 12) return 'am';
  if (h >= 17) return 'pm';
  return '';
}

/** Last N calendar days ending today (newest first) for the day strip. */
export function recentDayISOs(count = 14, now: Date = new Date()): string[] {
  const today = localISODate(now);
  const out: string[] = [];
  for (let i = 0; i < count; i++) out.push(addDaysISO(today, -i));
  return out;
}

export function formatDayChip(
  dayISO: string,
  t: (key: string, vars?: Record<string, string | number>) => string,
  now: Date = new Date(),
  lang: AppLang = 'es',
): string {
  const today = localISODate(now);
  if (dayISO === today) return t('metricForm.whenToday');
  if (dayISO === addDaysISO(today, -1)) return t('metricForm.whenYesterday');
  const d = parseISODateLocal(dayISO);
  if (!d) return dayISO;
  return formatDate(d, lang, { weekday: 'short', day: 'numeric', month: 'short' });
}

/**
 * Pull relative-day hints out of free text ("ayer", "anoche", "yesterday").
 * Returns null when the phrase has no timing cue.
 */
export function parseWhenFromText(
  raw: string,
  now: Date = new Date(),
): Partial<WhenState> | null {
  const text = raw
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
  if (!text) return null;
  const today = localISODate(now);

  if (/\b(anoche|last\s*night|ayer\s+noche|yesterday\s+evening|yesterday\s+night)\b/.test(text)) {
    return { dayISO: addDaysISO(today, -1), part: 'pm' };
  }
  if (/\b(ayer\s+manana|yesterday\s+morning)\b/.test(text)) {
    return { dayISO: addDaysISO(today, -1), part: 'am' };
  }
  if (/\b(ayer|yesterday)\b/.test(text)) {
    return { dayISO: addDaysISO(today, -1), part: isLateNight(now) ? 'pm' : 'pm' };
  }
  if (/\b(esta\s+manana|this\s+morning|hoy\s+manana)\b/.test(text)) {
    return { dayISO: today, part: 'am' };
  }
  if (/\b(esta\s+noche|esta\s+tarde|this\s+evening|tonight|hoy\s+noche)\b/.test(text)) {
    return { dayISO: today, part: 'pm' };
  }
  return null;
}
