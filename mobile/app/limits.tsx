import { useEffect, useState } from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';
import { useRouter, type Href } from 'expo-router';
import { Button, Card, Screen } from '@/components/ui';
import { useAuth } from '@/context/AuthContext';
import { useLang } from '@/i18n';
import { confirmLimits, getLimits, type MetricLimitRow } from '@/services/api';
import { Colors, Radius, Spacing, Typography } from '@/constants/theme';

function num(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const n = Number(trimmed.replace(',', '.'));
  return Number.isFinite(n) ? n : null;
}

export default function Limits() {
  const { t } = useLang();
  const { refreshGate } = useAuth();
  const router = useRouter();
  const [rows, setRows] = useState<MetricLimitRow[]>([]);
  const [draft, setDraft] = useState<Record<string, { lower: string; upper: string }>>({});
  const [label, setLabel] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    getLimits().then((res) => {
      setRows(res.limits);
      setLabel(res.reference_label);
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
    try {
      const limits = rows.map((row) => ({
        ...row,
        lower: num(draft[row.metric_key]?.lower ?? ''),
        upper: num(draft[row.metric_key]?.upper ?? ''),
      }));
      await confirmLimits(limits);
      await refreshGate();
      router.replace('/' as Href);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Screen title={t('launch.limitsTitle')}>
      <Text style={styles.hint}>{t('launch.limitsHint')}</Text>
      {label ? <Text style={styles.ref}>{label}</Text> : null}
      {rows.map((row) => (
        <Card key={row.metric_key} style={styles.card}>
          <Text style={styles.key}>{row.metric_key} {row.unit ? `(${row.unit})` : ''}</Text>
          <View style={styles.pair}>
            <TextInput
              style={styles.input}
              keyboardType="decimal-pad"
              accessibilityLabel={`${row.metric_key} ${t('launch.lower')}`}
              placeholder={t('launch.lower')}
              placeholderTextColor={Colors.textTertiary}
              value={draft[row.metric_key]?.lower ?? ''}
              onChangeText={(value) => setDraft((prev) => ({ ...prev, [row.metric_key]: { ...prev[row.metric_key], lower: value, upper: prev[row.metric_key]?.upper ?? '' } }))}
            />
            <TextInput
              style={styles.input}
              keyboardType="decimal-pad"
              accessibilityLabel={`${row.metric_key} ${t('launch.upper')}`}
              placeholder={t('launch.upper')}
              placeholderTextColor={Colors.textTertiary}
              value={draft[row.metric_key]?.upper ?? ''}
              onChangeText={(value) => setDraft((prev) => ({ ...prev, [row.metric_key]: { lower: prev[row.metric_key]?.lower ?? '', upper: value } }))}
            />
          </View>
        </Card>
      ))}
      <Button label={t('launch.limitsConfirm')} onPress={save} loading={saving} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  hint: { ...Typography.body, color: Colors.textSecondary, marginBottom: Spacing.sm },
  ref: { ...Typography.caption, color: Colors.textTertiary, marginBottom: Spacing.md },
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
