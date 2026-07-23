import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { Button } from '@/components/ui';
import { useLang } from '@/i18n';
import { ApiError, createMetricEntry, getAiStatus, nlLog } from '@/services/api';
import { Colors, Radius, Spacing, Typography } from '@/constants/theme';
import { notifySuccess, notifyWarning, tapLight } from '@/services/haptics';

type MetricKey = 'blood_pressure' | 'heart_rate' | 'weight';

export default function MetricForm() {
  const { t } = useLang();
  const router = useRouter();
  const params = useLocalSearchParams<{ metric?: string; context?: string }>();
  const initial = (params.metric as MetricKey) || 'blood_pressure';
  const initialContext = params.context === 'am' || params.context === 'pm' ? params.context : '';

  const [metric, setMetric] = useState<MetricKey>(initial);
  const [systolic, setSystolic] = useState('');
  const [diastolic, setDiastolic] = useState('');
  const [heartRate, setHeartRate] = useState('');
  const [weight, setWeight] = useState('');
  const [context, setContext] = useState<'am' | 'pm' | ''>(initialContext);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [alarms, setAlarms] = useState<string[]>([]);

  const [aiAvailable, setAiAvailable] = useState(false);
  const [nlText, setNlText] = useState('');
  const [nlLoading, setNlLoading] = useState(false);
  const [nlError, setNlError] = useState<string | null>(null);

  useEffect(() => { getAiStatus().then((s) => setAiAvailable(s.ai_available)).catch(() => {}); }, []);

  const interpret = async () => {
    if (!nlText.trim()) return;
    setNlLoading(true);
    setNlError(null);
    try {
      const res = await nlLog(nlText.trim());
      if (!res.understood || !res.metric_key) {
        setNlError(t('metricForm.nlNotUnderstood'));
        return;
      }
      const key = res.metric_key as MetricKey;
      setMetric(key);
      setAlarms([]);
      if (key === 'blood_pressure') {
        if (res.value != null) setSystolic(String(Math.round(res.value)));
        if (res.value_secondary != null) setDiastolic(String(Math.round(res.value_secondary)));
        if (res.heart_rate != null) setHeartRate(String(res.heart_rate));
      } else if (key === 'heart_rate') {
        if (res.value != null) setHeartRate(String(Math.round(res.value)));
      } else if (key === 'weight') {
        if (res.value != null) setWeight(String(res.value));
      }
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
  ];

  const canSave = () => {
    if (metric === 'blood_pressure') return !!systolic && !!diastolic;
    if (metric === 'heart_rate') return !!heartRate;
    return !!weight;
  };

  const save = async () => {
    setError(null);
    setAlarms([]);
    setSaving(true);
    try {
      const payload =
        metric === 'blood_pressure'
          ? { metric_key: metric, value: Number(systolic), value_secondary: Number(diastolic), heart_rate: heartRate ? Number(heartRate) : null, context }
          : metric === 'heart_rate'
          ? { metric_key: metric, value: Number(heartRate) }
          : { metric_key: metric, value: Number(weight) };

      const res = await createMetricEntry(payload);
      if (res.alarms.length > 0) {
        notifyWarning();
        setAlarms(res.alarms.map((a) => a.message));
      } else {
        notifySuccess();
        router.back();
      }
    } catch (e) {
      setError(e instanceof ApiError ? e.message : t('common.saveError'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <SafeAreaView style={styles.container} edges={['top', 'bottom']}>
      <View style={styles.topBar}>
        <Text style={styles.topTitle}>{t('metricForm.title')}</Text>
        <Pressable onPress={() => router.back()} hitSlop={12}>
          <Ionicons name="close" size={26} color={Colors.textSecondary} />
        </Pressable>
      </View>

      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        {aiAvailable ? (
          <View style={styles.nlBox}>
            <View style={styles.nlHeader}>
              <Ionicons name="sparkles-outline" size={16} color={Colors.primary} />
              <Text style={styles.nlHint}>{t('metricForm.nlHint')}</Text>
            </View>
            <View style={styles.nlRow}>
              <TextInput
                style={styles.nlInput}
                value={nlText}
                onChangeText={setNlText}
                placeholder={t('metricForm.nlPlaceholder')}
                placeholderTextColor={Colors.textTertiary}
                onSubmitEditing={interpret}
                returnKeyType="done"
              />
              <Pressable onPress={interpret} style={styles.nlBtn} disabled={nlLoading || !nlText.trim()}>
                {nlLoading ? <ActivityIndicator color={Colors.textOnPrimary} size="small" /> : <Ionicons name="arrow-forward" size={18} color={Colors.textOnPrimary} />}
              </Pressable>
            </View>
            {nlError ? <Text style={styles.nlErrorText}>{nlError}</Text> : null}
          </View>
        ) : null}

        <View style={styles.metricRow}>
          {metricOptions.map((o) => {
            const active = metric === o.key;
            return (
              <Pressable key={o.key} onPress={() => { tapLight(); setMetric(o.key); setAlarms([]); }} style={[styles.metricChip, active && styles.metricChipActive]}>
                <Ionicons name={o.icon} size={20} color={active ? Colors.textOnPrimary : Colors.primary} />
                <Text style={[styles.metricChipText, active && styles.metricChipTextActive]}>{o.label}</Text>
              </Pressable>
            );
          })}
        </View>

        {metric === 'blood_pressure' && (
          <>
            <View style={styles.bpNote}>
              <Ionicons name="information-circle-outline" size={18} color={Colors.info} />
              <Text style={styles.bpNoteText}>{t('metricForm.restReminder')}</Text>
            </View>
            <View style={styles.bpRow}>
              <Field label={t('metricForm.systolic')} style={styles.bpField}>
                <TextInput style={styles.bigInput} value={systolic} onChangeText={setSystolic} keyboardType="number-pad" placeholder="120" placeholderTextColor={Colors.textTertiary} />
              </Field>
              <Text style={styles.slash}>/</Text>
              <Field label={t('metricForm.diastolic')} style={styles.bpField}>
                <TextInput style={styles.bigInput} value={diastolic} onChangeText={setDiastolic} keyboardType="number-pad" placeholder="80" placeholderTextColor={Colors.textTertiary} />
              </Field>
            </View>
            <Field label={t('metricForm.heartRate')}>
              <TextInput style={styles.input} value={heartRate} onChangeText={setHeartRate} keyboardType="number-pad" placeholder="70" placeholderTextColor={Colors.textTertiary} />
            </Field>
            <Field label={t('metricForm.context')}>
              <View style={styles.ctxRow}>
                {(['am', 'pm'] as const).map((c) => (
                  <Pressable key={c} onPress={() => { tapLight(); setContext(context === c ? '' : c); }} style={[styles.chip, context === c && styles.chipActive]}>
                    <Text style={[styles.chipText, context === c && styles.chipTextActive]}>{c === 'am' ? t('metricForm.contextAm') : t('metricForm.contextPm')}</Text>
                  </Pressable>
                ))}
              </View>
            </Field>
          </>
        )}

        {metric === 'heart_rate' && (
          <Field label={t('metrics.heartRate')}>
            <TextInput style={styles.bigInput} value={heartRate} onChangeText={setHeartRate} keyboardType="number-pad" placeholder="70" placeholderTextColor={Colors.textTertiary} />
          </Field>
        )}

        {metric === 'weight' && (
          <Field label={t('metricForm.weightValue')}>
            <TextInput style={styles.bigInput} value={weight} onChangeText={setWeight} keyboardType="decimal-pad" placeholder="78.0" placeholderTextColor={Colors.textTertiary} />
          </Field>
        )}

        {alarms.length > 0 && (
          <View style={styles.alarmBox}>
            <View style={styles.alarmHeader}>
              <Ionicons name="warning" size={20} color={Colors.danger} />
              <Text style={styles.alarmTitle}>{t('metricForm.alarmTitle')}</Text>
            </View>
            {alarms.map((a, i) => <Text key={i} style={styles.alarmText}>{a}</Text>)}
            <Button label={t('metricForm.viewEmergency')} variant="danger" onPress={() => { router.back(); router.push('/emergency'); }} style={styles.alarmBtn} />
          </View>
        )}

        {error ? <Text style={styles.error}>{error}</Text> : null}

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

function Field({ label, children, style }: { label: string; children: React.ReactNode; style?: any }) {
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
  nlBox: { backgroundColor: Colors.surface, borderWidth: 1, borderColor: Colors.border, borderRadius: Radius.md, padding: Spacing.md, marginBottom: Spacing.lg, gap: Spacing.sm },
  nlHeader: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  nlHint: { ...Typography.footnote, color: Colors.textSecondary, flex: 1 },
  nlRow: { flexDirection: 'row', gap: Spacing.sm, alignItems: 'center' },
  nlInput: { flex: 1, ...Typography.body, backgroundColor: Colors.surfaceSunken, borderRadius: Radius.sm, paddingHorizontal: Spacing.md, paddingVertical: Spacing.sm, minHeight: 44 },
  nlBtn: { width: 44, height: 44, borderRadius: Radius.sm, backgroundColor: Colors.primary, alignItems: 'center', justifyContent: 'center' },
  nlErrorText: { ...Typography.footnote, color: Colors.danger },
  metricRow: { flexDirection: 'row', gap: Spacing.sm, marginBottom: Spacing.lg },
  metricChip: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingVertical: Spacing.md, borderRadius: Radius.md, backgroundColor: Colors.surface, borderWidth: 1, borderColor: Colors.border },
  metricChipActive: { backgroundColor: Colors.primary, borderColor: Colors.primary },
  metricChipText: { ...Typography.caption, color: Colors.textSecondary, fontWeight: '700' },
  metricChipTextActive: { color: Colors.textOnPrimary },
  field: { marginBottom: Spacing.md },
  label: { ...Typography.subhead, color: Colors.textSecondary, marginBottom: Spacing.sm },
  input: {
    ...Typography.body, backgroundColor: Colors.surface, borderWidth: 1, borderColor: Colors.border,
    borderRadius: Radius.md, paddingHorizontal: Spacing.md, paddingVertical: Spacing.md, minHeight: 50,
  },
  bigInput: {
    ...Typography.largeTitle, textAlign: 'center', backgroundColor: Colors.surface, borderWidth: 1, borderColor: Colors.border,
    borderRadius: Radius.md, paddingVertical: Spacing.md,
  },
  bpNote: { flexDirection: 'row', gap: Spacing.sm, backgroundColor: Colors.infoSoft, borderRadius: Radius.md, padding: Spacing.md, marginBottom: Spacing.lg },
  bpNoteText: { ...Typography.footnote, color: Colors.text, flex: 1, lineHeight: 18 },
  bpRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm },
  bpField: { flex: 1 },
  slash: { ...Typography.largeTitle, color: Colors.textTertiary, marginTop: Spacing.lg },
  ctxRow: { flexDirection: 'row', gap: Spacing.sm },
  chip: { flex: 1, paddingVertical: Spacing.md, borderRadius: Radius.md, backgroundColor: Colors.surfaceSunken, alignItems: 'center' },
  chipActive: { backgroundColor: Colors.primary },
  chipText: { ...Typography.subhead, color: Colors.textSecondary },
  chipTextActive: { color: Colors.textOnPrimary, fontWeight: '700' },
  alarmBox: { backgroundColor: Colors.dangerSoft, borderRadius: Radius.lg, padding: Spacing.md, marginVertical: Spacing.md },
  alarmHeader: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm, marginBottom: Spacing.sm },
  alarmTitle: { ...Typography.headline, color: Colors.danger },
  alarmText: { ...Typography.callout, color: Colors.text, marginBottom: Spacing.xs, lineHeight: 21 },
  alarmBtn: { marginTop: Spacing.sm },
  error: { ...Typography.footnote, color: Colors.danger, marginBottom: Spacing.md },
  save: { marginTop: Spacing.md },
});
