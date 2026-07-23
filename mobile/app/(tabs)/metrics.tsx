import { useCallback, useMemo, useState } from 'react';
import { Alert, Pressable, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { Button, Card, EmptyState, Pill, Screen, SectionHeader } from '@/components/ui';
import { LineChart, type LineSeries } from '@/components/charts';
import { useLang } from '@/i18n';
import { deleteMetricEntry, getMetricEntries, type MetricEntry } from '@/services/api';
import { Colors, Spacing, Typography, ZoneColors, type StatusZone } from '@/constants/theme';
import { tapLight } from '@/services/haptics';

type MetricKey = 'blood_pressure' | 'heart_rate' | 'weight';

const RANGES = [30, 90, 180];

/**
 * Deterministic zone classification mirroring the doctor's thresholds seeded
 * on the backend (target 90–130 systolic, alarms at >180 / <90; diastolic
 * >110 / <60). Pure arithmetic — never AI.
 */
function bpZone(sys: number, dia: number | null): StatusZone {
  if (sys > 180 || sys < 90 || (dia != null && (dia > 110 || dia < 60))) return 'danger';
  if (sys > 130 || (dia != null && dia > 90)) return 'caution';
  return 'normal';
}

function hrZone(hr: number): StatusZone {
  if (hr < 40 || hr > 130) return 'danger';
  if (hr < 50 || hr > 100) return 'caution';
  return 'normal';
}

export default function Metrics() {
  const { t } = useLang();
  const router = useRouter();
  const [metric, setMetric] = useState<MetricKey>('blood_pressure');
  const [days, setDays] = useState(90);
  const [entries, setEntries] = useState<MetricEntry[]>([]);
  const [loading, setLoading] = useState(true);

  const load = useCallback((key: MetricKey, d: number) => {
    setLoading(true);
    getMetricEntries(key, d)
      .then(setEntries)
      .catch(() => setEntries([]))
      .finally(() => setLoading(false));
  }, []);

  useFocusEffect(useCallback(() => { load(metric, days); }, [load, metric, days]));

  const switchMetric = (key: MetricKey) => { tapLight(); setMetric(key); };

  const options: { key: MetricKey; label: string; icon: keyof typeof Ionicons.glyphMap }[] = [
    { key: 'blood_pressure', label: t('metrics.bloodPressure'), icon: 'heart-outline' },
    { key: 'heart_rate', label: t('metrics.heartRate'), icon: 'pulse-outline' },
    { key: 'weight', label: t('metrics.weight'), icon: 'scale-outline' },
  ];

  const series: LineSeries[] = useMemo(() => {
    if (metric === 'blood_pressure') {
      return [
        { name: 'sys', color: Colors.primary, data: entries.map((e) => ({ value: e.value })) },
        { name: 'dia', color: Colors.accent, data: entries.map((e) => ({ value: e.value_secondary ?? 0 })) },
      ];
    }
    return [{ name: metric, color: metric === 'weight' ? Colors.accent : Colors.primary, data: entries.map((e) => ({ value: e.value })) }];
  }, [entries, metric]);

  const stats = useMemo(() => computeStats(entries, metric), [entries, metric]);
  const unit = metric === 'blood_pressure' ? 'mmHg' : metric === 'heart_rate' ? t('metrics.unitBpm') : 'kg';
  const target = metric === 'blood_pressure' ? { min: 90, max: 130 } : null;

  const latest = entries[entries.length - 1] ?? null;
  const latestZone: StatusZone | null = latest
    ? metric === 'blood_pressure'
      ? bpZone(latest.value, latest.value_secondary)
      : metric === 'heart_rate'
        ? hrZone(latest.value)
        : null
    : null;

  const zoneLabel = (z: StatusZone) =>
    z === 'normal' ? t('metrics.zoneNormal') : z === 'caution' ? t('metrics.zoneCaution') : t('metrics.zoneDanger');
  const zoneTone = (z: StatusZone): 'success' | 'warning' | 'danger' =>
    z === 'normal' ? 'success' : z === 'caution' ? 'warning' : 'danger';

  const formatValue = (e: MetricEntry) =>
    metric === 'blood_pressure'
      ? `${Math.round(e.value)}/${Math.round(e.value_secondary ?? 0)}`
      : metric === 'weight'
        ? e.value.toFixed(1)
        : String(Math.round(e.value));

  const confirmDelete = (e: MetricEntry) => {
    Alert.alert(t('metrics.deleteReadingTitle'), t('metrics.deleteReadingBody'), [
      { text: t('common.cancel'), style: 'cancel' },
      {
        text: t('common.delete'),
        style: 'destructive',
        onPress: () => { deleteMetricEntry(e.id).then(() => load(metric, days)).catch(() => {}); },
      },
    ]);
  };

  return (
    <Screen title={t('metrics.title')}>
      <View style={styles.switcher}>
        {options.map((o) => {
          const active = metric === o.key;
          return (
            <Pressable key={o.key} onPress={() => switchMetric(o.key)} style={[styles.tab, active && styles.tabActive]} accessibilityRole="button">
              <Ionicons name={o.icon} size={18} color={active ? Colors.primary : Colors.textTertiary} />
              <Text style={[styles.tabText, active && styles.tabTextActive]}>{o.label}</Text>
            </Pressable>
          );
        })}
      </View>

      <Button label={t('metrics.addReading')} icon="add" onPress={() => router.push({ pathname: '/metric-form', params: { metric } })} style={styles.add} />

      {latest ? (
        <Card style={styles.latestCard}>
          <View style={styles.latestBody}>
            <Text style={styles.latestKicker}>{t('metrics.latestReading')}</Text>
            <View style={styles.latestValueRow}>
              <Text style={styles.latestValue}>{formatValue(latest)}</Text>
              <Text style={styles.latestUnit}>{unit}</Text>
            </View>
            <Text style={styles.latestDate}>
              {new Date(latest.measured_at).toLocaleDateString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}
            </Text>
          </View>
          {latestZone ? <Pill label={zoneLabel(latestZone)} tone={zoneTone(latestZone)} /> : null}
        </Card>
      ) : null}

      <SectionHeader
        title={t('metrics.trends')}
        action={
          <View style={styles.rangeRow}>
            {RANGES.map((d) => (
              <Pressable key={d} onPress={() => { tapLight(); setDays(d); }} style={[styles.rangeChip, days === d && styles.rangeChipActive]}>
                <Text style={[styles.rangeText, days === d && styles.rangeTextActive]}>{d}d</Text>
              </Pressable>
            ))}
          </View>
        }
      />
      <Card>
        {entries.length === 0 && !loading ? (
          <EmptyState icon="pulse-outline" message={t('metrics.empty')} />
        ) : (
          <>
            <LineChart series={series} unit={unit} targetMin={target?.min} targetMax={target?.max} emptyLabel={t('common.loading')} />
            {metric === 'blood_pressure' ? (
              <View style={styles.legendRow}>
                <Legend color={Colors.primary} label={t('metricForm.systolic')} />
                <Legend color={Colors.accent} label={t('metricForm.diastolic')} />
                <Legend color={ZoneColors.normal.fg} label={t('metrics.zoneNormal')} band />
              </View>
            ) : null}
          </>
        )}
      </Card>

      {stats && (
        <View style={styles.statsRow}>
          <StatCard label={t('metrics.statAvg')} value={stats.avg} unit={unit} />
          <StatCard label={t('metrics.statMax')} value={stats.max} unit={unit} />
          <StatCard label={t('metrics.statMin')} value={stats.min} unit={unit} />
        </View>
      )}

      {entries.length > 0 ? (
        <>
          <SectionHeader title={t('metrics.recentReadings')} />
          <Card style={styles.readingsCard}>
            {entries.slice(-7).reverse().map((e, i, arr) => (
              <View key={e.id} style={[styles.readingRow, i < arr.length - 1 && styles.readingRowBorder]}>
                <Text style={styles.readingDate}>
                  {new Date(e.measured_at).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}
                  {e.context ? ` · ${e.context === 'am' ? t('metricForm.contextAm') : t('metricForm.contextPm')}` : ''}
                </Text>
                <Text style={styles.readingValue}>{formatValue(e)} {unit}</Text>
                <Pressable onPress={() => confirmDelete(e)} hitSlop={10} accessibilityRole="button" accessibilityLabel={t('common.delete')}>
                  <Ionicons name="trash-outline" size={18} color={Colors.textTertiary} />
                </Pressable>
              </View>
            ))}
          </Card>
        </>
      ) : null}
    </Screen>
  );
}

function Legend({ color, label, band = false }: { color: string; label: string; band?: boolean }) {
  return (
    <View style={styles.legend}>
      <View style={[band ? styles.band : styles.dot, { backgroundColor: band ? `${color}22` : color }, band && { borderColor: color }]} />
      <Text style={styles.legendText}>{label}</Text>
    </View>
  );
}

function StatCard({ label, value, unit }: { label: string; value: string; unit: string }) {
  return (
    <Card style={styles.statCard}>
      <Text style={styles.statValue}>{value}</Text>
      <Text style={styles.statUnit}>{unit}</Text>
      <Text style={styles.statLabel}>{label}</Text>
    </Card>
  );
}

function computeStats(entries: MetricEntry[], metric: MetricKey): { avg: string; max: string; min: string } | null {
  if (entries.length === 0) return null;
  const values = entries.map((e) => e.value);
  const avg = values.reduce((a, b) => a + b, 0) / values.length;
  const fmt = (n: number) => (metric === 'weight' ? n.toFixed(1) : Math.round(n).toString());
  return { avg: fmt(avg), max: fmt(Math.max(...values)), min: fmt(Math.min(...values)) };
}

const styles = StyleSheet.create({
  switcher: { flexDirection: 'row', gap: Spacing.xs, backgroundColor: Colors.surfaceSunken, borderRadius: 14, padding: 4, marginBottom: Spacing.md },
  tab: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 4, paddingVertical: Spacing.sm, borderRadius: 10 },
  tabActive: { backgroundColor: Colors.surface },
  tabText: { ...Typography.caption, color: Colors.textTertiary, fontWeight: '700' },
  tabTextActive: { color: Colors.primary },
  add: { marginBottom: Spacing.sm },

  latestCard: { flexDirection: 'row', alignItems: 'center', gap: Spacing.md, marginTop: Spacing.sm },
  latestBody: { flex: 1 },
  latestKicker: { ...Typography.caption, color: Colors.textTertiary, textTransform: 'uppercase', letterSpacing: 0.6 },
  latestValueRow: { flexDirection: 'row', alignItems: 'baseline', gap: 6, marginTop: 2 },
  latestValue: { ...Typography.title1 },
  latestUnit: { ...Typography.subhead, color: Colors.textSecondary },
  latestDate: { ...Typography.footnote, marginTop: 2 },

  rangeRow: { flexDirection: 'row', gap: Spacing.xs },
  rangeChip: { paddingHorizontal: Spacing.sm, paddingVertical: 4, borderRadius: 999, backgroundColor: Colors.surfaceSunken },
  rangeChipActive: { backgroundColor: Colors.primary },
  rangeText: { ...Typography.caption, fontWeight: '700', color: Colors.textSecondary },
  rangeTextActive: { color: Colors.textOnPrimary },

  legendRow: { flexDirection: 'row', gap: Spacing.lg, marginTop: Spacing.sm, justifyContent: 'center', flexWrap: 'wrap' },
  legend: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  dot: { width: 10, height: 10, borderRadius: 5 },
  band: { width: 14, height: 10, borderRadius: 3, borderWidth: 1 },
  legendText: { ...Typography.caption },

  statsRow: { flexDirection: 'row', gap: Spacing.md, marginTop: Spacing.md },
  statCard: { flex: 1, alignItems: 'center' },
  statValue: { ...Typography.title2 },
  statUnit: { ...Typography.caption, color: Colors.textTertiary },
  statLabel: { ...Typography.footnote, marginTop: Spacing.xs, textAlign: 'center' },

  readingsCard: { gap: 0 },
  readingRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.md, paddingVertical: Spacing.sm },
  readingRowBorder: { borderBottomWidth: 1, borderBottomColor: Colors.border },
  readingDate: { ...Typography.footnote, flex: 1 },
  readingValue: { ...Typography.body, fontWeight: '700' },
});
