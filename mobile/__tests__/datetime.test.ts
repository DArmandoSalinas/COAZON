import { formatDate, intlLocale, parseServerDate } from '../services/datetime';

describe('datetime', () => {
  it('reads offset-less server timestamps as UTC', () => {
    expect(parseServerDate('2026-12-04T20:15:00').toISOString()).toBe('2026-12-04T20:15:00.000Z');
    expect(parseServerDate('2026-12-04T20:15:00.123456').getTime()).toBe(Date.UTC(2026, 11, 4, 20, 15, 0, 123));
    expect(parseServerDate('2026-12-04T20:15:00+00:00').toISOString()).toBe('2026-12-04T20:15:00.000Z');
    expect(parseServerDate('2026-12-04T14:15:00-06:00').toISOString()).toBe('2026-12-04T20:15:00.000Z');
  });

  it('builds the locale from the app language, not the phone language', () => {
    expect(intlLocale('es', 'US')).toBe('es-US');
    expect(intlLocale('en', 'MX')).toBe('en-MX');
    expect(intlLocale('es', null)).toBe('es-MX');
    expect(intlLocale('en', null)).toBe('en-US');
  });

  it('formats month names in the app language', () => {
    const d = new Date(2026, 0, 15, 12, 0, 0);
    expect(formatDate(d, 'es', { month: 'long' }).toLowerCase()).toContain('enero');
    expect(formatDate(d, 'en', { month: 'long' }).toLowerCase()).toContain('january');
  });

  it('returns empty text for invalid input', () => {
    expect(formatDate('nope', 'es')).toBe('');
  });
});
