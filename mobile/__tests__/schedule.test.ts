import { addDaysISO, localISODate } from '../services/dates';
import {
  dailyTimesFor,
  IOS_NOTIFICATION_BUDGET,
  parseTime,
  planDoseReminders,
  reminderContent,
  selectWithinBudget,
  todaysSlots,
  treatmentStatus,
  wallClockFromScheduledFor,
  type PlannedReminder,
  type ScheduleMed,
} from '../services/schedule';

const med = (partial: Partial<ScheduleMed> & { id: number; name: string }): ScheduleMed => ({
  times: ['08:00'],
  schedule_type: 'daily',
  ...partial,
});

describe('parseTime / dailyTimesFor', () => {
  test('parseTime validates HH:MM', () => {
    expect(parseTime('08:30')).toEqual({ hour: 8, minute: 30 });
    expect(parseTime('25:00')).toBeNull();
    expect(parseTime('bad')).toBeNull();
  });

  test('every_x_hours expands across the day', () => {
    const times = dailyTimesFor(med({
      id: 1,
      name: 'X',
      schedule_type: 'every_x_hours',
      interval_hours: 8,
      times: ['06:00'],
    }));
    expect(times.map((t) => `${t.hour}:${t.minute}`)).toEqual(['6:0', '14:0', '22:0']);
  });
});

describe('todaysSlots', () => {
  // Wednesday 2026-07-22 (JS weekday 3 → our weekday 2)
  const wed = new Date(2026, 6, 22, 10, 0, 0);

  test('includes daily and fixed_times', () => {
    const slots = todaysSlots([
      med({ id: 1, name: 'A', schedule_type: 'daily', times: ['08:00'] }),
      med({ id: 2, name: 'B', schedule_type: 'fixed_times', times: ['09:00', '21:00'] }),
    ], wed);
    expect(slots.map((s) => s.key)).toEqual(['1-08:00', '2-09:00', '2-21:00']);
  });

  test('weekly only on matching weekday', () => {
    const on = todaysSlots([
      med({ id: 3, name: 'W', schedule_type: 'weekly', weekday: 2, times: ['10:00'] }),
    ], wed);
    expect(on).toHaveLength(1);
    const thu = new Date(2026, 6, 23, 10, 0, 0);
    expect(todaysSlots([
      med({ id: 3, name: 'W', schedule_type: 'weekly', weekday: 2, times: ['10:00'] }),
    ], thu)).toHaveLength(0);
  });

  test('wallClockFromScheduledFor keeps the stored HH:MM (not UTC-shifted)', () => {
    expect(wallClockFromScheduledFor('2026-08-26T08:00:00')).toEqual({ date: '2026-08-26', time: '08:00' });
    expect(wallClockFromScheduledFor('2026-08-26T08:00:00.000Z')).toEqual({ date: '2026-08-26', time: '08:00' });
    expect(wallClockFromScheduledFor('2026-08-26T08:00:00-06:00')).toEqual({ date: '2026-08-26', time: '08:00' });
  });

  test('skips meds before start_date or after end_date', () => {
    const day = new Date(2026, 7, 26, 10, 0, 0);
    expect(todaysSlots([
      med({ id: 1, name: 'Future', start_date: '2026-09-01', times: ['08:00'] }),
    ], day)).toHaveLength(0);
    expect(todaysSlots([
      med({ id: 2, name: 'Ended', end_date: '2026-08-20', times: ['08:00'] }),
    ], day)).toHaveLength(0);
    expect(todaysSlots([
      med({ id: 3, name: 'Active', start_date: '2026-08-01', end_date: '2026-08-31', times: ['08:00'] }),
    ], day)).toHaveLength(1);
  });
});

describe('treatmentStatus', () => {
  test('returns null for continuous meds', () => {
    expect(treatmentStatus(med({ id: 1, name: 'C', course_type: 'continuous' }))).toBeNull();
  });

  test('classifies relative to today', () => {
    const today = localISODate();
    expect(treatmentStatus(med({ id: 1, name: 'S', course_type: 'short', end_date: today }))?.labelKey)
      .toBe('meds.endsToday');
    expect(treatmentStatus(med({ id: 1, name: 'S', course_type: 'short', end_date: addDaysISO(today, 1) }))?.tone)
      .toBe('warning');
    expect(treatmentStatus(med({ id: 1, name: 'S', course_type: 'short', end_date: addDaysISO(today, -1) }))?.labelKey)
      .toBe('meds.ended');
  });
});

describe('reminder budget', () => {
  test('selectWithinBudget prefers today over future and respects cap', () => {
    const items: PlannedReminder[] = [
      { id: 'future', priority: 3, whenMs: 300, title: 'f', body: '' },
      { id: 'today-b', priority: 0, whenMs: 200, title: 't', body: '' },
      { id: 'end', priority: 1, whenMs: 150, title: 'e', body: '' },
      { id: 'today-a', priority: 0, whenMs: 100, title: 't', body: '' },
      { id: 'measure', priority: 2, whenMs: 250, title: 'm', body: '' },
    ];
    const picked = selectWithinBudget(items, 3);
    expect(picked.map((p) => p.id)).toEqual(['today-a', 'today-b', 'end']);
    expect(IOS_NOTIFICATION_BUDGET).toBe(60);
  });

  test('planDoseReminders skips past times and tags today as priority 0', () => {
    const now = new Date(2026, 6, 22, 12, 0, 0); // noon
    const planned = planDoseReminders(
      [med({ id: 1, name: 'A', schedule_type: 'fixed_times', times: ['08:00', '20:00'] })],
      {
        now,
        horizonDays: 2,
        titleFor: (m) => m.name,
        bodyFor: () => 'body',
        categoryId: 'coazon-dose',
      },
    );
    // 08:00 today is past → skipped; 20:00 today + both tomorrow remain.
    expect(planned).toHaveLength(3);
    expect(planned.filter((p) => p.priority === 0)).toHaveLength(1);
    expect(planned[0].data?.medication_id).toBe(1);
    expect(planned[0].categoryId).toBe('coazon-dose');
  });
});

describe('reminderContent', () => {
  it('omits categoryIdentifier and data when absent (iOS rejects nil)', () => {
    const c = reminderContent({ id: 'm', priority: 1, whenMs: 0, title: 'T', body: 'B' });
    expect(c).toEqual({ title: 'T', body: 'B', sound: true });
    expect('categoryIdentifier' in c).toBe(false);
    expect('data' in c).toBe(false);
  });

  it('keeps categoryIdentifier and data when present', () => {
    const c = reminderContent({
      id: 'd', priority: 0, whenMs: 0, title: 'T', body: 'B',
      categoryId: 'dose', data: { type: 'dose' },
    });
    expect(c.categoryIdentifier).toBe('dose');
    expect(c.data).toEqual({ type: 'dose' });
  });
});
