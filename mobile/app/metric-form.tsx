import { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { Button } from '@/components/ui';
import { useLang } from '@/i18n';
import { ApiError, createMetricEntry, getAiStatus, nlLog } from '@/services/api';
import { friendlyError } from '@/services/errors';
import { noteRecordSaved } from '@/services/reviewPrompt';
import { parseMetricText, type NlMetricKey } from '@/services/nlMetric';
import {
  defaultWhenState,
  formatDayChip,
  isLateNight,
  parseWhenFromText,
  recentDayISOs,
  resolveContext,
  resolveMeasuredAt,
  type DayPart,
  type WhenState,
} from '@/services/measuredAt';
import { addDaysISO, localISODate } from '@/services/dates';
import { formatDateTime } from '@/services/datetime';
import { Colors, Radius, Spacing, Typography } from '@/constants/theme';
import { notifySuccess, notifyWarning, tapLight } from '@/services/haptics';
import type { GlucoseContext } from '@/services/api';
import {
  ENTRY_RANGES,
  GLUCOSE_CONTEXTS,
  bmi,
  defaultGlucoseContext,
  enteredWeightToKg,
  inRange,
  kgToLb,
} from '@/services/healthMetrics';
import { useHealthPrefs } from '@/services/useHealthPrefs';

type MetricKey = NlMetricKey;

export default function MetricForm() {
  const { t, lang } = useLang();
  const router = useRouter();
  const params = useLocalSearchParams<{ metric?: string; context?: string; date?: string }>();
  const initial = (['blood_pressure', 'heart_rate', 'weight', 'glucose'].includes(params.metric || '')
    ? params.metric
    : 'blood_pressure') as MetricKey;
  const initialContext = params.context === 'am' || params.context === 'pm' ? params.context : '';

  const [metric, setMetric] = useState<MetricKey>(initial);
  const [systolic, setSystolic] = useState('');
  const [diastolic, setDiastolic] = useState('');
  const [heartRate, setHeartRate] = useState('');
  const [weight, setWeight] = useState('');
  const [glucose, setGlucose] = useState('');
  const [glucoseCtx, setGlucoseCtx] = useState<GlucoseContext>(() => defaultGlucoseContext());
  const { weightUnit, heightCm } = useHealthPrefs();
  const weightKg = enteredWeightToKg(weight, weightUnit);
  const bmiPreview = weightKg != null && inRange('weight_kg', weightKg) ? bmi(weightKg, heightCm) : null;
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [alarms, setAlarms] = useState<string[]>([]);

  const [when, setWhen] = useState<WhenState>(() =>
    defaultWhenState({
      context: initialContext,
      date: typeof params.date === 'string' ? params.date : undefined,
      diary: initial === 'blood_pressure' || initial === 'heart_rate',
    }),
  );

  const [aiAvailable, setAiAvailable] = useState(false);
  const [nlText, setNlText] = useState('');
  const [nlLoading, setNlLoading] = useState(false);
  const [nlError, setNlError] = useState<string | null>(null);
  const [nlHint, setNlHint] = useState<string | null>(null);

  useEffect(() => {
    getAiStatus().then((s) => setAiAvailable(s.ai_available)).catch(() => {});
  }, []);

  const dayStrip = useMemo(() => recentDayISOs(14), []);
  const lateNight = isLateNight() && (metric === 'blood_pressure' || metric === 'heart_rate');
  const measuredPreview = useMemo(() => {
    const iso = resolveMeasuredAt(when);
    return formatDateTime(iso, lang, {
      weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit',
    });
  }, [when, lang]);

  const applyParsed = (res: {
    metric_key: string | null;
    value: number | null;
    value_secondary: number | null;
    heart_rate: number | null;
    needsDiastolic?: boolean;
  }) => {
    if (!res.metric_key) return;
    const key = res.metric_key as MetricKey;
    setMetric(key);
    setAlarms([]);
    setNlHint(null);
    if (key === 'blood_pressure') {
      if (res.value != null) setSystolic(String(Math.round(res.value)));
      if (res.value_secondary != null) setDiastolic(String(Math.round(res.value_secondary)));
      else if (res.needsDiastolic || res.value != null) setNlHint(t('metricForm.nlNeedDiastolic'));
      if (res.heart_rate != null) setHeartRate(String(res.heart_rate));
    } else if (key === 'heart_rate') {
      if (res.value != null) setHeartRate(String(Math.round(res.value)));
    } else if (key === 'weight') {
      if (res.value != null) setWeight(String(res.value));
    } else if (key === 'glucose') {
      if (res.value != null) setGlucose(String(Math.round(res.value)));
    }
  };

  const interpret = async () => {
    if (!nlText.trim()) return;
    setNlLoading(true);
    setNlError(null);
    setNlHint(null);
    try {
      const whenHint = parseWhenFromText(nlText);
      if (whenHint?.dayISO || whenHint?.part) {
        setWhen((prev) => ({
          ...prev,
          dayISO: whenHint.dayISO ?? prev.dayISO,
          part: (whenHint.part as DayPart) ?? prev.part,
          now: new Date(),
        }));
      }

      const local = parseMetricText(nlText.trim(), metric);
      if (local) {
        applyParsed(local);
        setNlText('');
        return;
      }
      const res = await nlLog(nlText.trim(), metric);
      if (!res.understood || !res.metric_key) {
        setNlError(res.notice || t('metricForm.nlNotUnderstood'));
        return;
      }
      applyParsed({
        metric_key: res.metric_key,
        value: res.value,
        value_secondary: res.value_secondary,
        heart_rate: res.heart_rate,
        needsDiastolic: res.metric_key === 'blood_pressure' && res.value != null && res.value_secondary == null,
      });
      setNlText('');
    } catch {
      setNlError(t('metricForm.nlNotUnderstood'));
    } finally {
      setNlLoading(false);
    }
  };

  const metricOptions: { key: MetricKey; label: string; icon: keyof typeof Ionicons.glyphMap }[] = [
    { key: 'blood_pressure', label: t('metrics.bloodPressure'), icon: 'heart-outline' },
    { key: 'heart_rate', label: t('metrics.heartRate'), icon: 'pulse-outline' },
    { key: 'weight', label: t('metrics.weight'), icon: 'scale-outline' },
    { key: 'glucose', label: t('metrics.glucose'), icon: 'water-outline' },
  ];

  const canSave = () => {
    if (metric === 'blood_pressure') return !!systolic && !!diastolic;
    if (metric === 'heart_rate') return !!heartRate;
    if (metric === 'glucose') return !!glucose;
    return !!weight;
  };

  const setPart = (part: DayPart) => {
    tapLight();
    setWhen((prev) => ({ ...prev, part, now: new Date() }));
  };

  const setDay = (dayISO: string) => {
    tapLight();
    setWhen((prev) => ({
      ...prev,
      dayISO,
      // Picking a past day with "now" is confusing — default to evening diary.
      part: prev.part === 'now' && dayISO !== localISODate() ? 'pm' : prev.part,
      now: new Date(),
    }));
  };

  const useLastNight = () => {
    tapLight();
    setWhen({
      dayISO: addDaysISO(localISODate(), -1),
      part: 'pm',
      now: new Date(),
    });
  };

  /** Plausible-range check before sending (mirrors the server); returns an error or null. */
  const rangeError = (): string | null => {
    const fmt = (key: keyof typeof ENTRY_RANGES, unit: string) =>
      t('metricForm.outOfRange', { min: ENTRY_RANGES[key][0], max: ENTRY_RANGES[key][1], unit });
    if (metric === 'blood_pressure') {
      if (!inRange('systolic', Number(systolic))) return fmt('systolic', 'mmHg');
      if (!inRange('diastolic', Number(diastolic))) return fmt('diastolic', 'mmHg');
      if (Number(diastolic) >= Number(systolic)) return t('metricForm.diastolicHigher');
      if (heartRate && !inRange('heart_rate', Number(heartRate))) return fmt('heart_rate', t('metrics.unitBpm'));
    } else if (metric === 'heart_rate') {
      if (!inRange('heart_rate', Number(heartRate))) return fmt('heart_rate', t('metrics.unitBpm'));
    } else if (metric === 'glucose') {
      if (!inRange('glucose', Number(glucose))) return fmt('glucose', 'mg/dL');
    } else if (weightKg == null || !inRange('weight_kg', weightKg)) {
      const [lo, hi] = ENTRY_RANGES.weight_kg;
      return weightUnit === 'lb'
        ? t('metricForm.outOfRange', { min: Math.round(kgToLb(lo)), max: Math.round(kgToLb(hi)), unit: 'lb' })
        : t('metricForm.outOfRange', { min: lo, max: hi, unit: 'kg' });
    }
    return null;
  };

  const save = async () => {
    setError(null);
    setAlarms([]);
    const invalid = rangeError();
    if (invalid) {
      notifyWarning();
      setError(invalid);
      return;
    }
    setSaving(true);
    try {
      const measured_at = resolveMeasuredAt({ ...when, now: new Date() });
      const context = resolveContext(when);
      const payload =
        metric === 'blood_pressure'
          ? {
              metric_key: metric,
              value: Number(systolic),
              value_secondary: Number(diastolic),
              heart_rate: heartRate ? Number(heartRate) : null,
              context,
              measured_at,
            }
          : metric === 'heart_rate'
            ? { metric_key: metric, value: Number(heartRate), measured_at, context }
            : metric === 'glucose'
              ? { metric_key: metric, value: Number(glucose), measured_at, context: glucoseCtx }
              : { metric_key: metric, value: weightKg as number, measured_at, context };

      const res = await createMetricEntry(payload);
      if (res.alarms.length > 0) {
        notifyWarning();
        setAlarms(res.alarms.map((a) => a.message));
      } else {
        notifySuccess();
        router.back();
        // Only after a calm save: never right after an alert.
        setTimeout(() => { void noteRecordSaved(); }, 800);
      }
    } catch (e) {
      setError(friendlyError(e, t, 'common.saveError'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <SafeAreaView style={styles.container} edges={['top', 'bottom']}>
      <View style={styles.topBar}>
        <Text style={styles.topTitle}>{t('metricForm.title')}</Text>
        <Pressable onPress={() => router.back()} hitSlop={12} accessibilityRole="button" accessibilityLabel={t('common.cancel')}>
          <Ionicons name="close" size={26} color={Colors.textSecondary} />
        </Pressable>
      </View>

      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag" automaticallyAdjustKeyboardInsets>
        {lateNight ? (
          <Pressable onPress={useLastNight} style={styles.lateBanner} accessibilityRole="button" accessibilityLabel={`${t('metricForm.lateNightTitle')}. ${t('metricForm.lateNightCta')}`}>
            <Ionicons name="moon" size={20} color={Colors.info} />
            <View style={styles.lateBody}>
              <Text style={styles.lateTitle}>{t('metricForm.lateNightTitle')}</Text>
              <Text style={styles.lateBodyText}>{t('metricForm.lateNightBody')}</Text>
            </View>
            <Text style={styles.lateCta}>{t('metricForm.lateNightCta')}</Text>
          </Pressable>
        ) : null}

        <View style={styles.nlBox}>
          <View style={styles.nlHeader}>
            <Ionicons name="chatbubble-ellipses-outline" size={16} color={Colors.primary} />
            <Text style={styles.nlHint}>{t('metricForm.nlHint')}</Text>
          </View>
          <View style={styles.nlRow}>
            <TextInput accessibilityLabel={t('metricForm.nlPlaceholder')}
              style={styles.nlInput}
              value={nlText}
              onChangeText={setNlText}
              placeholder={t('metricForm.nlPlaceholder')}
              placeholderTextColor={Colors.textTertiary}
              onSubmitEditing={interpret}
              returnKeyType="done"
            />
            <Pressable onPress={interpret} style={styles.nlBtn} disabled={nlLoading || !nlText.trim()} accessibilityRole="button" accessibilityLabel={t('metricForm.nlSubmit')} accessibilityState={{ disabled: nlLoading || !nlText.trim(), busy: nlLoading }}>
              {nlLoading ? <ActivityIndicator color={Colors.textOnPrimary} size="small" /> : <Ionicons name="arrow-forward" size={18} color={Colors.textOnPrimary} />}
            </Pressable>
          </View>
          {nlHint ? <Text style={styles.nlHintOk}>{nlHint}</Text> : null}
          {nlError ? <Text style={styles.nlErrorText}>{nlError}</Text> : null}
          {!aiAvailable ? <Text style={styles.nlOfflineNote}>{t('metricForm.nlLocalNote')}</Text> : null}
        </View>

        <View style={styles.metricGrid}>
          {metricOptions.map((o) => {
            const active = metric === o.key;
            return (
              <Pressable
                key={o.key}
                onPress={() => { tapLight(); setMetric(o.key); setAlarms([]); setNlHint(null); }}
                style={[styles.metricChip, active && styles.metricChipActive]}
                accessibilityRole="button"
                accessibilityState={{ selected: active }}
                accessibilityLabel={o.label}
              >
                <Ionicons name={o.icon} size={22} color={active ? Colors.textOnPrimary : Colors.primary} />
                <Text style={[styles.metricChipText, active && styles.metricChipTextActive]} numberOfLines={2}>{o.label}</Text>
              </Pressable>
            );
          })}
        </View>

        {/* When was this measured? — backdating + late-night catch-up */}
        <View style={styles.whenBox}>
          <Text style={styles.whenTitle}>{t('metricForm.whenTitle')}</Text>
          <Text style={styles.whenHint}>{t('metricForm.whenHint')}</Text>

          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.dayStrip}>
            {dayStrip.map((dayISO) => {
              const active = when.dayISO === dayISO;
              return (
                <Pressable
                  key={dayISO}
                  onPress={() => setDay(dayISO)}
                  style={[styles.dayChip, active && styles.dayChipActive]}
                  accessibilityRole="button"
                  accessibilityState={{ selected: active }}
                >
                  <Text style={[styles.dayChipText, active && styles.dayChipTextActive]}>
                    {formatDayChip(dayISO, t, new Date(), lang)}
                  </Text>
                </Pressable>
              );
            })}
          </ScrollView>

          <View style={styles.partRow}>
            {([
              { key: 'now' as const, label: t('metricForm.whenNow'), icon: 'time-outline' as const },
              { key: 'am' as const, label: t('metricForm.contextAm'), icon: 'sunny-outline' as const },
              { key: 'pm' as const, label: t('metricForm.contextPm'), icon: 'moon-outline' as const },
            ]).map((p) => {
              const active = when.part === p.key;
              const disabled = p.key === 'now' && when.dayISO !== localISODate();
              return (
                <Pressable
                  key={p.key}
                  onPress={() => { if (!disabled) setPart(p.key); }}
                  style={[styles.partChip, active && styles.partChipActive, disabled && styles.partChipDisabled]}
                  accessibilityRole="button"
                  accessibilityState={{ selected: active, disabled }}
                  accessibilityLabel={p.label}
                >
                  <Ionicons name={p.icon} size={18} color={active ? Colors.textOnPrimary : disabled ? Colors.textTertiary : Colors.primary} />
                  <Text style={[styles.partChipText, active && styles.partChipTextActive, disabled && styles.partChipTextDisabled]}>
                    {p.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          <View style={styles.previewRow}>
            <Ionicons name="calendar-outline" size={16} color={Colors.textSecondary} />
            <Text style={styles.previewText}>{t('metricForm.whenPreview', { when: measuredPreview })}</Text>
          </View>
        </View>

        {metric === 'blood_pressure' && (
          <>
            <View style={styles.bpNote}>
              <Ionicons name="information-circle-outline" size={18} color={Colors.info} />
              <Text style={styles.bpNoteText}>{t('metricForm.restReminder')}</Text>
            </View>
            <View style={styles.bpRow}>
              <Field label={t('metricForm.systolic')} style={styles.bpField}>
                <TextInput style={styles.bigInput} value={systolic} maxLength={3} onChangeText={setSystolic} accessibilityLabel={t('metricForm.systolic')} keyboardType="number-pad" placeholder="120" placeholderTextColor={Colors.textTertiary} />
              </Field>
              <Text style={styles.slash}>/</Text>
              <Field label={t('metricForm.diastolic')} style={styles.bpField}>
                <TextInput style={styles.bigInput} value={diastolic} maxLength={3} onChangeText={setDiastolic} accessibilityLabel={t('metricForm.diastolic')} keyboardType="number-pad" placeholder="80" placeholderTextColor={Colors.textTertiary} />
              </Field>
            </View>
            <Field label={t('metricForm.heartRate')}>
              <TextInput style={styles.input} value={heartRate} maxLength={3} onChangeText={setHeartRate} accessibilityLabel={t('metricForm.heartRate')} keyboardType="number-pad" placeholder="70" placeholderTextColor={Colors.textTertiary} />
            </Field>
          </>
        )}

        {metric === 'heart_rate' && (
          <Field label={t('metrics.heartRate')}>
            <TextInput style={styles.bigInput} value={heartRate} maxLength={3} onChangeText={setHeartRate} accessibilityLabel={t('metrics.heartRate')} keyboardType="number-pad" placeholder="70" placeholderTextColor={Colors.textTertiary} />
          </Field>
        )}

        {metric === 'weight' && (
          <Field label={`${t('metricForm.weightValue')} (${weightUnit})`}>
            <TextInput style={styles.bigInput} value={weight} maxLength={5} onChangeText={setWeight} accessibilityLabel={`${t('metricForm.weightValue')} (${weightUnit})`} keyboardType="decimal-pad" placeholder={weightUnit === 'lb' ? '172.0' : '78.0'} placeholderTextColor={Colors.textTertiary} />
            <Text style={styles.unitHint}>{weightUnit}</Text>
            {bmiPreview != null ? (
              <Text style={styles.bmiHint} accessibilityLabel={t('metrics.bmiA11y', { bmi: bmiPreview })}>{t('metrics.bmiLine', { bmi: bmiPreview })}</Text>
            ) : null}
          </Field>
        )}

        {metric === 'glucose' && (
          <Field label={t('metrics.glucose')}>
            <TextInput style={styles.bigInput} value={glucose} maxLength={3} onChangeText={setGlucose} accessibilityLabel={`${t('metrics.glucose')} (mg/dL)`} keyboardType="number-pad" placeholder="110" placeholderTextColor={Colors.textTertiary} />
            <Text style={styles.unitHint}>mg/dL</Text>
            <Text style={styles.ctxTitle}>{t('metricForm.glucoseWhen')}</Text>
            <View style={styles.ctxRow} accessibilityRole="radiogroup" accessibilityLabel={t('metricForm.glucoseWhen')}>
              {GLUCOSE_CONTEXTS.map((c) => {
                const active = glucoseCtx === c;
                return (
                  <Pressable
                    key={c}
                    onPress={() => { tapLight(); setGlucoseCtx(c); }}
                    style={[styles.ctxChip, active && styles.ctxChipActive]}
                    accessibilityRole="radio"
                    accessibilityState={{ selected: active }}
                    accessibilityLabel={t(`metrics.glucoseCtx_${c}`)}
                    testID={`glucose-ctx-${c}${active ? '-on' : ''}`}
                    hitSlop={4}
                  >
                    <Text style={[styles.ctxChipText, active && styles.ctxChipTextActive]}>{t(`metrics.glucoseCtx_${c}`)}</Text>
                  </Pressable>
                );
              })}
            </View>
          </Field>
        )}

        {alarms.length > 0 && (
          <View style={styles.alarmBox} accessibilityRole="alert" accessibilityLiveRegion="assertive">
            <View style={styles.alarmHeader}>
              <Ionicons name="warning" size={20} color={Colors.danger} />
              <Text style={styles.alarmTitle}>{t('metricForm.alarmTitle')}</Text>
            </View>
            {alarms.map((a, i) => <Text key={i} style={styles.alarmText}>{a}</Text>)}
            <Button label={t('metricForm.viewEmergency')} variant="danger" onPress={() => { router.back(); router.push('/emergency'); }} style={styles.alarmBtn} />
          </View>
        )}

        {error ? <Text style={styles.error} accessibilityRole="alert" accessibilityLiveRegion="polite">{error}</Text> : null}

        {alarms.length === 0 && (
          <Button label={t('metricForm.save')} onPress={save} loading={saving} disabled={!canSave()} style={styles.save} />
        )}
        {alarms.length > 0 && (
          <Button label={t('common.done')} variant="secondary" onPress={() => router.back()} style={styles.save} />
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

function Field({ label, children, style }: { label: string; children: React.ReactNode; style?: object }) {
  return (
    <View style={[styles.field, style]}>
      <Text style={styles.label}>{label}</Text>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: Colors.background },
  topBar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: Spacing.lg, paddingVertical: Spacing.md },
  topTitle: { ...Typography.title3 },
  content: { paddingHorizontal: Spacing.lg, paddingBottom: Spacing.xxl },

  lateBanner: {
    flexDirection: 'row', alignItems: 'center', gap: Spacing.sm,
    backgroundColor: Colors.infoSoft, borderRadius: Radius.md, padding: Spacing.md, marginBottom: Spacing.md,
  },
  lateBody: { flex: 1 },
  lateTitle: { ...Typography.headline, color: Colors.info },
  lateBodyText: { ...Typography.footnote, color: Colors.textSecondary, marginTop: 2 },
  lateCta: { ...Typography.subhead, color: Colors.info, fontWeight: '700' },

  nlBox: { backgroundColor: Colors.surface, borderWidth: 1, borderColor: Colors.border, borderRadius: Radius.md, padding: Spacing.md, marginBottom: Spacing.lg, gap: Spacing.sm },
  nlHeader: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  nlHint: { ...Typography.footnote, color: Colors.textSecondary, flex: 1 },
  nlRow: { flexDirection: 'row', gap: Spacing.sm, alignItems: 'center' },
  nlInput: { flex: 1, ...Typography.body, backgroundColor: Colors.surfaceSunken, borderRadius: Radius.sm, paddingHorizontal: Spacing.md, paddingVertical: Spacing.sm, minHeight: 48 },
  nlBtn: { width: 48, height: 48, borderRadius: Radius.sm, backgroundColor: Colors.primary, alignItems: 'center', justifyContent: 'center' },
  nlErrorText: { ...Typography.footnote, color: Colors.danger },
  nlHintOk: { ...Typography.footnote, color: Colors.info },
  nlOfflineNote: { ...Typography.caption, color: Colors.textTertiary },

  metricGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.sm, marginBottom: Spacing.lg },
  metricChip: {
    width: '48%', flexGrow: 1, minHeight: 72, flexDirection: 'column', alignItems: 'center', justifyContent: 'center',
    gap: 6, paddingVertical: Spacing.md, paddingHorizontal: Spacing.sm, borderRadius: Radius.md,
    backgroundColor: Colors.surface, borderWidth: 1, borderColor: Colors.border,
  },
  metricChipActive: { backgroundColor: Colors.primary, borderColor: Colors.primary },
  metricChipText: { ...Typography.footnote, color: Colors.textSecondary, fontWeight: '700', textAlign: 'center' },
  metricChipTextActive: { color: Colors.textOnPrimary },

  whenBox: {
    backgroundColor: Colors.surfaceSunken, borderRadius: Radius.md, padding: Spacing.md,
    marginBottom: Spacing.lg, gap: Spacing.sm,
  },
  whenTitle: { ...Typography.headline },
  whenHint: { ...Typography.footnote, color: Colors.textSecondary, marginBottom: Spacing.xs },
  dayStrip: { gap: Spacing.xs, paddingVertical: 2 },
  dayChip: {
    paddingHorizontal: Spacing.md, paddingVertical: Spacing.sm, borderRadius: Radius.md,
    backgroundColor: Colors.surface, borderWidth: 1, borderColor: Colors.border, minHeight: 44, justifyContent: 'center',
  },
  dayChipActive: { backgroundColor: Colors.primary, borderColor: Colors.primary },
  dayChipText: { ...Typography.subhead, color: Colors.textSecondary, fontWeight: '600' },
  dayChipTextActive: { color: Colors.textOnPrimary },
  partRow: { flexDirection: 'row', gap: Spacing.sm, marginTop: Spacing.xs },
  partChip: {
    flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6,
    paddingVertical: Spacing.md, borderRadius: Radius.md, backgroundColor: Colors.surface,
    borderWidth: 1, borderColor: Colors.border, minHeight: 48,
  },
  partChipActive: { backgroundColor: Colors.primary, borderColor: Colors.primary },
  partChipDisabled: { opacity: 0.4 },
  partChipText: { ...Typography.footnote, color: Colors.textSecondary, fontWeight: '700' },
  partChipTextActive: { color: Colors.textOnPrimary },
  partChipTextDisabled: { color: Colors.textTertiary },
  previewRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: Spacing.xs },
  previewText: { ...Typography.footnote, color: Colors.textSecondary, flex: 1 },

  field: { marginBottom: Spacing.md },
  label: { ...Typography.subhead, color: Colors.textSecondary, marginBottom: Spacing.sm },
  input: {
    ...Typography.body, backgroundColor: Colors.surface, borderWidth: 1, borderColor: Colors.border,
    borderRadius: Radius.md, paddingHorizontal: Spacing.md, paddingVertical: Spacing.md, minHeight: 50,
  },
  bigInput: {
    ...Typography.largeTitle, textAlign: 'center', backgroundColor: Colors.surface, borderWidth: 1, borderColor: Colors.border,
    borderRadius: Radius.md, paddingVertical: Spacing.md, minHeight: 64,
  },
  unitHint: { ...Typography.caption, color: Colors.textTertiary, textAlign: 'center', marginTop: Spacing.xs },
  bmiHint: { ...Typography.footnote, color: Colors.textSecondary, textAlign: 'center', marginTop: Spacing.xs },
  ctxTitle: { ...Typography.subhead, fontWeight: '600', marginTop: Spacing.md, marginBottom: Spacing.xs },
  ctxRow: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.xs },
  ctxChip: {
    minHeight: 44, justifyContent: 'center', paddingHorizontal: Spacing.md,
    borderRadius: Radius.full, borderWidth: 1, borderColor: Colors.border, backgroundColor: Colors.surface,
  },
  ctxChipActive: { backgroundColor: Colors.primary, borderColor: Colors.primary },
  ctxChipText: { ...Typography.footnote, color: Colors.text, fontWeight: '600' },
  ctxChipTextActive: { color: Colors.textOnPrimary },
  bpNote: { flexDirection: 'row', gap: Spacing.sm, backgroundColor: Colors.infoSoft, borderRadius: Radius.md, padding: Spacing.md, marginBottom: Spacing.lg },
  bpNoteText: { ...Typography.footnote, color: Colors.text, flex: 1, lineHeight: 18 },
  bpRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm },
  bpField: { flex: 1 },
  slash: { ...Typography.largeTitle, color: Colors.textTertiary, marginTop: Spacing.lg },
  alarmBox: { backgroundColor: Colors.dangerSoft, borderRadius: Radius.lg, padding: Spacing.md, marginVertical: Spacing.md },
  alarmHeader: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm, marginBottom: Spacing.sm },
  alarmTitle: { ...Typography.headline, color: Colors.danger },
  alarmText: { ...Typography.callout, color: Colors.text, marginBottom: Spacing.xs, lineHeight: 21 },
  alarmBtn: { marginTop: Spacing.sm },
  error: { ...Typography.footnote, color: Colors.danger, marginBottom: Spacing.md },
  save: { marginTop: Spacing.md },
});
