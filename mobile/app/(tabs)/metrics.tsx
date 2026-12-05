import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Pressable, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { Button, Card, EmptyState, LoadErrorBanner, Pill, Screen, SectionHeader } from '@/components/ui';
import { DisclaimerFooter } from '@/components/DisclaimerFooter';
import { LineChart, type LineSeries } from '@/components/charts';
import { useLang } from '@/i18n';
import { apiPaths, deleteMetricEntry, getLimits, getMetricEntries, readCachedGet, type MetricEntry, type MetricLimitRow } from '@/services/api';
import { outsideConfirmedLimit } from '@/services/consentFlow';
import { BrandTint, Colors, Spacing, Typography, ZoneColors, type StatusZone } from '@/constants/theme';
import { tapLight } from '@/services/haptics';
import { formatDate, formatDateTime, formatTime } from '@/services/datetime';
import { bmi, kgToLb, type WeightUnit } from '@/services/healthMetrics';
import { useHealthPrefs } from '@/services/useHealthPrefs';

type MetricKey = 'blood_pressure' | 'heart_rate' | 'weight' | 'glucose';

const RANGES = [30, 90, 180];

function zoneFor(
  confirmed: boolean,
  limits: MetricLimitRow[],
  metric: MetricKey,
  value: number,
  secondary: number | null,
): StatusZone | null {
  const mark = outsideConfirmedLimit(confirmed, limits, metric, value, secondary);
  if (mark === 'outside') return 'danger';
  if (mark === 'inside') return 'normal';
  return null;
}

export default function Metrics() {
  const { t, lang } = useLang();
  const router = useRouter();
  const [metric, setMetric] = useState<MetricKey>('blood_pressure');
  const [days, setDays] = useState(90);
  const [entries, setEntries] = useState<MetricEntry[]>([]);
  const [limits, setLimits] = useState<MetricLimitRow[]>([]);
  const [limitsConfirmed, setLimitsConfirmed] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [historyExpanded, setHistoryExpanded] = useState(false);
  const { tracked, profile, weightUnit, heightCm } = useHealthPrefs();
  // Open on the first metric the person tracks, once their profile is known.
  const pickedInitial = useRef(false);
  useEffect(() => {
    if (pickedInitial.current || !profile) return;
    pickedInitial.current = true;
    setMetric(tracked[0] ?? 'blood_pressure');
  }, [profile, tracked]);
  const shown = useCallback(
    (v: number) => (metric === 'weight' && weightUnit === 'lb' ? kgToLb(v) : v),
    [metric, weightUnit],
  );

  const load = useCallback((key: MetricKey, d: number) => {
    setLoading(true);
    let landed = false;
    let primed = false;
    readCachedGet<MetricEntry[]>(apiPaths.metricEntries(key, d))
      .then((cached) => {
        if (cached && !landed) { primed = true; setEntries(cached); setLoading(false); }
      })
      .catch(() => {});
    getMetricEntries(key, d)
      .then((fresh) => { landed = true; setEntries(fresh); setLoadError(false); })
      .catch(() => { setLoadError(true); if (!landed && !primed) setEntries([]); })
      .finally(() => setLoading(false));
  }, []);

  useFocusEffect(useCallback(() => {
    load(metric, days);
    getLimits()
      .then((res) => {
        setLimits(res.limits);
        setLimitsConfirmed(!!res.confirmed_at);
      })
      .catch(() => {
        setLimits([]);
        setLimitsConfirmed(false);
      });
  }, [load, metric, days]));

  const switchMetric = (key: MetricKey) => { tapLight(); setMetric(key); };

  const options: { key: MetricKey; label: string; icon: keyof typeof Ionicons.glyphMap }[] = [
    { key: 'blood_pressure', label: t('metrics.bloodPressure'), icon: 'heart-outline' },
    { key: 'heart_rate', label: t('metrics.heartRate'), icon: 'pulse-outline' },
    { key: 'weight', label: t('metrics.weight'), icon: 'scale-outline' },
    { key: 'glucose', label: t('metrics.glucose'), icon: 'water-outline' },
  ];

  const series: LineSeries[] = useMemo(() => {
    if (metric === 'blood_pressure') {
      return [
        { name: 'sys', color: Colors.primary, data: entries.map((e) => ({ value: e.value })) },
        { name: 'dia', color: Colors.accent, data: entries.map((e) => ({ value: e.value_secondary ?? 0 })) },
      ];
    }
    const color = metric === 'weight' ? Colors.accent : metric === 'glucose' ? Colors.info : Colors.primary;
    return [{ name: metric, color, data: entries.map((e) => ({ value: shown(e.value) })) }];
  }, [entries, metric, shown]);

  const stats = useMemo(() => computeStats(entries, metric, weightUnit), [entries, metric, weightUnit]);
  const unit =
    metric === 'blood_pressure' ? 'mmHg'
      : metric === 'heart_rate' ? t('metrics.unitBpm')
        : metric === 'glucose' ? 'mg/dL'
          : weightUnit;
  const bound = limits.find((row) => row.metric_key === metric);
  const target = limitsConfirmed && bound && bound.lower != null && bound.upper != null
    ? { min: shown(bound.lower), max: shown(bound.upper) }
    : null;
  const contextLabel = (c: string) =>
    c === 'am' ? t('metricForm.contextAm')
      : c === 'pm' ? t('metricForm.contextPm')
        : c ? t(`metrics.glucoseCtx_${c}`) : '';
  const latestBmi = metric === 'weight' && entries.length ? bmi(entries[entries.length - 1].value, heightCm) : null;
  const weightDelta = metric === 'weight' && entries.length > 1
    ? shown(entries[entries.length - 1].value) - shown(entries[0].value)
    : null;

  const latest = entries[entries.length - 1] ?? null;
  const latestZone: StatusZone | null = latest
    ? zoneFor(limitsConfirmed, limits, metric, latest.value, latest.value_secondary)
    : null;

  const zoneLabel = (z: StatusZone) =>
    z === 'normal' ? t('metrics.zoneNormal') : z === 'caution' ? t('metrics.zoneCaution') : t('metrics.zoneDanger');
  const zoneTone = (z: StatusZone): 'success' | 'warning' | 'danger' =>
    z === 'normal' ? 'success' : z === 'caution' ? 'warning' : 'danger';

  const formatValue = (e: MetricEntry) =>
    metric === 'blood_pressure'
      ? `${Math.round(e.value)}/${Math.round(e.value_secondary ?? 0)}`
      : metric === 'weight'
        ? shown(e.value).toFixed(1)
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
      {/* 2×2 grid — avoids the cramped overlapping row of long Spanish labels. */}
      <View style={styles.switcher}>
        {options.map((o) => {
          const active = metric === o.key;
          return (
            <Pressable
              key={o.key}
              onPress={() => switchMetric(o.key)}
              style={[styles.tab, active && styles.tabActive]}
              accessibilityRole="button"
              accessibilityState={{ selected: active }}
              accessibilityLabel={o.label}
            >
              <Ionicons name={o.icon} size={22} color={active ? Colors.primary : Colors.textTertiary} />
              <Text style={[styles.tabText, active && styles.tabTextActive]} numberOfLines={2}>
                {o.label}
              </Text>
            </Pressable>
          );
        })}
      </View>

      <Button
        label={t('metrics.addReading')}
        icon="add"
        onPress={() => router.push({ pathname: '/metric-form', params: { metric } })}
        style={styles.add}
      />

      <Pressable
        onPress={() => { tapLight(); router.push('/assistant'); }}
        style={({ pressed }) => [styles.askCard, pressed && { opacity: 0.9 }]}
        accessibilityRole="button"
        accessibilityLabel={t('assistant.title')}
      >
        <View style={styles.askIcon}>
          <Ionicons name="sparkles" size={20} color={Colors.primary} />
        </View>
        <View style={styles.askBody}>
          <Text style={styles.askTitle}>{t('assistant.quickAsk')}</Text>
          <Text style={styles.askSub}>{t('assistant.quickAskHint')}</Text>
        </View>
        <Ionicons name="chevron-forward" size={18} color={Colors.textTertiary} />
      </Pressable>

      {latest ? (
        <Card style={styles.latestCard}>
          <View style={styles.latestBody}>
            <Text style={styles.latestKicker}>{t('metrics.latestReading')}</Text>
            <View style={styles.latestValueRow}>
              <Text style={styles.latestValue}>{formatValue(latest)}</Text>
              <Text style={styles.latestUnit}>{unit}</Text>
            </View>
            <Text style={styles.latestDate}>
              {formatDateTime(latest.measured_at, lang, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}
            </Text>
            {metric === 'glucose' && latest.context ? <Text style={styles.latestDate}>{contextLabel(latest.context)}</Text> : null}
            {latestBmi != null ? (
              <>
                <Text style={styles.bmiLine} accessibilityLabel={t('metrics.bmiA11y', { bmi: latestBmi })}>{t('metrics.bmiLine', { bmi: latestBmi })}</Text>
                <Text style={styles.zoneNote}>{t('metrics.bmiNote')}</Text>
              </>
            ) : null}
            {weightDelta != null ? (
              <Text style={styles.latestDate}>
                {t('metrics.weightChange', { delta: `${weightDelta > 0 ? '+' : ''}${weightDelta.toFixed(1)}`, unit: weightUnit })}
              </Text>
            ) : null}
            {latestZone ? <Text style={styles.zoneNote}>{t('metrics.zoneNote')}</Text> : null}
          </View>
          {latestZone ? <Pill label={zoneLabel(latestZone)} tone={zoneTone(latestZone)} /> : null}
        </Card>
      ) : null}

      <SectionHeader
        title={t('metrics.trends')}
        action={
          <View style={styles.rangeRow}>
            {RANGES.map((d) => (
              <Pressable
                key={d}
                onPress={() => { tapLight(); setDays(d); }}
                style={[styles.rangeChip, days === d && styles.rangeChipActive]}
                accessibilityRole="button"
                accessibilityState={{ selected: days === d }}
                accessibilityLabel={t('report.periodLabel', { n: d })}
              >
                <Text style={[styles.rangeText, days === d && styles.rangeTextActive]}>{d}d</Text>
              </Pressable>
            ))}
          </View>
        }
      />
      {loadError ? <LoadErrorBanner onRetry={() => load(metric, days)} /> : null}
      <Card>
        {entries.length === 0 && !loading && !loadError ? (
          <View style={styles.emptyWrap}>
            <EmptyState icon="pulse-outline" message={t('metrics.empty')} />
            <Button
              label={t('metrics.emptyCta')}
              icon="add"
              variant="secondary"
              onPress={() => router.push({ pathname: '/metric-form', params: { metric } })}
              style={styles.emptyCta}
            />
          </View>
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
          <SectionHeader title={t('metrics.historyAll')} />
          <Card style={styles.readingsCard}>
            {(historyExpanded ? [...entries].reverse() : [...entries].slice(-12).reverse()).map((e, i, arr) => {
              const zone = zoneFor(limitsConfirmed, limits, metric, e.value, e.value_secondary);
              return (
                <View key={e.id} style={[styles.readingRow, i < arr.length - 1 && styles.readingRowBorder]}>
                  <View style={styles.readingMeta}>
                    <Text style={styles.readingDate}>
                      {formatDate(e.measured_at, lang, { weekday: 'short', day: 'numeric', month: 'short' })}
                      {' · '}
                      {formatTime(e.measured_at, lang)}
                    </Text>
                    <Text style={styles.readingContext}>
                      {contextLabel(e.context)}
                      {zone ? `${e.context ? ' · ' : ''}${zoneLabel(zone)}` : ''}
                    </Text>
                  </View>
                  <Text style={styles.readingValue}>{formatValue(e)}</Text>
                  <Pressable onPress={() => confirmDelete(e)} hitSlop={12} accessibilityRole="button" accessibilityLabel={t('common.delete')} style={{ minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' }}>
                    <Ionicons name="trash-outline" size={18} color={Colors.textTertiary} />
                  </Pressable>
                </View>
              );
            })}
          </Card>
          {entries.length > 12 ? (
            <Pressable
              onPress={() => { tapLight(); setHistoryExpanded((v) => !v); }}
              style={styles.showMore}
              accessibilityRole="button"
            >
              <Text style={styles.showMoreText}>{historyExpanded ? t('metrics.showLess') : t('metrics.showMore')}</Text>
            </Pressable>
          ) : null}
        </>
      ) : null}
      <DisclaimerFooter text={t('common.disclaimer')} />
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

function computeStats(entries: MetricEntry[], metric: MetricKey, weightUnit: WeightUnit): { avg: string; max: string; min: string } | null {
  if (entries.length === 0) return null;
  const values = entries.map((e) => (metric === 'weight' && weightUnit === 'lb' ? kgToLb(e.value) : e.value));
  const avg = values.reduce((a, b) => a + b, 0) / values.length;
  const fmt = (n: number) => (metric === 'weight' ? n.toFixed(1) : Math.round(n).toString());
  return { avg: fmt(avg), max: fmt(Math.max(...values)), min: fmt(Math.min(...values)) };
}

const styles = StyleSheet.create({
  bmiLine: { ...Typography.subhead, fontWeight: '600', marginTop: Spacing.xs },
  switcher: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.sm,
    marginBottom: Spacing.md,
  },
  tab: {
    width: '48%',
    flexGrow: 1,
    minHeight: 72,
    paddingVertical: Spacing.md,
    paddingHorizontal: Spacing.sm,
    borderRadius: 14,
    backgroundColor: Colors.surfaceSunken,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  tabActive: {
    backgroundColor: Colors.surface,
    borderWidth: 1.5,
    borderColor: Colors.primary,
  },
  tabText: {
    ...Typography.footnote,
    color: Colors.textTertiary,
    fontWeight: '700',
    textAlign: 'center',
    paddingHorizontal: 2,
  },
  tabTextActive: { color: Colors.primary },
  add: { marginBottom: Spacing.sm },

  askCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.md,
    backgroundColor: BrandTint.redFill,
    borderRadius: 14,
    padding: Spacing.md,
    marginBottom: Spacing.md,
    borderWidth: 1,
    borderColor: BrandTint.redBorder,
    minHeight: 64,
  },
  askIcon: {
    width: 40, height: 40, borderRadius: 20,
    backgroundColor: Colors.surface, alignItems: 'center', justifyContent: 'center',
  },
  askBody: { flex: 1 },
  askTitle: { ...Typography.headline, color: Colors.primary },
  askSub: { ...Typography.footnote, color: Colors.textSecondary, marginTop: 2 },

  latestCard: { flexDirection: 'row', alignItems: 'center', gap: Spacing.md, marginTop: Spacing.sm },
  latestBody: { flex: 1 },
  latestKicker: { ...Typography.caption, color: Colors.textTertiary, textTransform: 'uppercase', letterSpacing: 0.6 },
  latestValueRow: { flexDirection: 'row', alignItems: 'baseline', gap: 6, marginTop: 2 },
  latestValue: { ...Typography.title1 },
  latestUnit: { ...Typography.subhead, color: Colors.textSecondary },
  latestDate: { ...Typography.footnote, marginTop: 2 },
  zoneNote: { ...Typography.caption, color: Colors.textTertiary, marginTop: Spacing.xs },

  emptyWrap: { gap: Spacing.md, paddingVertical: Spacing.sm },
  emptyCta: { alignSelf: 'stretch' },

  rangeRow: { flexDirection: 'row', gap: Spacing.xs },
  rangeChip: { paddingHorizontal: Spacing.sm, paddingVertical: 6, borderRadius: 999, backgroundColor: Colors.surfaceSunken, minHeight: 32, justifyContent: 'center' },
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
  readingMeta: { flex: 1, gap: 2 },
  readingDate: { ...Typography.footnote, color: Colors.textSecondary },
  readingContext: { ...Typography.caption, color: Colors.textTertiary },
  readingValue: { ...Typography.body, fontWeight: '700', color: Colors.primary },
  showMore: { alignItems: 'center', paddingVertical: Spacing.md },
  showMoreText: { ...Typography.subhead, color: Colors.primary, fontWeight: '700' },
});
