import { localISODate } from '../services/dates';
import { protocolSlotsForDay, readingDayPart } from '../services/bpProtocol';

describe('BP protocol slots', () => {
  test('explicit context wins over clock hour', () => {
    expect(readingDayPart({
      metric_key: 'blood_pressure', context: 'pm', measured_at: '2026-08-26T08:00:00',
    })).toBe('pm');
    expect(readingDayPart({
      metric_key: 'blood_pressure', context: 'am', measured_at: '2026-08-26T20:00:00',
    })).toBe('am');
  });

  test('midday without context does not complete morning or evening', () => {
    const midday = {
      metric_key: 'blood_pressure',
      context: '',
      measured_at: new Date(2026, 7, 26, 13, 0).toISOString(),
    };
    expect(readingDayPart(midday)).toBeNull();
  });

  test('two midday readings do not mark the day complete', () => {
    const entries = [
      { metric_key: 'blood_pressure', context: '', measured_at: new Date(2026, 7, 26, 10, 0).toISOString() },
      { metric_key: 'blood_pressure', context: '', measured_at: new Date(2026, 7, 26, 13, 5).toISOString() },
    ];
    const slots = protocolSlotsForDay(entries, '2026-08-26', localISODate);
    expect(slots.hasAm).toBe(true);
    expect(slots.hasPm).toBe(false);
  });

  test('morning + evening protocol readings complete the day', () => {
    const entries = [
      { metric_key: 'blood_pressure', context: 'am', measured_at: new Date(2026, 7, 26, 8, 0).toISOString() },
      { metric_key: 'blood_pressure', context: 'pm', measured_at: new Date(2026, 7, 26, 20, 0).toISOString() },
    ];
    const slots = protocolSlotsForDay(entries, '2026-08-26', localISODate);
    expect(slots).toEqual({ hasAm: true, hasPm: true });
  });
});
