import {
  addDaysISO,
  daysUntilISO,
  inclusiveDurationDays,
  localISODate,
  parseISODateLocal,
} from '../services/dates';

describe('dates helpers', () => {
  test('localISODate formats YYYY-MM-DD', () => {
    expect(localISODate(new Date(2026, 6, 23))).toBe('2026-07-23');
  });

  test('parseISODateLocal rejects garbage', () => {
    expect(parseISODateLocal('nope')).toBeNull();
    expect(parseISODateLocal('2026/07/23')).toBeNull();
    expect(parseISODateLocal('')).toBeNull();
  });

  test('addDaysISO crosses month boundaries', () => {
    expect(addDaysISO('2026-01-30', 2)).toBe('2026-02-01');
  });

  test('inclusiveDurationDays counts start day', () => {
    expect(inclusiveDurationDays('2026-07-01', '2026-07-01')).toBe(1);
    expect(inclusiveDurationDays('2026-07-01', '2026-07-14')).toBe(14);
  });

  test('daysUntilISO is 0 for today', () => {
    const today = localISODate();
    expect(daysUntilISO(today)).toBe(0);
    expect(daysUntilISO(addDaysISO(today, 3))).toBe(3);
    expect(daysUntilISO(addDaysISO(today, -2))).toBe(-2);
  });
});
