/**
 * Local notification engine for COAZON.
 *
 * Medication doses, measurement reminders, and end-of-course heads-ups share
 * one scheduling budget (iOS caps pending notifications at ~64). Priority:
 * today's doses → end-of-course → measurement → future doses. The window is
 * rebuilt whenever medications change and on every app foreground.
 *
 * Dose notifications carry a "Taken" action that records the event without
 * opening the app (offline-safe via the dose queue).
 */
import * as Notifications from 'expo-notifications';
import * as SecureStore from './secureStore';
import { DEFAULT_HIDE_MED_NAMES, doseNotificationCopy } from '@/services/consentFlow';
import { AppState, Platform } from 'react-native';
import { captureException } from './observability';
import { parseISODateLocal } from './dates';
import {
  IOS_NOTIFICATION_BUDGET,
  planDoseReminders,
  reminderContent,
  selectWithinBudget,
  type PlannedReminder,
  type ScheduleMed,
} from './schedule';
import { recordDoseEventResilient } from './offlineQueue';
import { planRefillReminders, REFILL_PREFIX, type RefillLog } from './refill';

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
  times: string[];
  interval_hours?: number | null;
  weekday?: number | null;
  is_injection?: boolean;
  course_type?: string;
  end_date?: string | null;
  quantity?: number | null;
  doses_taken?: number | null;
  refill_threshold?: number | null;
  archived?: boolean;
}

const MED_PREFIX = 'coazon-med';
const METRIC_PREFIX = 'coazon-metric';
const END_PREFIX = 'coazon-end';
const DOSE_CATEGORY = 'coazon-dose';
const TAKEN_ACTION = 'TAKEN';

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

async function ensureDoseCategory(t?: Translator): Promise<void> {
  try {
    await Notifications.setNotificationCategoryAsync(DOSE_CATEGORY, [
      {
        identifier: TAKEN_ACTION,
        buttonTitle: t ? t('notif.takenAction') : 'Tomado',
        options: {
          opensAppToForeground: false,
        },
      },
    ]);
  } catch (e) {
    captureException(e, { area: 'notifications.category' });
  }
}

async function cancelByPrefix(prefix: string): Promise<void> {
  const scheduled = await Notifications.getAllScheduledNotificationsAsync();
  await Promise.all(
    scheduled
      .filter((n) => typeof n.identifier === 'string' && n.identifier.startsWith(prefix))
      .map((n) => Notifications.cancelScheduledNotificationAsync(n.identifier)),
  );
}

async function cancelAllCoazon(): Promise<void> {
  await cancelByPrefix(MED_PREFIX);
  await cancelByPrefix(METRIC_PREFIX);
  await cancelByPrefix(END_PREFIX);
  await cancelByPrefix(REFILL_PREFIX);
}

async function schedulePlanned(item: PlannedReminder): Promise<void> {
  await Notifications.scheduleNotificationAsync({
    identifier: item.id,
    content: reminderContent(item),
    trigger: {
      type: Notifications.SchedulableTriggerInputTypes.DATE,
      date: new Date(item.whenMs),
    },
  });
}

// --- Measurement prefs (persisted separately; re-applied into the budget) ---

const MEASURE_PREF_KEY = 'coazon.notif.measure';

export interface MeasurePrefs {
  enabled: boolean;
  morning: string;
  evening: string;
}

const DEFAULT_MEASURE: MeasurePrefs = { enabled: false, morning: '08:00', evening: '20:00' };

export async function getMeasurePrefs(): Promise<MeasurePrefs> {
  try {
    const raw = await SecureStore.getItemAsync(MEASURE_PREF_KEY);
    if (!raw) return { ...DEFAULT_MEASURE };
    return { ...DEFAULT_MEASURE, ...JSON.parse(raw) };
  } catch {
    return { ...DEFAULT_MEASURE };
  }
}

function planMeasurementReminders(prefs: MeasurePrefs, t?: Translator, now: Date = new Date()): PlannedReminder[] {
  if (!prefs.enabled) return [];
  const out: PlannedReminder[] = [];
  const slots: [string, string][] = [];
  if (/^([01]\d|2[0-3]):[0-5]\d$/.test(prefs.morning)) slots.push(['am', prefs.morning]);
  if (/^([01]\d|2[0-3]):[0-5]\d$/.test(prefs.evening)) slots.push(['pm', prefs.evening]);

  for (const [key, raw] of slots) {
    const [h, m] = raw.split(':').map(Number);
    // Schedule today's occurrence if still ahead, else tomorrow.
    for (let dayOffset = 0; dayOffset < 2; dayOffset++) {
      const when = new Date(now);
      when.setHours(0, 0, 0, 0);
      when.setDate(when.getDate() + dayOffset);
      when.setHours(h, m, 0, 0);
      if (when.getTime() <= now.getTime()) continue;
      const dayISO = `${when.getFullYear()}-${String(when.getMonth() + 1).padStart(2, '0')}-${String(when.getDate()).padStart(2, '0')}`;
      out.push({
        id: `${METRIC_PREFIX}-${key}-${dayISO}`,
        priority: 2,
        whenMs: when.getTime(),
        title: t ? t('notif.bpTitle') : '🩺 Medición de presión',
        body: key === 'am'
          ? (t ? t('notif.bpMorningBody') : 'Registra tu presión de la mañana (antes de medicamentos).')
          : (t ? t('notif.bpEveningBody') : 'Registra tu presión de la noche (antes de dormir).'),
      });
      break;
    }
  }
  return out;
}

// --- Treatment end-of-course reminders --------------------------------------

export interface TreatmentMed {
  id: number;
  name: string;
  course_type: string;
  end_date?: string | null;
}

export interface EndReminderPref {
  remind: boolean;
  leadDays: number;
}

export const DEFAULT_END_REMINDER: EndReminderPref = { remind: true, leadDays: 2 };

const END_PREFS_KEY = 'coazon.treatmentReminders';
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

function planTreatmentEndReminders(
  meds: TreatmentMed[],
  prefs: Record<string, EndReminderPref>,
  t?: Translator,
  now: Date = new Date(),
): PlannedReminder[] {
  const out: PlannedReminder[] = [];
  for (const med of meds.filter((m) => m.course_type === 'short' && !!m.end_date)) {
    const pref = { ...DEFAULT_END_REMINDER, ...(prefs[String(med.id)] ?? {}) };
    if (!pref.remind) continue;
    const end = parseISODateLocal(med.end_date as string);
    if (!end) continue;

    if (pref.leadDays > 0) {
      const lead = new Date(end);
      lead.setDate(lead.getDate() - pref.leadDays);
      lead.setHours(END_REMINDER_HOUR, 0, 0, 0);
      if (lead.getTime() > now.getTime()) {
        out.push({
          id: `${END_PREFIX}-${med.id}-lead`,
          priority: 1,
          whenMs: lead.getTime(),
          title: t ? t('notif.treatmentEndTitle') : '⏳ Tratamiento por terminar',
          body: t
            ? t('notif.treatmentEndLeadBody', { name: med.name, n: pref.leadDays })
            : `Tu tratamiento de ${med.name} termina pronto. Consulta a tu médico si debes continuar, extender o suspender.`,
        });
      }
    }

    const endDay = new Date(end);
    endDay.setHours(END_REMINDER_HOUR, 0, 0, 0);
    if (endDay.getTime() > now.getTime()) {
      out.push({
        id: `${END_PREFIX}-${med.id}-end`,
        priority: 1,
        whenMs: endDay.getTime(),
        title: t ? t('notif.treatmentEndTodayTitle') : '⏳ Último día de tratamiento',
        body: t
          ? t('notif.treatmentEndTodayBody', { name: med.name })
          : `Hoy es el último día de tu tratamiento de ${med.name}. Consulta a tu médico si debes continuar, extender o suspender.`,
      });
    }
  }
  return out;
}

// --- Refill ("running low") reminders ----------------------------------------

const REFILL_LOG_KEY = 'coazon.refillNotified';

async function readRefillLog(): Promise<RefillLog> {
  try {
    const raw = await SecureStore.getItemAsync(REFILL_LOG_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

async function writeRefillLog(log: RefillLog): Promise<void> {
  try {
    await SecureStore.setItemAsync(REFILL_LOG_KEY, JSON.stringify(log));
  } catch (e) {
    captureException(e, { area: 'notifications.refillLog.save' });
  }
}

// --- Unified refresh ---------------------------------------------------------

let _lastMeds: ReminderMed[] = [];
let _lastTranslator: Translator | undefined;
let _refreshing = false;

/**
 * Rebuild the entire reminder window under the iOS budget.
 * Safe to call frequently (foreground, after med edits, after prefs change).
 */
export async function refreshReminderWindow(meds?: ReminderMed[], t?: Translator): Promise<boolean> {
  if (meds) _lastMeds = meds;
  if (t) _lastTranslator = t;
  if (_refreshing) return true;
  _refreshing = true;
  try {
    const translator = _lastTranslator;
    const hideRaw = await SecureStore.getItemAsync('coazon.notif.hideMedNames').catch(() => null);
    const hideNames = hideRaw == null ? DEFAULT_HIDE_MED_NAMES : hideRaw !== '0';
    const granted = await ensurePermissions(translator);
    if (!granted) return false;

    await ensureDoseCategory(translator);
    await cancelAllCoazon();

    const now = new Date();
    const endPrefs = await readEndPrefs();
    const measurePrefs = await getMeasurePrefs();

    const dosePlans = planDoseReminders(_lastMeds as ScheduleMed[], {
      now,
      horizonDays: 7,
      categoryId: DOSE_CATEGORY,
      titleFor: (med) => {
        if (hideNames) return translator ? translator('notif.doseTitlePrivate') : doseNotificationCopy(med, true).title;
        return med.is_injection ? `💉 ${med.name}` : `💊 ${med.name}`;
      },
      bodyFor: (med) => {
        if (hideNames || !med.dose) {
          return translator ? translator('notif.medDoseBodyNoDose') : doseNotificationCopy(med, true).body;
        }
        return translator ? translator('notif.medDoseBody', { dose: med.dose }) : doseNotificationCopy(med, false).body;
      },
    });

    const endPlans = planTreatmentEndReminders(
      _lastMeds.map((m) => ({
        id: m.id,
        name: hideNames ? (translator ? translator('notif.hiddenMed') : 'tu medicamento') : m.name,
        course_type: m.course_type ?? 'continuous',
        end_date: m.end_date,
      })),
      endPrefs,
      translator,
      now,
    );
    const measurePlans = planMeasurementReminders(measurePrefs, translator, now);

    // Development builds only: fire the running-low reminder N seconds from now
    // so the real notification path can be checked without waiting for 10:00.
    const qaRefillSec = __DEV__ ? Number(process.env.EXPO_PUBLIC_QA_REFILL_IN_SEC || 0) : 0;
    const refill = planRefillReminders(_lastMeds, await readRefillLog(), {
      now,
      atMs: qaRefillSec > 0 ? now.getTime() + qaRefillSec * 1000 : undefined,
      title: translator ? translator('notif.refillTitle') : 'Quedan pocas dosis',
      bodyFor: (med, left) => {
        if (hideNames) return translator ? translator('notif.refillBodyPrivate') : 'Uno de tus medicamentos está por terminarse, según tus registros.';
        return translator ? translator('notif.refillBody', { n: left, name: med.name }) : `Quedan ${left} de ${med.name}, según tus registros.`;
      },
    });
    await writeRefillLog(refill.log);

    const selected = selectWithinBudget(
      [...dosePlans, ...endPlans, ...refill.plans, ...measurePlans],
      IOS_NOTIFICATION_BUDGET,
    );

    for (const item of selected) {
      try {
        await schedulePlanned(item);
      } catch (e) {
        captureException(e, { area: 'notifications.scheduleOne', id: item.id });
      }
    }
    return true;
  } catch (e) {
    captureException(e, { area: 'notifications.refreshWindow' });
    return false;
  } finally {
    _refreshing = false;
  }
}

/** @deprecated Prefer refreshReminderWindow — kept as a thin alias for call sites. */
export async function syncMedicationReminders(meds: ReminderMed[], t?: Translator): Promise<boolean> {
  return refreshReminderWindow(meds, t);
}

/**
 * Persist measurement prefs (SecureStore key unchanged) and rebuild the window.
 * Returns false when reminders were requested but permission was denied.
 */
export async function syncMeasurementReminders(
  opts: { enabled: boolean; morning?: string; evening?: string },
  t?: Translator,
): Promise<boolean> {
  try {
    const next: MeasurePrefs = {
      enabled: opts.enabled,
      morning: opts.morning || DEFAULT_MEASURE.morning,
      evening: opts.evening || DEFAULT_MEASURE.evening,
    };
    await SecureStore.setItemAsync(MEASURE_PREF_KEY, JSON.stringify(next));
    // Keep whatever dose plan we last knew; measurements layer into the budget.
    return refreshReminderWindow(undefined, t);
  } catch (e) {
    captureException(e, { area: 'notifications.syncMeasurements' });
    return false;
  }
}

/** @deprecated Prefer refreshReminderWindow — kept for medication-form call sites. */
export async function syncTreatmentEndReminders(meds: TreatmentMed[], t?: Translator): Promise<boolean> {
  // Merge into last-known med list when possible so dose reminders aren't wiped.
  if (meds.length && _lastMeds.length === 0) {
    _lastMeds = meds.map((m) => ({
      id: m.id,
      name: m.name,
      dose: '',
      schedule_type: 'daily' as ScheduleType,
      times: ['08:00'],
      course_type: m.course_type,
      end_date: m.end_date,
    }));
  } else {
    _lastMeds = _lastMeds.map((m) => {
      const upd = meds.find((x) => x.id === m.id);
      return upd ? { ...m, course_type: upd.course_type, end_date: upd.end_date, name: upd.name } : m;
    });
  }
  return refreshReminderWindow(undefined, t);
}

/** Device-only reminder settings. Cleared when the account is deleted. */
export async function clearLocalReminderPrefs(): Promise<void> {
  for (const key of [MEASURE_PREF_KEY, END_PREFS_KEY, REFILL_LOG_KEY, 'coazon.notif.hideMedNames']) {
    try { await SecureStore.deleteItemAsync(key); } catch { /* ignore */ }
  }
}

export async function cancelAllReminders(): Promise<void> {
  try {
    await cancelAllCoazon();
    _lastMeds = [];
  } catch (e) {
    captureException(e, { area: 'notifications.cancelAll' });
  }
}

// --- "Taken" action handler --------------------------------------------------

let _responseSub: Notifications.Subscription | null = null;
let _appStateSub: { remove: () => void } | null = null;

/**
 * Register notification response + foreground refresh listeners once.
 * Call from the root layout after auth is available.
 */
export function startNotificationListeners(t?: Translator): () => void {
  if (t) _lastTranslator = t;

  if (!_responseSub) {
    _responseSub = Notifications.addNotificationResponseReceivedListener((response) => {
      void handleNotificationResponse(response);
    });
  }

  if (!_appStateSub) {
    _appStateSub = AppState.addEventListener('change', (state) => {
      if (state === 'active' && _lastMeds.length > 0) {
        void refreshReminderWindow(undefined, _lastTranslator);
      }
    });
  }

  return () => {
    _responseSub?.remove();
    _responseSub = null;
    _appStateSub?.remove();
    _appStateSub = null;
  };
}

async function handleNotificationResponse(
  response: Notifications.NotificationResponse,
): Promise<void> {
  try {
    if (response.actionIdentifier !== TAKEN_ACTION) return;
    const data = response.notification.request.content.data as {
      type?: string;
      medication_id?: number | string;
      scheduled_for?: string;
    } | undefined;
    if (!data || data.type !== 'dose' || data.medication_id == null || !data.scheduled_for) return;
    const medication_id = Number(data.medication_id);
    if (!Number.isFinite(medication_id)) return;
    await recordDoseEventResilient({
      medication_id,
      scheduled_for: String(data.scheduled_for),
      status: 'taken',
    });
  } catch (e) {
    captureException(e, { area: 'notifications.takenAction' });
  }
}
