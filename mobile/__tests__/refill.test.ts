import { needsRefill, planRefillReminders, remainingUnits, REFILL_HOUR, type RefillMed } from '../services/refill';

const opts = (now: Date) => ({ now, title: 'Running low', bodyFor: (m: RefillMed, left: number) => `${left} left of ${m.name}` });
const med = (over: Partial<RefillMed> = {}): RefillMed => ({ id: 1, name: 'Losartan', quantity: 30, doses_taken: 25, refill_threshold: 7, ...over });

describe('refill estimate', () => {
  it('is null without a quantity and never negative', () => {
    expect(remainingUnits(med({ quantity: null }))).toBeNull();
    expect(remainingUnits(med({ quantity: 10, doses_taken: 40 }))).toBe(0);
  });

  it('uses the threshold the person set, default 7', () => {
    expect(needsRefill(med())).toBe(true); // 5 left <= 7
    expect(needsRefill(med({ refill_threshold: 3 }))).toBe(false);
    expect(needsRefill(med({ refill_threshold: null, doses_taken: 22 }))).toBe(false); // 8 left > 7
    expect(needsRefill(med({ refill_threshold: null, doses_taken: 23 }))).toBe(true); // 7 left
  });
});

describe('planRefillReminders', () => {
  const morning = new Date(2027, 0, 5, 8, 0);
  const evening = new Date(2027, 0, 5, 18, 0);

  it('schedules one reminder at 10:00 today, or tomorrow if it is past 10:00', () => {
    const a = planRefillReminders([med()], {}, opts(morning));
    expect(a.plans).toHaveLength(1);
    expect(new Date(a.plans[0].whenMs).getHours()).toBe(REFILL_HOUR);
    expect(new Date(a.plans[0].whenMs).getDate()).toBe(5);
    expect(a.plans[0].body).toBe('5 left of Losartan');
    const b = planRefillReminders([med()], {}, opts(evening));
    expect(new Date(b.plans[0].whenMs).getDate()).toBe(6);
  });

  it('keeps the same time across window rebuilds, then stays quiet once delivered', () => {
    const first = planRefillReminders([med()], {}, opts(morning));
    const again = planRefillReminders([med()], first.log, opts(new Date(2027, 0, 5, 9, 0)));
    expect(again.plans[0].whenMs).toBe(first.plans[0].whenMs);
    const after = planRefillReminders([med()], again.log, opts(new Date(2027, 0, 5, 11, 0)));
    expect(after.plans).toHaveLength(0);
    expect(after.log['1']).toEqual(first.log['1']);
  });

  it('starts a new cycle when the quantity changes (a refill)', () => {
    const delivered = { '1': { q: 30, at: new Date(2027, 0, 4, 10).getTime() } };
    const refilled = planRefillReminders([med({ quantity: 60, doses_taken: 55 })], delivered, opts(morning));
    expect(refilled.plans).toHaveLength(1);
    expect(refilled.log['1'].q).toBe(60);
  });

  it('skips archived meds, meds without quantity, and meds above the threshold; forgets them', () => {
    const log = { '2': { q: 30, at: 1 }, '3': { q: 30, at: 1 } };
    const r = planRefillReminders(
      [med({ id: 2, archived: true }), med({ id: 3, quantity: null }), med({ id: 4, doses_taken: 0 })],
      log,
      opts(morning),
    );
    expect(r.plans).toHaveLength(0);
    expect(r.log).toEqual({});
  });

  it('uses a stable id per medication', () => {
    expect(planRefillReminders([med({ id: 9 })], {}, opts(morning)).plans[0].id).toBe('coazon-refill-9');
  });
});
