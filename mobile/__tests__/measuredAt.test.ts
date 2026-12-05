import {
  defaultWhenState,
  isLateNight,
  parseWhenFromText,
  resolveContext,
  resolveMeasuredAt,
} from '../services/measuredAt';

describe('measuredAt (late-night + backdating)', () => {
  test('isLateNight is true from midnight to 4:59', () => {
    expect(isLateNight(new Date(2026, 6, 24, 0, 3))).toBe(true);
    expect(isLateNight(new Date(2026, 6, 24, 4, 59))).toBe(true);
    expect(isLateNight(new Date(2026, 6, 24, 5, 0))).toBe(false);
    expect(isLateNight(new Date(2026, 6, 23, 23, 30))).toBe(false);
  });

  test('at 00:03 defaults evening log to yesterday PM', () => {
    const now = new Date(2026, 6, 24, 0, 3); // Fri Jul 24 2026 00:03 local
    const when = defaultWhenState({ context: 'pm', now });
    expect(when.dayISO).toBe('2026-07-23');
    expect(when.part).toBe('pm');

    const iso = resolveMeasuredAt(when);
    const d = new Date(iso);
    expect(d.getFullYear()).toBe(2026);
    expect(d.getMonth()).toBe(6);
    expect(d.getDate()).toBe(23);
    expect(d.getHours()).toBe(20);
  });

  test('explicit date param wins for catch-up', () => {
    const now = new Date(2026, 6, 24, 10, 0);
    const when = defaultWhenState({ date: '2026-07-20', context: 'am', now });
    expect(when.dayISO).toBe('2026-07-20');
    expect(when.part).toBe('am');
    expect(resolveContext(when)).toBe('am');
  });

  test('parseWhenFromText understands anoche / ayer / yesterday', () => {
    const now = new Date(2026, 6, 24, 9, 0);
    expect(parseWhenFromText('130/80 anoche', now)).toMatchObject({
      dayISO: '2026-07-23', part: 'pm',
    });
    expect(parseWhenFromText('presión 125/80 ayer', now)).toMatchObject({
      dayISO: '2026-07-23', part: 'pm',
    });
    expect(parseWhenFromText('130/80 yesterday morning', now)).toMatchObject({
      dayISO: '2026-07-23', part: 'am',
    });
  });

  test('a preset later today than now saves now, not a future time', () => {
    const now = new Date(2026, 11, 4, 18, 0);
    const d = new Date(resolveMeasuredAt({ dayISO: '2026-12-04', part: 'pm', now }));
    expect(d.getTime()).toBe(now.getTime());
    const past = new Date(resolveMeasuredAt({ dayISO: '2026-12-03', part: 'pm', now }));
    expect(past.getDate()).toBe(3);
    expect(past.getHours()).toBe(20);
  });
});

describe('defaultWhenState for glucose and weight', () => {
  it('uses now, even after midnight', () => {
    const now = new Date(2026, 11, 5, 1, 4);
    const when = defaultWhenState({ now, diary: false });
    expect(when.part).toBe('now');
    expect(when.dayISO).toBe('2026-12-05');
    expect(defaultWhenState({ now }).dayISO).toBe('2026-12-04');
  });
});
