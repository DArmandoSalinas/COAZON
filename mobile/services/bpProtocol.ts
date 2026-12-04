/**
 * Morning / evening blood-pressure protocol.
 *
 * A midday reading without an explicit am/pm context does not complete
 * either slot — otherwise "two readings today" looks like a full diary.
 */
import { parseServerDate } from './datetime';

export type ProtocolPart = 'am' | 'pm';

export interface ProtocolReading {
  metric_key: string;
  context?: string | null;
  measured_at: string;
}

export function readingDayPart(entry: ProtocolReading): ProtocolPart | null {
  const ctx = (entry.context || '').trim().toLowerCase();
  if (ctx === 'am') return 'am';
  if (ctx === 'pm') return 'pm';
  const h = parseServerDate(entry.measured_at).getHours();
  if (Number.isNaN(h)) return null;
  if (h >= 5 && h < 12) return 'am';
  if (h >= 17) return 'pm';
  return null;
}

export function protocolSlotsForDay(
  entries: ProtocolReading[],
  dayISO: string,
  localDateOf: (d: Date) => string,
): { hasAm: boolean; hasPm: boolean } {
  const ofDay = entries.filter(
    (e) => e.metric_key === 'blood_pressure' && localDateOf(parseServerDate(e.measured_at)) === dayISO,
  );
  return {
    hasAm: ofDay.some((e) => readingDayPart(e) === 'am'),
    hasPm: ofDay.some((e) => readingDayPart(e) === 'pm'),
  };
}
