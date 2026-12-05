/**
 * Keep a typed dose time as HH:MM on a number pad: digits only, colon added.
 * "2100" -> "21:00", "800" -> "8:00", "21:00? " -> "21:00".
 */
export function formatTimeInput(raw: string): string {
  const d = raw.replace(/\D/g, '').slice(0, 4);
  if (d.length <= 2) return d;
  return `${d.slice(0, d.length - 2)}:${d.slice(-2)}`;
}

/** "8:00" -> "08:00" before saving, so slots match stored wall-clock times. */
export function padTime(t: string): string {
  const m = /^(\d{1,2}):(\d{2})$/.exec(t.trim());
  return m ? `${m[1].padStart(2, '0')}:${m[2]}` : t.trim();
}
