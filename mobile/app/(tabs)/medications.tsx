import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { Button, Card, EmptyState, LoadErrorBanner, Pill, Screen } from '@/components/ui';
import { useLang } from '@/i18n';
import { apiPaths, getMedicationAdherence, getMedications, readCachedGet, type Medication, type MedicationAdherence } from '@/services/api';
import { adherenceLine } from '@/services/doseNotes';
import { localISODate } from '@/services/dates';
import { formatISODay } from '@/services/datetime';
import { treatmentStatus } from '@/services/schedule';
import { needsRefill, remainingUnits } from '@/services/refill';
import { BrandTint, Colors, Radius, Spacing, Typography } from '@/constants/theme';
import { tapLight } from '@/services/haptics';

function scheduleSummary(med: Medication, t: (k: string) => string): string {
  const weekdayLabels = [t('weekdays.mon'), t('weekdays.tue'), t('weekdays.wed'), t('weekdays.thu'), t('weekdays.fri'), t('weekdays.sat'), t('weekdays.sun')];
  switch (med.schedule_type) {
    case 'fixed_times':
      return med.times.join(' · ');
    case 'every_x_hours':
      return `${t('medForm.schedEveryX')}: ${med.interval_hours}h`;
    case 'weekly':
      return `${weekdayLabels[med.weekday ?? 0]} · ${med.times[0] ?? ''}`;
    case 'daily':
    default:
      return `${t('medForm.schedDaily')} · ${med.times[0] ?? ''}`;
  }
}


/** The next dose change that has not yet taken effect. */
function upcomingDoseChange(med: Medication): { date: string; dose: string } | null {
  const today = localISODate();
  const future = (med.dose_changes || [])
    .filter((dc) => dc.effective_date >= today)
    .sort((a, b) => a.effective_date.localeCompare(b.effective_date));
  return future[0] ? { date: future[0].effective_date, dose: future[0].new_dose } : null;
}

function AdherenceRow({ row, t }: { row: MedicationAdherence | undefined; t: (k: string, v?: Record<string, string | number>) => string }) {
  const line = adherenceLine(row);
  if (line.kind === 'none') return null;
  if (line.kind === 'early') {
    return <Text style={styles.adh}>{t('adherence.early', { taken: line.taken, expected: line.expected })}</Text>;
  }
  return (
    <View style={styles.adhWrap} accessible accessibilityLabel={t('adherence.a11y', { taken: line.taken, expected: line.expected, percent: line.percent })}>
      <Text style={styles.adh}>
        {t('adherence.counts', { taken: line.taken, expected: line.expected, percent: line.percent })}
      </Text>
      <View style={styles.adhBar}>
        <View style={[styles.adhFill, { width: `${Math.max(2, Math.min(100, line.percent))}%` }]} />
      </View>
      {line.unrecorded > 0 || line.notTaken > 0 ? (
        <Text style={styles.adhSub}>
          {[
            line.notTaken > 0 ? t(line.notTaken === 1 ? 'adherence.notTakenOne' : 'adherence.notTaken', { n: line.notTaken }) : '',
            line.unrecorded > 0 ? t('adherence.unrecorded', { n: line.unrecorded }) : '',
          ].filter(Boolean).join(' · ')}
        </Text>
      ) : null}
    </View>
  );
}

export default function Medications() {
  const { t, lang } = useLang();
  const router = useRouter();
  const [meds, setMeds] = useState<Medication[]>([]);
  const [showArchived, setShowArchived] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);

  const networkLanded = useRef(false);
  const [adherence, setAdherence] = useState<Record<number, MedicationAdherence>>({});

  const load = useCallback(() => {
    // Older servers do not have this endpoint: the cards simply show no line.
    getMedicationAdherence(30)
      .then((rows) => setAdherence(Object.fromEntries(rows.map((r) => [r.medication_id, r]))))
      .catch(() => {});
    getMedications(true)
      .then((m) => { networkLanded.current = true; setMeds(m); setLoadError(false); })
      .catch(() => setLoadError(true))
      .finally(() => setLoading(false));
  }, []);

  // Instant paint from the last-known list while the network round-trip runs.
  useEffect(() => {
    readCachedGet<Medication[]>(apiPaths.medications(true))
      .then((cached) => {
        if (cached && !networkLanded.current) { setMeds(cached); setLoading(false); }
      })
      .catch(() => {});
  }, []);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  const active = useMemo(() => meds.filter((m) => !m.archived), [meds]);
  const archived = useMemo(() => meds.filter((m) => m.archived), [meds]);

  const renderMed = (med: Medication) => {
    const refill = needsRefill(med);
    const left = remainingUnits(med);
    const change = upcomingDoseChange(med);
    const status = treatmentStatus(med);
    const treatment = status
      ? { label: t(status.labelKey, status.vars), tone: status.tone }
      : null;
    return (
      <Pressable
        key={med.id}
        onPress={() => { tapLight(); router.push({ pathname: '/medication-form', params: { id: String(med.id) } }); }}
        style={({ pressed }) => [pressed && styles.pressed]}
        accessibilityRole="button"
        accessibilityLabel={`${med.name} ${med.dose}`}
      >
        <Card style={[styles.medCard, med.archived && styles.medCardArchived]}>
          <View style={styles.medIcon}>
            <Ionicons name={med.is_injection ? 'fitness-outline' : 'medical'} size={22} color={Colors.primary} />
          </View>
          <View style={styles.medBody}>
            <Text style={styles.medName}>{med.name}{med.dose ? ` · ${med.dose}` : ''}</Text>
            <Text style={styles.medSchedule}>{scheduleSummary(med, t)}</Text>
            {med.notes ? <Text style={styles.medNotes} numberOfLines={2}>{med.notes}</Text> : null}
            {!med.archived ? <AdherenceRow row={adherence[med.id]} t={t} /> : null}
            {change ? (
              <Text style={styles.medChange}>
                {t('medForm.upcomingDoseChange', { dose: change.dose, date: formatISODay(change.date, lang) })}
              </Text>
            ) : null}
            <View style={styles.tags}>
              {refill ? <Pill label={t('meds.refillSoon')} tone="danger" /> : null}
              {!refill && left != null ? <Pill label={t('meds.remainingCount', { n: left })} tone="neutral" /> : null}
              {treatment ? <Pill label={treatment.label} tone={treatment.tone} /> : null}
              {med.course_type === 'short' && !treatment ? <Pill label={t('medForm.courseShort')} tone="warning" /> : null}
              {med.is_injection ? <Pill label={t('medForm.formInjection')} tone="brand" /> : null}
            </View>
          </View>
          <Ionicons name="chevron-forward" size={18} color={Colors.textTertiary} />
        </Card>
      </Pressable>
    );
  };

  return (
    <Screen title={t('meds.title')}>
      <View style={styles.actions}>
        <Button
          label={t('meds.scanPrescription')}
          icon="camera-outline"
          variant="primary"
          onPress={() => router.push('/scan-prescription')}
        />
        <Button label={t('meds.addMedication')} icon="add" variant="secondary" onPress={() => router.push('/medication-form')} />
      </View>

      {loadError ? <LoadErrorBanner onRetry={load} /> : null}

      <View style={styles.list}>
        {active.length === 0 && !loading && !loadError ? (
          <Card><EmptyState icon="medical-outline" message={t('meds.empty')} /></Card>
        ) : (
          active.map(renderMed)
        )}
      </View>

      {archived.length > 0 ? (
        <>
          <Pressable
            onPress={() => { tapLight(); setShowArchived((v) => !v); }}
            style={styles.archiveToggle}
            accessibilityRole="button"
            accessibilityLabel={showArchived ? t('meds.hideArchived') : t('meds.showArchived', { n: archived.length })}
            accessibilityState={{ expanded: showArchived }}
          >
            <Ionicons name={showArchived ? 'chevron-down' : 'chevron-forward'} size={16} color={Colors.textSecondary} />
            <Text style={styles.archiveToggleText}>
              {showArchived ? t('meds.hideArchived') : t('meds.showArchived', { n: archived.length })}
            </Text>
          </Pressable>
          {showArchived ? <View style={styles.list}>{archived.map(renderMed)}</View> : null}
        </>
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  adhWrap: { marginTop: 6, gap: 4 },
  adh: { ...Typography.footnote, color: Colors.textSecondary, marginTop: 4 },
  adhSub: { ...Typography.caption, color: Colors.textTertiary },
  adhBar: { height: 6, borderRadius: 3, backgroundColor: Colors.surfaceSunken, overflow: 'hidden' },
  adhFill: { height: 6, borderRadius: 3, backgroundColor: Colors.primary },
  actions: { gap: Spacing.md },
  list: { marginTop: Spacing.lg, gap: Spacing.md },
  pressed: { opacity: 0.9 },
  medCard: { flexDirection: 'row', alignItems: 'center', gap: Spacing.md },
  medCardArchived: { opacity: 0.6 },
  medIcon: {
    width: 44, height: 44, borderRadius: Radius.full, backgroundColor: BrandTint.redFill,
    alignItems: 'center', justifyContent: 'center',
  },
  medBody: { flex: 1 },
  medName: { ...Typography.headline },
  medSchedule: { ...Typography.footnote, marginTop: 2 },
  medNotes: { ...Typography.footnote, color: Colors.textSecondary, marginTop: 4, lineHeight: 18 },
  medChange: { ...Typography.footnote, color: Colors.info, marginTop: 2 },
  tags: { flexDirection: 'row', gap: Spacing.xs, marginTop: Spacing.sm, flexWrap: 'wrap' },
  archiveToggle: { flexDirection: 'row', alignItems: 'center', gap: Spacing.xs, marginTop: Spacing.lg, paddingVertical: Spacing.sm },
  archiveToggleText: { ...Typography.subhead, color: Colors.textSecondary, fontWeight: '600' },
});
