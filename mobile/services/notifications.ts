/**
 * Local notification engine for COAZON medication + measurement reminders.
 *
 * Uses expo-notifications calendar triggers. On every plan change the caller
 * invokes syncMedicationReminders() which cancels COAZON-scheduled reminders
 * and reschedules from the current medication list, so the device always
 * matches the server state without duplicates.
 */
import * as Notifications from 'expo-notifications';
import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';
import { captureException } from './observability';
import { parseISODateLocal } from './dates';

try {
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: true,
      shouldSetBadge: false,
    }),
  });
} catch (e) {
  captureException(e, { area: 'notifications.handler' });
}

export type ScheduleType = 'fixed_times' | 'every_x_hours' | 'daily' | 'weekly' | 'custom';

export interface ReminderMed {
  id: number;
  name: string;
  dose: string;
  schedule_type: ScheduleType;
  times: string[];              // "HH:MM"
  interval_hours?: number | null;
  weekday?: number | null;      // 0=Mon .. 6=Sun (our model)
  is_injection?: boolean;
}

const MED_PREFIX = 'coazon-med';
const METRIC_PREFIX = 'coazon-metric';
const END_PREFIX = 'coazon-end';

/** Minimal translator shape (matches i18n `t`) so reminder copy is localized. */
export type Translator = (key: string, vars?: Record<string, string | number>) => string;

export async function ensurePermissions(t?: Translator): Promise<boolean> {
  try {
    const settings = await Notifications.getPermissionsAsync();
    let granted = settings.granted || settings.ios?.status === Notifications.IosAuthorizationStatus.PROVISIONAL;
    if (!granted) {
      const req = await Notifications.requestPermissionsAsync();
      granted = req.granted || req.ios?.status === Notifications.IosAuthorizationStatus.PROVISIONAL;
    }
    if (Platform.OS === 'android') {
      await Notifications.setNotificationChannelAsync('reminders', {
        name: t ? t('notif.channelName') : 'Recordatorios',
        importance: Notifications.AndroidImportance.HIGH,
      });
    }
    return granted;
  } catch (e) {
    captureException(e, { area: 'notifications.permissions' });
    return false;
  }
}

function parseTime(t: string): { hour: number; minute: number } | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec(t.trim());
  if (!m) return null;
  const hour = Number(m[1]);
  const minute = Number(m[2]);
  if (hour < 0 || hour > 23 || minute < 0 || minute > 59) return null;
  return { hour, minute };
}

/** Convert a medication schedule into a list of daily clock times. */
function dailyTimesFor(med: ReminderMed): { hour: number; minute: number }[] {
  if (med.schedule_type === 'every_x_hours' && med.interval_hours && med.interval_hours > 0) {
    const base = parseTime(med.times[0] || '08:00') ?? { hour: 8, minute: 0 };
    const out: { hour: number; minute: number }[] = [];
    for (let h = base.hour; h < 24; h += med.interval_hours) out.push({ hour: h, minute: base.minute });
    return out;
  }
  return med.times.map(parseTime).filter((x): x is { hour: number; minute: number } => x !== null);
}

/** Our weekday (0=Mon..6=Sun) -> expo weekday (1=Sun..7=Sat). */
function toExpoWeekday(w: number): number {
  return ((w + 1) % 7) + 1;
}

async function cancelByPrefix(prefix: string): Promise<void> {
  const scheduled = await Notifications.getAllScheduledNotificationsAsync();
  await Promise.all(
    scheduled
      .filter((n) => typeof n.identifier === 'string' && n.identifier.startsWith(prefix))
      .map((n) => Notifications.cancelScheduledNotificationAsync(n.identifier)),
  );
}

async function schedule(identifier: string, title: string, body: string, trigger: Notifications.NotificationTriggerInput): Promise<void> {
  await Notifications.scheduleNotificationAsync({
    identifier,
    content: { title, body, sound: true },
    trigger,
  });
}

/**
 * Cancel and reschedule all medication reminders from the current list.
 * Safe to call whenever medications change.
 */
export async function syncMedicationReminders(meds: ReminderMed[], t?: Translator): Promise<boolean> {
  try {
    const granted = await ensurePermissions(t);
    if (!granted) return false;
    await cancelByPrefix(MED_PREFIX);

    for (const med of meds) {
      const title = med.is_injection ? `💉 ${med.name}` : `💊 ${med.name}`;
      const body = med.dose
        ? (t ? t('notif.medDoseBody', { dose: med.dose }) : `Es hora de tu dosis: ${med.dose}`)
        : (t ? t('notif.medDoseBodyNoDose') : 'Es hora de tu dosis');

      if (med.schedule_type === 'weekly') {
        const time = parseTime(med.times[0] || '09:00') ?? { hour: 9, minute: 0 };
        const weekday = toExpoWeekday(med.weekday ?? 0);
        await schedule(
          `${MED_PREFIX}-${med.id}-w`,
          title,
          body,
          { type: Notifications.SchedulableTriggerInputTypes.WEEKLY, weekday, hour: time.hour, minute: time.minute },
        );
        continue;
      }

      const times = dailyTimesFor(med);
      let i = 0;
      for (const time of times) {
        await schedule(
          `${MED_PREFIX}-${med.id}-${i++}`,
          title,
          body,
          { type: Notifications.SchedulableTriggerInputTypes.DAILY, hour: time.hour, minute: time.minute },
        );
      }
    }
    return true;
  } catch (e) {
    captureException(e, { area: 'notifications.syncMedications' });
    return false;
  }
}

/** Schedule the doctor's morning/evening blood-pressure diary reminders.
 * Returns false when reminders were requested but notification permission was denied.
 */
export async function syncMeasurementReminders(
  opts: {
    enabled: boolean;
    morning?: string;   // "HH:MM"
    evening?: string;
  },
  t?: Translator,
): Promise<boolean> {
  try {
    await cancelByPrefix(METRIC_PREFIX);
    if (!opts.enabled) return true;
    const granted = await ensurePermissions(t);
    if (!granted) return false;

    const slots: [string, string][] = [];
    if (opts.morning) slots.push(['am', opts.morning]);
    if (opts.evening) slots.push(['pm', opts.evening]);

    for (const [key, raw] of slots) {
      const time = parseTime(raw);
      if (!time) continue;
      await schedule(
        `${METRIC_PREFIX}-${key}`,
        t ? t('notif.bpTitle') : '🩺 Medición de presión',
        key === 'am'
          ? (t ? t('notif.bpMorningBody') : 'Registra tu presión de la mañana (antes de medicamentos).')
          : (t ? t('notif.bpEveningBody') : 'Registra tu presión de la noche (antes de dormir).'),
        { type: Notifications.SchedulableTriggerInputTypes.DAILY, hour: time.hour, minute: time.minute },
      );
    }
    return true;
  } catch (e) {
    captureException(e, { area: 'notifications.syncMeasurements' });
    return false;
  }
}

// --- Treatment end-of-course reminders --------------------------------------

/** A medication as far as end-of-treatment reminders care. */
export interface TreatmentMed {
  id: number;
  name: string;
  course_type: string;        // 'short' | 'continuous'
  end_date?: string | null;   // "YYYY-MM-DD"
}

/** Per-medication end-reminder preference, stored on-device. */
export interface EndReminderPref {
  remind: boolean;
  leadDays: number;
}

export const DEFAULT_END_REMINDER: EndReminderPref = { remind: true, leadDays: 2 };

const END_PREFS_KEY = 'coazon.treatmentReminders';
/** Fire end-of-course reminders at this local hour (24h). */
const END_REMINDER_HOUR = 9;

async function readEndPrefs(): Promise<Record<string, EndReminderPref>> {
  try {
    const raw = await SecureStore.getItemAsync(END_PREFS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export async function getEndReminderPref(medId: number): Promise<EndReminderPref> {
  const all = await readEndPrefs();
  return { ...DEFAULT_END_REMINDER, ...(all[String(medId)] ?? {}) };
}

export async function setEndReminderPref(medId: number, pref: EndReminderPref): Promise<void> {
  try {
    const all = await readEndPrefs();
    all[String(medId)] = pref;
    await SecureStore.setItemAsync(END_PREFS_KEY, JSON.stringify(all));
  } catch (e) {
    captureException(e, { area: 'notifications.endPref.save' });
  }
}

async function scheduleAt(identifier: string, title: string, body: string, when: Date): Promise<void> {
  await Notifications.scheduleNotificationAsync({
    identifier,
    content: { title, body, sound: true },
    trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: when },
  });
}

/**
 * Cancel and reschedule end-of-treatment reminders for short-course meds that
 * have an end date. For each, we schedule (a) a heads-up `leadDays` before the
 * end and (b) a note on the final day — both prompting the patient to check
 * with their doctor whether to continue, extend, or stop. Past times are
 * skipped. Safe to call whenever medications change.
 */
export async function syncTreatmentEndReminders(meds: TreatmentMed[], t?: Translator): Promise<boolean> {
  try {
    await cancelByPrefix(END_PREFIX);

    const relevant = meds.filter((m) => m.course_type === 'short' && !!m.end_date);
    if (relevant.length === 0) return true;

    const prefs = await readEndPrefs();
    const now = Date.now();
    let scheduledAny = false;

    for (const med of relevant) {
      const pref = { ...DEFAULT_END_REMINDER, ...(prefs[String(med.id)] ?? {}) };
      if (!pref.remind) continue;

      const end = parseISODateLocal(med.end_date as string);
      if (!end) continue;

      const endDay = new Date(end);
      endDay.setHours(END_REMINDER_HOUR, 0, 0, 0);

      if (pref.leadDays > 0) {
        const lead = new Date(end);
        lead.setDate(lead.getDate() - pref.leadDays);
        lead.setHours(END_REMINDER_HOUR, 0, 0, 0);
        if (lead.getTime() > now) {
          await scheduleAt(
            `${END_PREFIX}-${med.id}-lead`,
            t ? t('notif.treatmentEndTitle') : '⏳ Tratamiento por terminar',
            t
              ? t('notif.treatmentEndLeadBody', { name: med.name, n: pref.leadDays })
              : `Tu tratamiento de ${med.name} termina pronto. Consulta a tu médico si debes continuar, extender o suspender.`,
            lead,
          );
          scheduledAny = true;
        }
      }

      if (endDay.getTime() > now) {
        await scheduleAt(
          `${END_PREFIX}-${med.id}-end`,
          t ? t('notif.treatmentEndTodayTitle') : '⏳ Último día de tratamiento',
          t
            ? t('notif.treatmentEndTodayBody', { name: med.name })
            : `Hoy es el último día de tu tratamiento de ${med.name}. Consulta a tu médico si debes continuar, extender o suspender.`,
          endDay,
        );
        scheduledAny = true;
      }
    }

    return scheduledAny;
  } catch (e) {
    captureException(e, { area: 'notifications.treatmentEnd' });
    return false;
  }
}

export async function cancelAllReminders(): Promise<void> {
  try {
    await cancelByPrefix(MED_PREFIX);
    await cancelByPrefix(METRIC_PREFIX);
    await cancelByPrefix(END_PREFIX);
  } catch (e) {
    captureException(e, { area: 'notifications.cancelAll' });
  }
}
