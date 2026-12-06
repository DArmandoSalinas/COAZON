/**
 * Refill estimate and the local "running low" reminder.
 *
 * Pure (no React Native, no notification APIs) so it is unit-tested.
 * The estimate is descriptive only: starting quantity minus doses marked as
 * taken. The reminder fires once per stock level, at REFILL_HOUR local time,
 * and only for medications where the person entered a quantity. Changing the
 * quantity (a refill) starts a new cycle.
 */
import type { PlannedReminder } from './schedule';

export const DEFAULT_REFILL_THRESHOLD = 7;
export const REFILL_HOUR = 10;
export const REFILL_PREFIX = 'coazon-refill';

export interface RefillMed {
  id: number;
  name: string;
  quantity?: number | null;
  doses_taken?: number | null;
  refill_threshold?: number | null;
  archived?: boolean;
}

/** medId -> the stock level we reminded about and when that reminder fires. */
export type RefillLog = Record<string, { q: number; at: number }>;

/** Estimated units left = starting quantity − doses taken. Null when no quantity was entered. */
export function remainingUnits(med: RefillMed): number | null {
  if (med.quantity == null) return null;
  return Math.max(0, med.quantity - (med.doses_taken ?? 0));
}

export function needsRefill(med: RefillMed): boolean {
  const left = remainingUnits(med);
  if (left == null) return false;
  return left <= (med.refill_threshold ?? DEFAULT_REFILL_THRESHOLD);
}

function nextRefillSlot(now: Date): number {
  const at = new Date(now);
  at.setHours(REFILL_HOUR, 0, 0, 0);
  if (at.getTime() <= now.getTime()) at.setDate(at.getDate() + 1);
  return at.getTime();
}

export function planRefillReminders(
  meds: RefillMed[],
  log: RefillLog,
  opts: { now: Date; title: string; bodyFor: (med: RefillMed, left: number) => string; atMs?: number },
): { plans: PlannedReminder[]; log: RefillLog } {
  const next: RefillLog = {};
  const plans: PlannedReminder[] = [];
  const nowMs = opts.now.getTime();
  for (const med of meds) {
    if (med.archived || !needsRefill(med) || med.quantity == null) continue;
    const key = String(med.id);
    const prev = log[key];
    const sameStock = !!prev && prev.q === med.quantity;
    if (sameStock && prev.at <= nowMs) {
      next[key] = prev; // already delivered for this stock level
      continue;
    }
    const at = sameStock ? prev.at : (opts.atMs ?? nextRefillSlot(opts.now));
    next[key] = { q: med.quantity, at };
    plans.push({
      id: `${REFILL_PREFIX}-${med.id}`,
      priority: 1,
      whenMs: at,
      title: opts.title,
      body: opts.bodyFor(med, remainingUnits(med) ?? 0),
    });
  }
  return { plans, log: next };
}
