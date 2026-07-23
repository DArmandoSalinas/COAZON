/** Small date helpers shared across COAZON. */

/** Local YYYY-MM-DD (not UTC) for the given date. */
export function localISODate(d: Date = new Date()): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/** Parse a "YYYY-MM-DD" string into a local-midnight Date, or null if invalid. */
export function parseISODateLocal(iso: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso.trim());
  if (!m) return null;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return Number.isNaN(d.getTime()) ? null : d;
}

/** Add `days` (may be negative) to a "YYYY-MM-DD" string; returns "YYYY-MM-DD". */
export function addDaysISO(iso: string, days: number): string {
  const base = parseISODateLocal(iso) ?? new Date();
  base.setDate(base.getDate() + days);
  return localISODate(base);
}

/**
 * Inclusive treatment length in days between two "YYYY-MM-DD" strings.
 * A course that starts and ends on the same day lasts 1 day.
 */
export function inclusiveDurationDays(startISO: string, endISO: string): number {
  const start = parseISODateLocal(startISO);
  const end = parseISODateLocal(endISO);
  if (!start || !end) return 0;
  const diff = Math.round((end.getTime() - start.getTime()) / 86_400_000);
  return diff + 1;
}

/**
 * Whole days from today until the given "YYYY-MM-DD" (local).
 * 0 = today, positive = in the future, negative = already past.
 */
export function daysUntilISO(iso: string): number {
  const target = parseISODateLocal(iso);
  if (!target) return 0;
  const start = new Date();
  start.setHours(0, 0, 0, 0);
  target.setHours(0, 0, 0, 0);
  return Math.round((target.getTime() - start.getTime()) / 86_400_000);
}
