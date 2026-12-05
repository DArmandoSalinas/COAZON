/** Choose which metrics to track (at least one) and the weight unit. Used in onboarding and Profile. */
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useLang } from '@/i18n';
import type { TrackedMetric } from '@/services/api';
import { TRACKABLE, type WeightUnit } from '@/services/healthMetrics';
import { Colors, Radius, Spacing, Typography } from '@/constants/theme';
import { tapLight } from '@/services/haptics';

const ICON: Record<TrackedMetric, keyof typeof Ionicons.glyphMap> = {
  blood_pressure: 'heart-outline',
  glucose: 'water-outline',
  weight: 'scale-outline',
};
const LABEL: Record<TrackedMetric, string> = {
  blood_pressure: 'metrics.bloodPressure',
  glucose: 'metrics.glucose',
  weight: 'metrics.weight',
};

export function toggleTracked(current: TrackedMetric[], key: TrackedMetric): TrackedMetric[] {
  const has = current.includes(key);
  if (has && current.length === 1) return current; // keep at least one
  const next = has ? current.filter((k) => k !== key) : [...current, key];
  return TRACKABLE.filter((k) => next.includes(k));
}

export function TrackedMetricsPicker({
  tracked,
  onChange,
  weightUnit,
  onWeightUnit,
}: {
  tracked: TrackedMetric[];
  onChange: (next: TrackedMetric[]) => void;
  weightUnit: WeightUnit;
  onWeightUnit: (u: WeightUnit) => void;
}) {
  const { t } = useLang();
  return (
    <View>
      <Text style={styles.label}>{t('tracking.title')}</Text>
      <Text style={styles.hint}>{t('tracking.hint')}</Text>
      <View style={styles.list}>
        {TRACKABLE.map((key) => {
          const on = tracked.includes(key);
          return (
            <Pressable
              key={key}
              testID={`track-${key}-${on ? 'on' : 'off'}`}
              onPress={() => { tapLight(); onChange(toggleTracked(tracked, key)); }}
              style={[styles.row, on && styles.rowOn]}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: on }}
              accessibilityLabel={t(LABEL[key])}
            >
              <Ionicons name={ICON[key]} size={22} color={on ? Colors.primary : Colors.textTertiary} />
              <Text style={[styles.rowText, on && styles.rowTextOn]}>{t(LABEL[key])}</Text>
              <Ionicons name={on ? 'checkbox' : 'square-outline'} size={24} color={on ? Colors.primary : Colors.textTertiary} />
            </Pressable>
          );
        })}
      </View>
      <Text style={styles.label}>{t('tracking.weightUnit')}</Text>
      <View style={styles.seg} accessibilityRole="radiogroup" accessibilityLabel={t('tracking.weightUnit')}>
        {(['kg', 'lb'] as const).map((u) => {
          const on = weightUnit === u;
          return (
            <Pressable
              key={u}
              testID={`unit-${u}-${on ? 'on' : 'off'}`}
              onPress={() => { tapLight(); onWeightUnit(u); }}
              style={[styles.segBtn, on && styles.segBtnOn]}
              accessibilityRole="radio"
              accessibilityState={{ selected: on }}
              accessibilityLabel={u === 'kg' ? t('tracking.kg') : t('tracking.lb')}
            >
              <Text style={[styles.segText, on && styles.segTextOn]}>{u}</Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  label: { ...Typography.subhead, fontWeight: '700', marginTop: Spacing.lg, marginBottom: Spacing.xs },
  hint: { ...Typography.footnote, color: Colors.textSecondary, marginBottom: Spacing.sm },
  list: { gap: Spacing.sm },
  row: {
    flexDirection: 'row', alignItems: 'center', gap: Spacing.md, minHeight: 52,
    paddingHorizontal: Spacing.md, borderRadius: Radius.md, borderWidth: 1,
    borderColor: Colors.border, backgroundColor: Colors.surface,
  },
  rowOn: { borderColor: Colors.primary },
  rowText: { ...Typography.body, flex: 1, color: Colors.textSecondary },
  rowTextOn: { color: Colors.text, fontWeight: '600' },
  seg: { flexDirection: 'row', gap: Spacing.sm },
  segBtn: {
    flex: 1, minHeight: 48, alignItems: 'center', justifyContent: 'center',
    borderRadius: Radius.md, borderWidth: 1, borderColor: Colors.border, backgroundColor: Colors.surface,
  },
  segBtnOn: { backgroundColor: Colors.primary, borderColor: Colors.primary },
  segText: { ...Typography.body, fontWeight: '600', color: Colors.text },
  segTextOn: { color: Colors.textOnPrimary },
});
