import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { noteRecordSaved } from '@/services/reviewPrompt';
import { Alert, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { Card, EmptyState, SectionHeader } from '@/components/ui';
import { DisclaimerFooter } from '@/components/DisclaimerFooter';
import { ProgressRing } from '@/components/charts';
import { HeartLogo } from '@/components/HeartLogo';
import { useLang } from '@/i18n';
import {
  apiPaths,
  getAppointments,
  getDoseEvents,
  getMedications,
  getMetricEntries,
  readCachedGet,
  type Appointment,
  type DoseEvent,
  type Medication,
  type MetricEntry,
} from '@/services/api';
import {
  flushDoseEventQueue,
  getQueuedDoseEvents,
  recordDoseEventResilient,
  undoDoseEventResilient,
} from '@/services/offlineQueue';
import { Colors, Radius, Shadows, Spacing, Typography } from '@/constants/theme';
import { addDaysISO, localISODate } from '@/services/dates';
import { formatDate, parseServerDate } from '@/services/datetime';
import { isLateNight } from '@/services/measuredAt';
import { protocolSlotsForDay } from '@/services/bpProtocol';
import { todaysSlots, wallClockFromScheduledFor, type DoseSlot } from '@/services/schedule';
import { notifySuccess, tapLight, tapMedium } from '@/services/haptics';
import { displayWeight } from '@/services/healthMetrics';
import { useHealthPrefs } from '@/services/useHealthPrefs';

function daysUntil(iso: string): number {
  const target = parseServerDate(iso);
  const start = new Date();
  start.setHours(0, 0, 0, 0);
  const t = new Date(target);
  t.setHours(0, 0, 0, 0);
  return Math.round((t.getTime() - start.getTime()) / 86_400_000);
}

/** Current local time as HH:MM, comparable with slot times. */
function nowHM(d: Date = new Date()): string {
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

export default function Today() {
  const { t, lang } = useLang();
  const router = useRouter();
  const [meds, setMeds] = useState<Medication[]>([]);
  const [entries, setEntries] = useState<MetricEntry[]>([]);
  const [appointments, setAppointments] = useState<Appointment[]>([]);
  const [takenKeys, setTakenKeys] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const { tracked, weightUnit } = useHealthPrefs();
  // Doses marked while offline that are still waiting on this phone.
  const [queuedCount, setQueuedCount] = useState(0);
  const refreshQueued = useCallback(async () => {
    const q = await getQueuedDoseEvents().catch(() => []);
    setQueuedCount(q.length);
  }, []);

  const dateLabel = useMemo(
    () => {
      const s = formatDate(new Date(), lang, { weekday: 'long', day: 'numeric', month: 'long' });
      return s.charAt(0).toUpperCase() + s.slice(1);
    },
    [lang],
  );
  const greeting = useMemo(() => {
    const h = new Date().getHours();
    if (h < 12) return t('today.greetingMorning');
    if (h < 19) return t('today.greetingAfternoon');
    return t('today.greetingEvening');
  }, [t]);

  const networkLanded = useRef(false);

  const applyData = useCallback(
    async (m: Medication[], e: MetricEntry[], events: DoseEvent[], appts: Appointment[]) => {
      const today = localISODate();
      setMeds(m);
      setEntries(e);
      setAppointments(appts);
      const taken = new Set<string>();
      for (const ev of events) {
        if (ev.status !== 'taken') continue;
        const wall = wallClockFromScheduledFor(ev.scheduled_for);
        if (wall && wall.date === today) taken.add(`${ev.medication_id}-${wall.time}`);
      }
      // Doses marked while offline live in the queue until they sync — count them.
      const queued = await getQueuedDoseEvents().catch(() => []);
      setQueuedCount(queued.length);
      for (const q of queued) {
        if (q.status !== 'taken') continue;
        const wall = wallClockFromScheduledFor(q.scheduled_for);
        if (wall && wall.date === today) taken.add(`${q.medication_id}-${wall.time}`);
      }
      setTakenKeys(taken);
    },
    [],
  );

  const load = useCallback(() => {
    return Promise.all([getMedications(), getMetricEntries(undefined, 30), getDoseEvents(200), getAppointments()])
      .then(async ([m, e, events, appts]) => {
        networkLanded.current = true;
        await applyData(m, e, events, appts);
        setLoadError(false);
      })
      .catch(() => setLoadError(true))
      .finally(() => setLoading(false));
  }, [applyData]);

  // Instant paint: render the last-known data while the network round-trip runs.
  useEffect(() => {
    (async () => {
      const [m, e, events, appts] = await Promise.all([
        readCachedGet<Medication[]>(apiPaths.medications(false)),
        readCachedGet<MetricEntry[]>(apiPaths.metricEntries(undefined, 30)),
        readCachedGet<DoseEvent[]>(apiPaths.doseEvents(200)),
        readCachedGet<Appointment[]>(apiPaths.appointments),
      ]);
      if (networkLanded.current || !m) return;
      await applyData(m, e ?? [], events ?? [], appts ?? []);
      setLoading(false);
    })().catch(() => {});
  }, [applyData]);

  useFocusEffect(useCallback(() => {
    (async () => {
      await flushDoseEventQueue().catch(() => {});
      await load();
    })();
  }, [load]));

  const refresh = useCallback(async () => {
    setRefreshing(true);
    await flushDoseEventQueue().catch(() => {});
    await load();
    setRefreshing(false);
  }, [load]);

  const slots = useMemo(() => todaysSlots(meds), [meds]);
  const takenCount = useMemo(() => slots.filter((s) => takenKeys.has(s.key)).length, [slots, takenKeys]);
  const allDone = slots.length > 0 && takenCount === slots.length;
  const nextSlot = useMemo(() => slots.find((s) => !takenKeys.has(s.key)) ?? null, [slots, takenKeys]);

  const markTaken = (slot: DoseSlot) => {
    Alert.alert(
      t('today.markTakenTitle'),
      t('today.markTakenBody', { name: slot.name, time: slot.time }),
      [
        { text: t('common.cancel'), style: 'cancel' },
        {
          text: t('today.taken'),
          onPress: async () => {
            tapMedium();
            setTakenKeys((prev) => new Set(prev).add(slot.key));
            try {
              const scheduledFor = `${localISODate()}T${slot.time}:00`;
              const saved = await recordDoseEventResilient({ medication_id: slot.medId, scheduled_for: scheduledFor, status: 'taken' });
              notifySuccess();
              if (!saved) await refreshQueued();
              else setTimeout(() => { void noteRecordSaved(); }, 800);
            } catch {
              setTakenKeys((prev) => { const n = new Set(prev); n.delete(slot.key); return n; });
            }
          },
        },
      ],
    );
  };

  const undoTaken = (slot: DoseSlot) => {
    Alert.alert(
      t('today.undoTakenTitle'),
      t('today.undoTakenBody', { name: slot.name }),
      [
        { text: t('common.cancel'), style: 'cancel' },
        {
          text: t('today.undoTaken'),
          style: 'destructive',
          onPress: async () => {
            tapMedium();
            setTakenKeys((prev) => { const n = new Set(prev); n.delete(slot.key); return n; });
            try {
              const scheduledFor = `${localISODate()}T${slot.time}:00`;
              await undoDoseEventResilient({ medication_id: slot.medId, scheduled_for: scheduledFor });
              await refreshQueued();
            } catch {
              setTakenKeys((prev) => new Set(prev).add(slot.key));
            }
          },
        },
      ],
    );
  };

  // Today's BP protocol: morning + evening readings (matches the doctor's diary).
  // Compare in local time — `new Date` converts tz-aware server timestamps.
  const today = localISODate();
  const yesterday = addDaysISO(today, -1);
  const lateNight = isLateNight();
  const { hasAm, hasPm } = protocolSlotsForDay(entries, today, localISODate);
  const { hasPm: hasYesterdayPm } = protocolSlotsForDay(entries, yesterday, localISODate);

  const lastBP = entries.filter((e) => e.metric_key === 'blood_pressure').slice(-1)[0];
  const lastWeight = entries.filter((e) => e.metric_key === 'weight').slice(-1)[0];
  const lastGlucose = entries.filter((e) => e.metric_key === 'glucose').slice(-1)[0];
  const tracksGlucose = tracked.includes('glucose');
  const tracksWeight = tracked.includes('weight');
  const glucoseToday = entries.some((e) => e.metric_key === 'glucose' && localISODate(parseServerDate(e.measured_at)) === today);
  const weightText = lastWeight ? `${displayWeight(lastWeight.value, weightUnit)} ${weightUnit}` : `-- ${weightUnit}`;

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
          <Pressable
            onPress={() => { tapMedium(); router.push('/assistant'); }}
            style={styles.askBtn}
            accessibilityRole="button"
            accessibilityLabel={t('assistant.title')}
            hitSlop={8}
          >
            <Ionicons name="sparkles" size={20} color={Colors.primary} />
          </Pressable>
          <HeartLogo size={44} animated={false} />
        </View>

        {loadError ? (
          <Pressable onPress={() => { setLoading(true); load(); }} style={styles.errorBanner} accessibilityRole="button" accessibilityLabel={t('common.loadError')}>
            <Ionicons name="cloud-offline-outline" size={20} color={Colors.warning} />
            <Text style={styles.errorBannerText}>{t('common.loadError')}</Text>
            <Ionicons name="refresh" size={18} color={Colors.warning} />
          </Pressable>
        ) : null}

        {queuedCount > 0 ? (
          <View style={styles.syncBanner} accessible accessibilityRole="text" accessibilityLabel={t('today.pendingSync', { n: queuedCount })}>
            <Ionicons name="cloud-upload-outline" size={20} color={Colors.info} />
            <Text style={styles.syncBannerText}>{t('today.pendingSync', { n: queuedCount })}</Text>
          </View>
        ) : null}

        {nextAppointment ? (
          <Pressable accessibilityRole="button" accessibilityLabel={`${appointmentLabel}${nextAppointment.a.title ? ` · ${nextAppointment.a.title}` : ''}`} onPress={() => router.push('/studies')} style={({ pressed }) => [styles.apptChip, pressed && styles.pressed]}>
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
                      {nextSlot.time < nowHM() ? t('today.pendingDose') : t('today.nextUp')}: <Text style={styles.heroNext}>{nextSlot.time} · {nextSlot.name}</Text>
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
              <Pressable onPress={() => router.push('/medication-form')} style={styles.emptyCta} accessibilityRole="button" accessibilityLabel={t('today.addFirstMed')}>
                <Ionicons name="add-circle" size={20} color={Colors.primary} />
                <Text style={styles.emptyCtaText}>{t('today.addFirstMed')}</Text>
              </Pressable>
            ) : null}
          </Card>
        ) : (
          <View style={styles.doseList}>
            {slots.map((slot) => {
              const taken = takenKeys.has(slot.key);
              const openNote = () => {
                tapLight();
                router.push({
                  pathname: '/dose-note',
                  params: { medId: String(slot.medId), name: slot.name, scheduledFor: `${localISODate()}T${slot.time}:00` },
                });
              };
              return (
                <Pressable
                  key={slot.key}
                  onPress={() => (taken ? undoTaken(slot) : markTaken(slot))}
                  // The row is one VoiceOver element, so the nested "add a note" link is offered as an action.
                  accessibilityActions={taken ? [{ name: 'addNote', label: t('doseNote.addFor', { name: slot.name }) }] : undefined}
                  onAccessibilityAction={(e) => { if (e.nativeEvent.actionName === 'addNote') openNote(); }}
                  accessibilityRole="button"
                  accessibilityState={{ selected: taken }}
                  accessibilityHint={taken ? t('today.undoTaken') : t('medForm.markTaken')}
                  accessibilityLabel={`${slot.time} ${slot.name}${taken ? ` — ${t('today.taken')}` : ''}`}
                  style={{ minHeight: 44 }}
                >
                  <Card style={[styles.doseCard, taken && styles.doseCardTaken]}>
                    <Text style={[styles.doseTime, taken && styles.doseTimeTaken]}>{slot.time}</Text>
                    <View style={styles.doseBody}>
                      <Text style={[styles.doseName, taken && styles.doseNameTaken]}>
                        {slot.name}{slot.dose ? ` · ${slot.dose}` : ''}
                      </Text>
                      {slot.isInjection ? <Text style={styles.doseSub}>{t('medForm.formInjection')}</Text> : null}
                      {taken ? (
                        <Pressable
                          onPress={openNote}
                          hitSlop={8}
                          style={styles.noteLink}
                          accessibilityRole="button"
                          accessibilityLabel={t('doseNote.addFor', { name: slot.name })}
                          testID={`dose-note-${slot.key}`}
                        >
                          <Ionicons name="create-outline" size={15} color={Colors.primary} />
                          <Text style={styles.noteLinkText}>{t('doseNote.short')}</Text>
                        </Pressable>
                      ) : null}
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
        {lateNight && !hasYesterdayPm ? (
          <Pressable
            onPress={() => router.push({
              pathname: '/metric-form',
              params: { metric: 'blood_pressure', context: 'pm', date: yesterday },
            })}
            style={({ pressed }) => [pressed && styles.pressed]}
            accessibilityRole="button"
            accessibilityLabel={t('today.logLastNightBp')}
          >
            <Card style={styles.lastNightCard}>
              <Ionicons name="moon" size={22} color={Colors.info} />
              <View style={styles.lastNightBody}>
                <Text style={styles.lastNightTitle}>{t('today.logLastNightBp')}</Text>
                <Text style={styles.lastNightSub}>{t('metricForm.lateNightBody')}</Text>
              </View>
              <Ionicons name="add-circle" size={24} color={Colors.primary} />
            </Card>
          </Pressable>
        ) : null}
        {hasAm && hasPm ? (
          <Card style={styles.measureDoneCard}>
            <Ionicons name="checkmark-circle" size={22} color={Colors.success} />
            <Text style={styles.measureDoneText}>{t('today.measurementsDone')}</Text>
          </Card>
        ) : (
          <View style={styles.measureRow}>
            {!hasAm && !lateNight ? (
              <Pressable accessibilityRole="button"
                style={styles.measureWrap}
                onPress={() => router.push({ pathname: '/metric-form', params: { metric: 'blood_pressure', context: 'am' } })}
                accessibilityLabel={t('today.logMorningBp')}
              >
                <Card style={styles.measureCard}>
                  <Ionicons name="sunny-outline" size={22} color={Colors.warning} />
                  <Text style={styles.measureLabel}>{t('today.logMorningBp')}</Text>
                  <Ionicons name="add-circle-outline" size={20} color={Colors.primary} />
                </Card>
              </Pressable>
            ) : null}
            {!hasPm && !lateNight ? (
              <Pressable accessibilityRole="button"
                style={styles.measureWrap}
                onPress={() => router.push({ pathname: '/metric-form', params: { metric: 'blood_pressure', context: 'pm' } })}
                accessibilityLabel={t('today.logEveningBp')}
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

        {tracksGlucose && !glucoseToday ? (
          <Pressable
            onPress={() => router.push({ pathname: '/metric-form', params: { metric: 'glucose' } })}
            style={({ pressed }) => [styles.measureWrap, { marginTop: Spacing.sm }, pressed && styles.pressed]}
            accessibilityRole="button"
            accessibilityLabel={t('today.logGlucose')}
          >
            <Card style={styles.measureCard}>
              <Ionicons name="water-outline" size={22} color={Colors.info} />
              <Text style={styles.measureLabel}>{t('today.logGlucose')}</Text>
              <Ionicons name="add-circle-outline" size={20} color={Colors.primary} />
            </Card>
          </Pressable>
        ) : null}
        {tracksWeight && !entries.some((e) => e.metric_key === 'weight' && localISODate(parseServerDate(e.measured_at)) === today) ? (
          <Pressable
            onPress={() => router.push({ pathname: '/metric-form', params: { metric: 'weight' } })}
            style={({ pressed }) => [styles.measureWrap, { marginTop: Spacing.sm }, pressed && styles.pressed]}
            accessibilityRole="button"
            accessibilityLabel={t('today.logWeight')}
          >
            <Card style={styles.measureCard}>
              <Ionicons name="scale-outline" size={22} color={Colors.accent} />
              <Text style={styles.measureLabel}>{t('today.logWeight')}</Text>
              <Ionicons name="add-circle-outline" size={20} color={Colors.primary} />
            </Card>
          </Pressable>
        ) : null}

        <Pressable
          onPress={() => router.push({ pathname: '/metric-form', params: { metric: 'blood_pressure' } })}
          style={({ pressed }) => [styles.catchUpRow, pressed && styles.pressed]}
          accessibilityRole="button"
          accessibilityLabel={t('today.catchUpCta')}
        >
          <Ionicons name="calendar-outline" size={18} color={Colors.primary} />
          <View style={styles.catchUpBody}>
            <Text style={styles.catchUpTitle}>{t('today.catchUpTitle')}</Text>
            <Text style={styles.catchUpSub}>{t('today.catchUpBody')}</Text>
          </View>
          <Ionicons name="chevron-forward" size={18} color={Colors.textTertiary} />
        </Pressable>

        <SectionHeader title={t('today.quickGlance')} />
        <View style={styles.glanceRow}>
          <Pressable accessibilityRole="button" accessibilityLabel={`${t('metrics.bloodPressure')}: ${lastBP ? `${Math.round(lastBP.value)}/${Math.round(lastBP.value_secondary ?? 0)} mmHg` : '--'}`} style={styles.glanceWrap} onPress={() => router.push({ pathname: '/metric-form', params: { metric: 'blood_pressure' } })}>
            <Card style={styles.glanceCard}>
              <Ionicons name="heart-outline" size={22} color={Colors.primary} />
              <Text style={styles.glanceValue}>{lastBP ? `${Math.round(lastBP.value)}/${Math.round(lastBP.value_secondary ?? 0)}` : '--/--'}</Text>
              <Text style={styles.glanceLabel}>{t('metrics.bloodPressure')}</Text>
            </Card>
          </Pressable>
          {tracksGlucose ? (
            <Pressable accessibilityRole="button" accessibilityLabel={`${t('metrics.glucose')}: ${lastGlucose ? `${Math.round(lastGlucose.value)} mg/dL` : '--'}`} style={styles.glanceWrap} onPress={() => router.push({ pathname: '/metric-form', params: { metric: 'glucose' } })}>
              <Card style={styles.glanceCard}>
                <Ionicons name="water-outline" size={22} color={Colors.info} />
                <Text style={styles.glanceValue} numberOfLines={1} adjustsFontSizeToFit>
                  {lastGlucose ? `${Math.round(lastGlucose.value)}` : '--'}
                  <Text style={styles.glanceUnit}> mg/dL</Text>
                </Text>
                <Text style={styles.glanceLabel}>{t('metrics.glucose')}</Text>
              </Card>
            </Pressable>
          ) : null}
          <Pressable accessibilityRole="button" accessibilityLabel={`${t('metrics.weight')}: ${lastWeight ? weightText : '--'}`} style={styles.glanceWrap} onPress={() => router.push({ pathname: '/metric-form', params: { metric: 'weight' } })}>
            <Card style={styles.glanceCard}>
              <Ionicons name="scale-outline" size={22} color={Colors.accent} />
              <Text style={styles.glanceValue}>{weightText}</Text>
              <Text style={styles.glanceLabel}>{t('metrics.weight')}</Text>
            </Card>
          </Pressable>
        </View>

        <Pressable accessibilityRole="button" accessibilityLabel={t('more.emergency')} onPress={() => { tapMedium(); router.push('/emergency'); }} style={({ pressed }) => [styles.emergencyBtn, pressed && styles.pressed]}>
          <Ionicons name="alert-circle" size={22} color={Colors.danger} />
          <Text style={styles.emergencyText}>{t('more.emergency')}</Text>
          <Ionicons name="chevron-forward" size={18} color={Colors.danger} />
        </Pressable>
        <DisclaimerFooter text={t('common.disclaimer')} />
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  noteLink: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 4, alignSelf: 'flex-start', minHeight: 28 },
  noteLinkText: { ...Typography.footnote, color: Colors.primary, fontWeight: '600' },
  screen: { flex: 1, backgroundColor: Colors.background },
  scrollContent: { padding: Spacing.lg, paddingBottom: Spacing.xxl },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: Spacing.sm, marginBottom: Spacing.md },
  headerText: { flex: 1 },
  askBtn: {
    width: 44, height: 44, borderRadius: 22,
    backgroundColor: Colors.surfaceSunken, alignItems: 'center', justifyContent: 'center',
  },
  greeting: { ...Typography.largeTitle },
  date: { ...Typography.callout, color: Colors.textSecondary, marginTop: 2 },

  errorBanner: {
    flexDirection: 'row', alignItems: 'center', gap: Spacing.sm,
    backgroundColor: Colors.warningSoft, borderRadius: Radius.md,
    paddingVertical: Spacing.sm, paddingHorizontal: Spacing.md, marginBottom: Spacing.md,
  },
  syncBanner: {
    flexDirection: 'row', alignItems: 'center', gap: Spacing.sm,
    backgroundColor: Colors.infoSoft, borderRadius: Radius.md,
    paddingVertical: Spacing.sm, paddingHorizontal: Spacing.md, marginBottom: Spacing.md,
  },
  syncBannerText: { ...Typography.footnote, color: Colors.text, flex: 1 },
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

  lastNightCard: {
    flexDirection: 'row', alignItems: 'center', gap: Spacing.md,
    paddingVertical: Spacing.md, marginBottom: Spacing.sm,
    borderColor: Colors.info, backgroundColor: Colors.infoSoft,
  },
  lastNightBody: { flex: 1, gap: 2 },
  lastNightTitle: { ...Typography.body, fontWeight: '700' },
  lastNightSub: { ...Typography.footnote, color: Colors.textSecondary },

  catchUpRow: {
    flexDirection: 'row', alignItems: 'center', gap: Spacing.sm,
    paddingVertical: Spacing.md, marginTop: Spacing.xs,
  },
  catchUpBody: { flex: 1, gap: 2 },
  catchUpTitle: { ...Typography.subhead, fontWeight: '600', color: Colors.primary },
  catchUpSub: { ...Typography.footnote, color: Colors.textSecondary },

  glanceRow: { flexDirection: 'row', gap: Spacing.md },
  glanceWrap: { flex: 1 },
  glanceCard: { alignItems: 'flex-start', gap: Spacing.xs, ...Shadows.card },
  glanceValue: { ...Typography.title2, marginTop: Spacing.xs },
  glanceUnit: { ...Typography.caption, color: Colors.textSecondary, fontWeight: '600' },
  glanceLabel: { ...Typography.footnote },

  emergencyBtn: {
    flexDirection: 'row', alignItems: 'center', gap: Spacing.sm,
    backgroundColor: Colors.dangerSoft, borderRadius: Radius.md,
    paddingVertical: Spacing.md, paddingHorizontal: Spacing.md, marginTop: Spacing.xl,
  },
  emergencyText: { ...Typography.headline, color: Colors.danger, flex: 1 },
  pressed: { opacity: 0.85 },
});
