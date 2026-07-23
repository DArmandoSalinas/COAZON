import { useCallback, useMemo, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { Card, EmptyState, SectionHeader } from '@/components/ui';
import { ProgressRing } from '@/components/charts';
import { HeartLogo } from '@/components/HeartLogo';
import { useLang } from '@/i18n';
import {
  getAppointments,
  getDoseEvents,
  getMedications,
  getMetricEntries,
  recordDoseEvent,
  type Appointment,
  type Medication,
  type MetricEntry,
} from '@/services/api';
import { Colors, Radius, Shadows, Spacing, Typography } from '@/constants/theme';
import { localISODate } from '@/services/dates';
import { notifySuccess, tapMedium } from '@/services/haptics';

interface DoseSlot {
  key: string;
  medId: number;
  name: string;
  dose: string;
  time: string;
  isInjection: boolean;
}

function todaysSlots(meds: Medication[]): DoseSlot[] {
  const today = new Date();
  const jsWeekday = (today.getDay() + 6) % 7; // 0=Mon..6=Sun
  const slots: DoseSlot[] = [];

  for (const med of meds) {
    const push = (time: string) =>
      slots.push({ key: `${med.id}-${time}`, medId: med.id, name: med.name, dose: med.dose, time, isInjection: med.is_injection });

    if (med.schedule_type === 'weekly') {
      if ((med.weekday ?? 0) === jsWeekday) push(med.times[0] || '09:00');
    } else if (med.schedule_type === 'every_x_hours' && med.interval_hours) {
      const base = med.times[0] || '08:00';
      const [h, m] = base.split(':').map(Number);
      for (let hh = h; hh < 24; hh += med.interval_hours) push(`${String(hh).padStart(2, '0')}:${String(m || 0).padStart(2, '0')}`);
    } else {
      (med.times.length ? med.times : ['08:00']).forEach(push);
    }
  }
  return slots.sort((a, b) => a.time.localeCompare(b.time));
}

function daysUntil(iso: string): number {
  const target = new Date(iso);
  const start = new Date();
  start.setHours(0, 0, 0, 0);
  const t = new Date(target);
  t.setHours(0, 0, 0, 0);
  return Math.round((t.getTime() - start.getTime()) / 86_400_000);
}

export default function Today() {
  const { t } = useLang();
  const router = useRouter();
  const [meds, setMeds] = useState<Medication[]>([]);
  const [entries, setEntries] = useState<MetricEntry[]>([]);
  const [appointments, setAppointments] = useState<Appointment[]>([]);
  const [takenKeys, setTakenKeys] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadError, setLoadError] = useState(false);

  const dateLabel = useMemo(
    () => new Date().toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' }),
    [],
  );
  const greeting = useMemo(() => {
    const h = new Date().getHours();
    if (h < 12) return t('today.greetingMorning');
    if (h < 19) return t('today.greetingAfternoon');
    return t('today.greetingEvening');
  }, [t]);

  const load = useCallback(() => {
    const today = localISODate();
    return Promise.all([getMedications(), getMetricEntries(undefined, 30), getDoseEvents(200), getAppointments()])
      .then(([m, e, events, appts]) => {
        setMeds(m);
        setEntries(e);
        setAppointments(appts);
        const taken = new Set<string>();
        for (const ev of events) {
          if (ev.scheduled_for.startsWith(today) && ev.status === 'taken') {
            const time = ev.scheduled_for.slice(11, 16);
            taken.add(`${ev.medication_id}-${time}`);
          }
        }
        setTakenKeys(taken);
        setLoadError(false);
      })
      .catch(() => setLoadError(true))
      .finally(() => setLoading(false));
  }, []);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  const refresh = useCallback(async () => {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  }, [load]);

  const slots = useMemo(() => todaysSlots(meds), [meds]);
  const takenCount = useMemo(() => slots.filter((s) => takenKeys.has(s.key)).length, [slots, takenKeys]);
  const allDone = slots.length > 0 && takenCount === slots.length;
  const nextSlot = useMemo(() => slots.find((s) => !takenKeys.has(s.key)) ?? null, [slots, takenKeys]);

  const markTaken = async (slot: DoseSlot) => {
    tapMedium();
    setTakenKeys((prev) => new Set(prev).add(slot.key));
    try {
      const scheduledFor = `${localISODate()}T${slot.time}:00`;
      await recordDoseEvent({ medication_id: slot.medId, scheduled_for: scheduledFor, status: 'taken' });
      notifySuccess();
    } catch {
      setTakenKeys((prev) => { const n = new Set(prev); n.delete(slot.key); return n; });
    }
  };

  // Today's BP protocol: morning + evening readings (matches the doctor's diary).
  // Compare in local time — `new Date` converts tz-aware server timestamps.
  const today = localISODate();
  const bpToday = entries.filter(
    (e) => e.metric_key === 'blood_pressure' && localISODate(new Date(e.measured_at)) === today,
  );
  const hasAm = bpToday.some((e) => e.context === 'am') || bpToday.some((e) => !e.context && new Date(e.measured_at).getHours() < 12);
  const hasPm = bpToday.some((e) => e.context === 'pm') || bpToday.some((e) => !e.context && new Date(e.measured_at).getHours() >= 12);

  const lastBP = entries.filter((e) => e.metric_key === 'blood_pressure').slice(-1)[0];
  const lastWeight = entries.filter((e) => e.metric_key === 'weight').slice(-1)[0];

  const nextAppointment = useMemo(() => {
    const upcoming = appointments
      .map((a) => ({ a, d: daysUntil(a.scheduled_at) }))
      .filter((x) => x.d >= 0 && x.d <= 14)
      .sort((x, y) => x.d - y.d);
    return upcoming[0] ?? null;
  }, [appointments]);

  const appointmentLabel = nextAppointment
    ? nextAppointment.d === 0
      ? t('today.appointmentToday')
      : nextAppointment.d === 1
        ? t('today.appointmentTomorrow')
        : t('today.appointmentIn', { n: nextAppointment.d })
    : '';

  return (
    <SafeAreaView style={styles.screen} edges={['top']}>
      <ScrollView
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={Colors.primary} />}
      >
        <View style={styles.header}>
          <View style={styles.headerText}>
            <Text style={styles.greeting}>{greeting}</Text>
            <Text style={styles.date}>{dateLabel}</Text>
          </View>
          <HeartLogo size={44} animated={false} />
        </View>

        {loadError ? (
          <Pressable onPress={() => { setLoading(true); load(); }} style={styles.errorBanner} accessibilityRole="button">
            <Ionicons name="cloud-offline-outline" size={20} color={Colors.warning} />
            <Text style={styles.errorBannerText}>{t('common.loadError')}</Text>
            <Ionicons name="refresh" size={18} color={Colors.warning} />
          </Pressable>
        ) : null}

        {nextAppointment ? (
          <Pressable onPress={() => router.push('/studies')} style={({ pressed }) => [styles.apptChip, pressed && styles.pressed]}>
            <Ionicons name="calendar-outline" size={18} color={Colors.info} />
            <Text style={styles.apptText} numberOfLines={1}>
              {appointmentLabel}
              {nextAppointment.a.title ? ` · ${nextAppointment.a.title}` : ''}
            </Text>
            <Ionicons name="chevron-forward" size={16} color={Colors.info} />
          </Pressable>
        ) : null}

        {slots.length > 0 ? (
          <Card style={styles.heroCard}>
            <ProgressRing value={slots.length ? takenCount / slots.length : 0} size={92} stroke={9} color={allDone ? Colors.success : Colors.primary}>
              {allDone ? (
                <Ionicons name="checkmark" size={34} color={Colors.success} />
              ) : (
                <Text style={styles.ringLabel}>{takenCount}/{slots.length}</Text>
              )}
            </ProgressRing>
            <View style={styles.heroBody}>
              {allDone ? (
                <>
                  <Text style={styles.heroTitle}>{t('today.allDoneTitle')}</Text>
                  <Text style={styles.heroSub}>{t('today.allDoneBody')}</Text>
                </>
              ) : (
                <>
                  <Text style={styles.heroKicker}>{t('today.todayProgress')}</Text>
                  <Text style={styles.heroTitle}>{t('today.dosesOf', { taken: takenCount, total: slots.length })}</Text>
                  {nextSlot ? (
                    <Text style={styles.heroSub}>
                      {t('today.nextUp')}: <Text style={styles.heroNext}>{nextSlot.time} · {nextSlot.name}</Text>
                    </Text>
                  ) : null}
                </>
              )}
            </View>
          </Card>
        ) : null}

        <SectionHeader title={t('today.todaysDoses')} />
        {slots.length === 0 ? (
          <Card>
            <EmptyState
              icon="medical-outline"
              message={loading ? t('common.loading') : meds.length > 0 ? t('today.noDoses') : t('today.emptyStateSetup')}
            />
            {!loading && meds.length === 0 ? (
              <Pressable onPress={() => router.push('/medication-form')} style={styles.emptyCta} accessibilityRole="button">
                <Ionicons name="add-circle" size={20} color={Colors.primary} />
                <Text style={styles.emptyCtaText}>{t('today.addFirstMed')}</Text>
              </Pressable>
            ) : null}
          </Card>
        ) : (
          <View style={styles.doseList}>
            {slots.map((slot) => {
              const taken = takenKeys.has(slot.key);
              return (
                <Pressable
                  key={slot.key}
                  onPress={() => !taken && markTaken(slot)}
                  accessibilityRole="button"
                  accessibilityLabel={`${slot.time} ${slot.name}${taken ? ` — ${t('today.taken')}` : ''}`}
                >
                  <Card style={[styles.doseCard, taken && styles.doseCardTaken]}>
                    <Text style={[styles.doseTime, taken && styles.doseTimeTaken]}>{slot.time}</Text>
                    <View style={styles.doseBody}>
                      <Text style={[styles.doseName, taken && styles.doseNameTaken]}>
                        {slot.name}{slot.dose ? ` · ${slot.dose}` : ''}
                      </Text>
                      {slot.isInjection ? <Text style={styles.doseSub}>{t('medForm.formInjection')}</Text> : null}
                    </View>
                    <Ionicons
                      name={taken ? 'checkmark-circle' : 'ellipse-outline'}
                      size={28}
                      color={taken ? Colors.success : Colors.textTertiary}
                    />
                  </Card>
                </Pressable>
              );
            })}
          </View>
        )}

        <SectionHeader title={t('today.pendingMeasurements')} />
        {hasAm && hasPm ? (
          <Card style={styles.measureDoneCard}>
            <Ionicons name="checkmark-circle" size={22} color={Colors.success} />
            <Text style={styles.measureDoneText}>{t('today.measurementsDone')}</Text>
          </Card>
        ) : (
          <View style={styles.measureRow}>
            {!hasAm ? (
              <Pressable
                style={styles.measureWrap}
                onPress={() => router.push({ pathname: '/metric-form', params: { metric: 'blood_pressure', context: 'am' } })}
              >
                <Card style={styles.measureCard}>
                  <Ionicons name="sunny-outline" size={22} color={Colors.warning} />
                  <Text style={styles.measureLabel}>{t('today.logMorningBp')}</Text>
                  <Ionicons name="add-circle-outline" size={20} color={Colors.primary} />
                </Card>
              </Pressable>
            ) : null}
            {!hasPm ? (
              <Pressable
                style={styles.measureWrap}
                onPress={() => router.push({ pathname: '/metric-form', params: { metric: 'blood_pressure', context: 'pm' } })}
              >
                <Card style={styles.measureCard}>
                  <Ionicons name="moon-outline" size={22} color={Colors.info} />
                  <Text style={styles.measureLabel}>{t('today.logEveningBp')}</Text>
                  <Ionicons name="add-circle-outline" size={20} color={Colors.primary} />
                </Card>
              </Pressable>
            ) : null}
          </View>
        )}

        <SectionHeader title={t('today.quickGlance')} />
        <View style={styles.glanceRow}>
          <Pressable style={styles.glanceWrap} onPress={() => router.push({ pathname: '/metric-form', params: { metric: 'blood_pressure' } })}>
            <Card style={styles.glanceCard}>
              <Ionicons name="heart-outline" size={22} color={Colors.primary} />
              <Text style={styles.glanceValue}>{lastBP ? `${Math.round(lastBP.value)}/${Math.round(lastBP.value_secondary ?? 0)}` : '--/--'}</Text>
              <Text style={styles.glanceLabel}>{t('metrics.bloodPressure')}</Text>
            </Card>
          </Pressable>
          <Pressable style={styles.glanceWrap} onPress={() => router.push({ pathname: '/metric-form', params: { metric: 'weight' } })}>
            <Card style={styles.glanceCard}>
              <Ionicons name="scale-outline" size={22} color={Colors.accent} />
              <Text style={styles.glanceValue}>{lastWeight ? `${lastWeight.value.toFixed(1)} kg` : '-- kg'}</Text>
              <Text style={styles.glanceLabel}>{t('metrics.weight')}</Text>
            </Card>
          </Pressable>
        </View>

        <Pressable onPress={() => { tapMedium(); router.push('/emergency'); }} style={({ pressed }) => [styles.emergencyBtn, pressed && styles.pressed]}>
          <Ionicons name="alert-circle" size={22} color={Colors.danger} />
          <Text style={styles.emergencyText}>{t('more.emergency')}</Text>
          <Ionicons name="chevron-forward" size={18} color={Colors.danger} />
        </Pressable>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: Colors.background },
  scrollContent: { padding: Spacing.lg, paddingBottom: Spacing.xxl },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: Spacing.md },
  headerText: { flex: 1 },
  greeting: { ...Typography.largeTitle },
  date: { ...Typography.callout, color: Colors.textSecondary, marginTop: 2, textTransform: 'capitalize' },

  errorBanner: {
    flexDirection: 'row', alignItems: 'center', gap: Spacing.sm,
    backgroundColor: Colors.warningSoft, borderRadius: Radius.md,
    paddingVertical: Spacing.sm, paddingHorizontal: Spacing.md, marginBottom: Spacing.md,
  },
  errorBannerText: { ...Typography.footnote, color: Colors.text, flex: 1 },

  apptChip: {
    flexDirection: 'row', alignItems: 'center', gap: Spacing.sm,
    backgroundColor: Colors.infoSoft, borderRadius: Radius.md,
    paddingVertical: Spacing.sm, paddingHorizontal: Spacing.md, marginBottom: Spacing.md,
  },
  apptText: { ...Typography.subhead, color: Colors.info, fontWeight: '600', flex: 1 },

  heroCard: { flexDirection: 'row', alignItems: 'center', gap: Spacing.md, paddingVertical: Spacing.lg },
  heroBody: { flex: 1, gap: 2 },
  heroKicker: { ...Typography.caption, color: Colors.textTertiary, textTransform: 'uppercase', letterSpacing: 0.6 },
  heroTitle: { ...Typography.title3 },
  heroSub: { ...Typography.footnote, marginTop: 2 },
  heroNext: { color: Colors.primary, fontWeight: '700' },
  ringLabel: { ...Typography.headline, color: Colors.primary },

  doseList: { gap: Spacing.sm },
  doseCard: { flexDirection: 'row', alignItems: 'center', gap: Spacing.md, paddingVertical: Spacing.md },
  doseCardTaken: { backgroundColor: Colors.surfaceSunken, borderColor: Colors.border },
  doseTime: { ...Typography.headline, color: Colors.primary, width: 56 },
  doseTimeTaken: { color: Colors.textTertiary },
  doseBody: { flex: 1 },
  doseName: { ...Typography.body, fontWeight: '600' },
  doseNameTaken: { color: Colors.textSecondary, textDecorationLine: 'line-through' },
  doseSub: { ...Typography.footnote, marginTop: 2 },

  emptyCta: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: Spacing.xs, paddingBottom: Spacing.md },
  emptyCtaText: { ...Typography.headline, color: Colors.primary },

  measureRow: { gap: Spacing.sm },
  measureWrap: {},
  measureCard: { flexDirection: 'row', alignItems: 'center', gap: Spacing.md, paddingVertical: Spacing.md },
  measureLabel: { ...Typography.body, fontWeight: '600', flex: 1 },
  measureDoneCard: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm, paddingVertical: Spacing.md },
  measureDoneText: { ...Typography.body, color: Colors.textSecondary, flex: 1 },

  glanceRow: { flexDirection: 'row', gap: Spacing.md },
  glanceWrap: { flex: 1 },
  glanceCard: { alignItems: 'flex-start', gap: Spacing.xs, ...Shadows.card },
  glanceValue: { ...Typography.title2, marginTop: Spacing.xs },
  glanceLabel: { ...Typography.footnote },

  emergencyBtn: {
    flexDirection: 'row', alignItems: 'center', gap: Spacing.sm,
    backgroundColor: Colors.dangerSoft, borderRadius: Radius.md,
    paddingVertical: Spacing.md, paddingHorizontal: Spacing.md, marginTop: Spacing.xl,
  },
  emergencyText: { ...Typography.headline, color: Colors.danger, flex: 1 },
  pressed: { opacity: 0.85 },
});
