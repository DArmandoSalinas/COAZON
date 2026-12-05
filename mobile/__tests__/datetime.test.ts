import { formatDate, formatISODay, intlLocale, parseServerDate, withDeviceClock } from '../services/datetime';

describe('datetime', () => {
  it('reads offset-less server timestamps as UTC', () => {
    expect(parseServerDate('2026-12-04T20:15:00').toISOString()).toBe('2026-12-04T20:15:00.000Z');
    expect(parseServerDate('2026-12-04T20:15:00.123456').getTime()).toBe(Date.UTC(2026, 11, 4, 20, 15, 0, 123));
    expect(parseServerDate('2026-12-04T20:15:00+00:00').toISOString()).toBe('2026-12-04T20:15:00.000Z');
    expect(parseServerDate('2026-12-04T14:15:00-06:00').toISOString()).toBe('2026-12-04T20:15:00.000Z');
  });

  it('builds the locale from the app language, not the phone language', () => {
    expect(intlLocale('es', 'US')).toBe('es-US');
    expect(intlLocale('en', 'GB')).toBe('en-GB');
    expect(intlLocale('es', 'AR')).toBe('es-AR');
    expect(intlLocale('es', null)).toBe('es-MX');
    expect(intlLocale('en', null)).toBe('en-US');
  });

  it('formats month names in the app language', () => {
    const d = new Date(2026, 0, 15, 12, 0, 0);
    expect(formatDate(d, 'es', { month: 'long' }).toLowerCase()).toContain('enero');
    expect(formatDate(d, 'en', { month: 'long' }).toLowerCase()).toContain('january');
  });

  it('ignores a phone region that does not use the app language', () => {
    // English on a Mexican phone reads month-first, as an English reader expects.
    expect(intlLocale('en', 'MX')).toBe('en-US');
    expect(intlLocale('es', 'DE')).toBe('es-MX');
    const d = new Date(2026, 11, 4, 12, 0, 0);
    expect(formatDate(d, 'en', { day: 'numeric', month: 'short' })).toMatch(/^Dec 4$/);
  });

  it('keeps the phone 12/24-hour setting only when an hour is shown', () => {
    expect(withDeviceClock({ hour: '2-digit', minute: '2-digit' }, true)).toEqual({ hour: '2-digit', minute: '2-digit', hour12: false });
    expect(withDeviceClock({ hour: '2-digit' }, false)).toEqual({ hour: '2-digit', hour12: true });
    expect(withDeviceClock({ month: 'short' }, true)).toEqual({ month: 'short' });
    expect(withDeviceClock({ hour: 'numeric', hour12: true }, true)).toEqual({ hour: 'numeric', hour12: true });
    expect(withDeviceClock(undefined, true)).toBeUndefined();
    expect(withDeviceClock({ hour: 'numeric' }, null)).toEqual({ hour: 'numeric' });
  });

  it('shows a stored calendar day without slipping a day', () => {
    expect(formatISODay('2026-12-10', 'en', { day: 'numeric', month: 'short' })).toBe('Dec 10');
    expect(formatISODay('2026-01-01', 'es', { day: 'numeric', month: 'long' })).toMatch(/^1 de enero$/);
    expect(formatISODay('not a date', 'es')).toBe('not a date');
    expect(formatISODay(null, 'en')).toBe('');
  });

  it('returns empty text for invalid input', () => {
    expect(formatDate('nope', 'es')).toBe('');
  });
});
