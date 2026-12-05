import { useEffect, useState } from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';
import { useRouter, type Href } from 'expo-router';
import { Button, Card, Screen } from '@/components/ui';
import { useAuth } from '@/context/AuthContext';
import { useLang } from '@/i18n';
import { confirmLimits, getLimits, type MetricLimitRow } from '@/services/api';
import { Colors, Radius, Spacing, Typography } from '@/constants/theme';
import { useHealthPrefs } from '@/services/useHealthPrefs';
import type { TrackedMetric } from '@/services/api';

function num(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const n = Number(trimmed.replace(',', '.'));
  return Number.isFinite(n) ? n : null;
}

const METRIC_LABEL: Record<string, string> = {
  blood_pressure: 'launch.limitSystolic',
  blood_pressure_diastolic: 'launch.limitDiastolic',
  heart_rate: 'metrics.heartRate',
  weight: 'metrics.weight',
  glucose: 'metrics.glucose',
};

/** Server units are Spanish abbreviations; "lpm" is "bpm" in English. */
function unitLabel(unit: string, lang: string): string {
  return lang === 'en' && unit === 'lpm' ? 'bpm' : unit;
}

export default function Limits() {
  const { t, lang } = useLang();
  const { refreshGate, gate } = useAuth();
  const router = useRouter();
  const [rows, setRows] = useState<MetricLimitRow[]>([]);
  const [draft, setDraft] = useState<Record<string, { lower: string; upper: string }>>({});
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { tracked } = useHealthPrefs();
  // Glucose and weight limits only show once the person tracks them (they are still saved unchanged).
  const visible = (key: string) =>
    (key !== 'glucose' && key !== 'weight') || tracked.includes(key as TrackedMetric);
  const labelFor = (key: string) => (METRIC_LABEL[key] ? t(METRIC_LABEL[key]) : key);

  useEffect(() => {
    getLimits().then((res) => {
      setRows(res.limits);
      const next: Record<string, { lower: string; upper: string }> = {};
      for (const row of res.limits) {
        next[row.metric_key] = {
          lower: row.lower == null ? '' : String(row.lower),
          upper: row.upper == null ? '' : String(row.upper),
        };
      }
      setDraft(next);
    }).catch(() => {});
  }, []);

  const save = async () => {
    setSaving(true);
    setError(null);
    try {
      const limits = rows.map((row) => ({
        ...row,
        lower: num(draft[row.metric_key]?.lower ?? ''),
        upper: num(draft[row.metric_key]?.upper ?? ''),
      }));
      await confirmLimits(limits);
      await refreshGate();
      router.replace('/' as Href);
    } catch {
      setError(t('common.saveError'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Screen
      title={t('launch.limitsTitle')}
      // Opened from "More" once limits exist: give it a way back. As the first-run gate there is nowhere to go back to.
      onBack={gate?.limitsConfirmed && router.canGoBack() ? () => router.back() : undefined}
    >
      <Text style={styles.hint}>{t('launch.limitsHint')}</Text>
      {rows.filter((row) => visible(row.metric_key)).map((row) => (
        <Card key={row.metric_key} style={styles.card}>
          <Text style={styles.key}>{labelFor(row.metric_key)} {row.unit ? `(${unitLabel(row.unit, lang)})` : ''}</Text>
          <View style={styles.pair}>
            <TextInput
              style={styles.input}
              keyboardType="decimal-pad"
              accessibilityLabel={`${labelFor(row.metric_key)}, ${t('launch.lower')}`}
              placeholder={t('launch.lower')}
              placeholderTextColor={Colors.textTertiary}
              value={draft[row.metric_key]?.lower ?? ''}
              onChangeText={(value) => setDraft((prev) => ({ ...prev, [row.metric_key]: { ...prev[row.metric_key], lower: value, upper: prev[row.metric_key]?.upper ?? '' } }))}
            />
            <TextInput
              style={styles.input}
              keyboardType="decimal-pad"
              accessibilityLabel={`${labelFor(row.metric_key)}, ${t('launch.upper')}`}
              placeholder={t('launch.upper')}
              placeholderTextColor={Colors.textTertiary}
              value={draft[row.metric_key]?.upper ?? ''}
              onChangeText={(value) => setDraft((prev) => ({ ...prev, [row.metric_key]: { lower: prev[row.metric_key]?.lower ?? '', upper: value } }))}
            />
          </View>
        </Card>
      ))}
      {error ? <Text style={styles.error} accessibilityRole="alert">{error}</Text> : null}
      <Button label={t('launch.limitsConfirm')} onPress={save} loading={saving} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  hint: { ...Typography.body, color: Colors.textSecondary, marginBottom: Spacing.sm },
  error: { ...Typography.footnote, color: Colors.danger, marginBottom: Spacing.sm },
  card: { marginBottom: Spacing.sm, gap: Spacing.sm },
  key: { ...Typography.subhead, fontWeight: '700' },
  pair: { flexDirection: 'row', gap: Spacing.sm },
  input: {
    ...Typography.body,
    flex: 1,
    minHeight: 48,
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: Radius.md,
    paddingHorizontal: Spacing.sm,
    backgroundColor: Colors.surface,
  },
});
