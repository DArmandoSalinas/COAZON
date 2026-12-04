/**
 * Pure schedule / treatment helpers.
 *
 * Kept free of React Native and notification APIs so unit tests can cover the
 * logic that drives today's doses, reminder windows, and treatment status.
 */
import { daysUntilISO, localISODate } from './dates';

export type ScheduleType = 'fixed_times' | 'every_x_hours' | 'daily' | 'weekly' | 'custom';

export interface ScheduleMed {
  id: number;
  name: string;
  dose?: string;
  schedule_type: ScheduleType | string;
  times: string[];
  interval_hours?: number | null;
  weekday?: number | null;
  is_injection?: boolean;
  course_type?: string;
  start_date?: string | null;
  end_date?: string | null;
}

export interface DoseSlot {
  key: string;
  medId: number;
  name: string;
  dose: string;
  time: string;
  isInjection: boolean;
}

export function parseTime(t: string): { hour: number; minute: number } | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec(t.trim());
  if (!m) return null;
  const hour = Number(m[1]);
  const minute = Number(m[2]);
  if (hour < 0 || hour > 23 || minute < 0 || minute > 59) return null;
  return { hour, minute };
}

/** Convert a medication schedule into a list of daily clock times. */
export function dailyTimesFor(med: ScheduleMed): { hour: number; minute: number }[] {
  if (med.schedule_type === 'every_x_hours' && med.interval_hours && med.interval_hours > 0) {
    const base = parseTime(med.times[0] || '08:00') ?? { hour: 8, minute: 0 };
    const out: { hour: number; minute: number }[] = [];
    for (let h = base.hour; h < 24; h += med.interval_hours) {
      out.push({ hour: h, minute: base.minute });
    }
    return out;
  }
  return med.times.map(parseTime).filter((x): x is { hour: number; minute: number } => x !== null);
}

/** Our weekday (0=Mon..6=Sun) -> JS getDay() (0=Sun..6=Sat). */
export function toJsWeekday(w: number): number {
  return (w + 1) % 7;
}

/** Our weekday (0=Mon..6=Sun) -> expo weekday (1=Sun..7=Sat). */
export function toExpoWeekday(w: number): number {
  return ((w + 1) % 7) + 1;
}

/** True when the medication should produce slots on this local calendar day. */
export function isMedActiveOn(med: ScheduleMed, day: Date = new Date()): boolean {
  const iso = localISODate(day);
  const start = med.start_date?.slice(0, 10);
  const end = med.end_date?.slice(0, 10);
  if (start && iso < start) return false;
  if (end && iso > end) return false;
  return true;
}

/** Wall-clock date + HH:MM as the client stored them (ignore UTC conversion). */
export function wallClockFromScheduledFor(
  scheduledFor: string,
): { date: string; time: string } | null {
  const m = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})/.exec(scheduledFor);
  if (!m) return null;
  return { date: m[1], time: m[2] };
}

/** Dose slots scheduled for a given local calendar day. */
export function todaysSlots(meds: ScheduleMed[], day: Date = new Date()): DoseSlot[] {
  const jsWeekday = day.getDay(); // 0=Sun
  const ourWeekday = (jsWeekday + 6) % 7; // 0=Mon
  const slots: DoseSlot[] = [];

  for (const med of meds) {
    if (!isMedActiveOn(med, day)) continue;
    const push = (time: string) =>
      slots.push({
        key: `${med.id}-${time}`,
        medId: med.id,
        name: med.name,
        dose: med.dose || '',
        time,
        isInjection: !!med.is_injection,
      });

    if (med.schedule_type === 'weekly') {
      if ((med.weekday ?? 0) === ourWeekday) push(med.times[0] || '09:00');
    } else if (med.schedule_type === 'every_x_hours' && med.interval_hours) {
      const base = med.times[0] || '08:00';
      const [h, m] = base.split(':').map(Number);
      for (let hh = h; hh < 24; hh += med.interval_hours) {
        push(`${String(hh).padStart(2, '0')}:${String(m || 0).padStart(2, '0')}`);
      }
    } else {
      (med.times.length ? med.times : ['08:00']).forEach(push);
    }
  }
  return slots.sort((a, b) => a.time.localeCompare(b.time));
}

export type TreatmentTone = 'neutral' | 'brand' | 'success' | 'warning' | 'danger';

export interface TreatmentStatus {
  labelKey: 'meds.ended' | 'meds.endsToday' | 'meds.endsInDay' | 'meds.endsInDays';
  vars?: Record<string, string | number>;
  tone: TreatmentTone;
}

/** Countdown status for a time-bound (short-course) treatment. */
export function treatmentStatus(med: ScheduleMed): TreatmentStatus | null {
  if (med.course_type !== 'short' || !med.end_date) return null;
  const d = daysUntilISO(med.end_date);
  if (d < 0) return { labelKey: 'meds.ended', tone: 'neutral' };
  if (d === 0) return { labelKey: 'meds.endsToday', tone: 'danger' };
  if (d === 1) return { labelKey: 'meds.endsInDay', tone: 'warning' };
  if (d <= 3) return { labelKey: 'meds.endsInDays', vars: { n: d }, tone: 'warning' };
  return { labelKey: 'meds.endsInDays', vars: { n: d }, tone: 'neutral' };
}

// --- Reminder budget (iOS ~64 pending notifications) -------------------------

/** Leave headroom under iOS's hard 64-pending-notification ceiling. */
export const IOS_NOTIFICATION_BUDGET = 60;

export type ReminderPriority = 0 | 1 | 2 | 3;
/** 0 = today's doses, 1 = end-of-course, 2 = measurement, 3 = future doses. */

export interface PlannedReminder {
  id: string;
  priority: ReminderPriority;
  /** Milliseconds since epoch — used to order within a priority band. */
  whenMs: number;
  title: string;
  body: string;
  categoryId?: string;
  data?: Record<string, string | number>;
}

/**
 * Notification content for a planned reminder. Optional fields are omitted
 * rather than sent as undefined: on iOS expo-notifications rejects a nil
 * categoryIdentifier ("Cannot cast 'nil'"), which silently dropped every
 * measurement and end-of-treatment reminder.
 */
export function reminderContent(item: PlannedReminder): {
  title: string;
  body: string;
  sound: boolean;
  categoryIdentifier?: string;
  data?: Record<string, string | number>;
} {
  return {
    title: item.title,
    body: item.body,
    sound: true,
    ...(item.categoryId ? { categoryIdentifier: item.categoryId } : {}),
    ...(item.data ? { data: item.data } : {}),
  };
}

/**
 * Keep the highest-priority reminders that fit in the budget.
 * Stable within a band by soonest-first, then id.
 */
export function selectWithinBudget(
  items: PlannedReminder[],
  budget: number = IOS_NOTIFICATION_BUDGET,
): PlannedReminder[] {
  return [...items]
    .sort((a, b) => a.priority - b.priority || a.whenMs - b.whenMs || a.id.localeCompare(b.id))
    .slice(0, Math.max(0, budget));
}

/**
 * Build DATE-trigger candidates for dose reminders over the next `horizonDays`
 * (including today). Weekly meds only fire on their weekday.
 */
export function planDoseReminders(
  meds: ScheduleMed[],
  opts: {
    now?: Date;
    horizonDays?: number;
    titleFor: (med: ScheduleMed) => string;
    bodyFor: (med: ScheduleMed) => string;
    categoryId?: string;
  },
): PlannedReminder[] {
  const now = opts.now ?? new Date();
  const horizon = opts.horizonDays ?? 7;
  const out: PlannedReminder[] = [];
  const todayISO = localISODate(now);

  for (let dayOffset = 0; dayOffset < horizon; dayOffset++) {
    const day = new Date(now);
    day.setHours(0, 0, 0, 0);
    day.setDate(day.getDate() + dayOffset);
    const dayISO = localISODate(day);
    const slots = todaysSlots(meds, day);

    for (const slot of slots) {
      const time = parseTime(slot.time);
      if (!time) continue;
      const when = new Date(day);
      when.setHours(time.hour, time.minute, 0, 0);
      if (when.getTime() <= now.getTime()) continue;

      const med = meds.find((m) => m.id === slot.medId);
      if (!med) continue;

      const scheduledFor = `${dayISO}T${slot.time}:00`;
      out.push({
        id: `coazon-med-${slot.medId}-${dayISO}-${slot.time}`,
        priority: dayISO === todayISO ? 0 : 3,
        whenMs: when.getTime(),
        title: opts.titleFor(med),
        body: opts.bodyFor(med),
        categoryId: opts.categoryId,
        data: {
          type: 'dose',
          medication_id: slot.medId,
          scheduled_for: scheduledFor,
        },
      });
    }
  }
  return out;
}
