import { reportRowKey } from '@/services/doseNotes';
import { diaryHeadlinePercent } from '@/services/reportCoverage';
import { useCallback, useState } from 'react';
import { Alert, Pressable, Share, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect } from 'expo-router';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import { Button, Card, EmptyState, Pill, Screen, SectionHeader } from '@/components/ui';
import { DisclaimerFooter } from '@/components/DisclaimerFooter';
import { useLang } from '@/i18n';
import {
  aiSummary,
  getAiStatus,
  getMetricEntries,
  getReportSummary,
  type MetricEntry,
  type ReportSummary,
} from '@/services/api';
import { Colors, Radius, Spacing, Typography } from '@/constants/theme';
import { tapLight } from '@/services/haptics';
import { formatDate, formatDateTime, type AppLang } from '@/services/datetime';
import { glucoseRows, weightLines, weightText } from '@/services/reportSections';
import { ageFromBirth, appLang, buildHtml, formatVal } from '@/services/reportHtml';
import { useHealthPrefs } from '@/services/useHealthPrefs';


const PERIODS = [7, 30, 90];

export default function Report() {
  const { t, lang } = useLang();
  const { weightUnit } = useHealthPrefs();
  const [days, setDays] = useState(30);
  const [data, setData] = useState<ReportSummary | null>(null);
  const [bpDiary, setBpDiary] = useState<MetricEntry[]>([]);
  const [aiText, setAiText] = useState('');
  const [aiError, setAiError] = useState<string | null>(null);
  const [aiAvailable, setAiAvailable] = useState(false);
  const [loadingAi, setLoadingAi] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);
  const [loadError, setLoadError] = useState(false);

  const load = useCallback((d: number) => {
    setLoadError(false);
    getReportSummary(d, lang)
      .then(setData)
      .catch(() => { setData(null); setLoadError(true); });
    getMetricEntries('blood_pressure', d)
      .then(setBpDiary)
      .catch(() => setBpDiary([]));
    // Re-load when the app language changes so server labels follow it.
  }, [lang]);

  useFocusEffect(useCallback(() => {
    load(days);
    getAiStatus().then((s) => setAiAvailable(s.ai_available)).catch(() => setAiAvailable(false));
  }, [days, load]));

  const changePeriod = (d: number) => { tapLight(); setDays(d); setAiText(''); setAiError(null); };

  const generateAi = async () => {
    setLoadingAi(true);
    setAiError(null);
    try {
      const res = await aiSummary(days);
      setAiText(res.summary || '');
      if (!res.summary) setAiError(t('report.aiSummaryError'));
    } catch {
      setAiText('');
      setAiError(t('report.aiSummaryError'));
    } finally {
      setLoadingAi(false);
    }
  };

  const exportPdf = async () => {
    if (!data) return;
    setExporting(true);
    setExportError(null);
    try {
      const html = buildHtml(data, aiText, lang, bpDiary, t, weightUnit);
      const { uri } = await Print.printToFileAsync({ html });
      if (await Sharing.isAvailableAsync()) {
        await new Promise<void>((resolve) => {
          Alert.alert(t('report.forDoctor'), t('launch.shareWarning'), [
            { text: t('common.cancel'), style: 'cancel', onPress: () => resolve() },
            {
              text: t('common.done'),
              onPress: () => {
                void Sharing.shareAsync(uri, { mimeType: 'application/pdf', dialogTitle: t('report.forDoctor'), UTI: 'com.adobe.pdf' }).finally(resolve);
              },
            },
          ]);
        });
      }
    } catch {
      setExportError(t('report.exportError'));
    } finally {
      setExporting(false);
    }
  };

  const shareDiaryText = async () => {
    if (!data) return;
    setExportError(null);
    try {
      const text = buildDiaryText(data, bpDiary, lang);
      await Share.share({ message: text, title: t('report.diarySection') });
    } catch {
      setExportError(t('report.exportError'));
    }
  };

  const hasData = data && (data.medications.length > 0 || data.metrics.length > 0 || bpDiary.length > 0);
  const patient = data?.patient;
  const age = ageFromBirth(patient?.birth_date);
  // Headline = the weakest track (doses or BP protocol), like the readiness
  // status, so "100%" never sits next to "incomplete log".
  const coverageHeadline = data ? diaryHeadlinePercent(data) : null;

  return (
    <Screen title={t('report.title')}>
      <View style={styles.periods}>
        {PERIODS.map((d) => (
          <Pressable accessibilityState={{ selected: !!(days === d) }} accessibilityRole="button" accessibilityLabel={t('report.periodLabel', { n: d })} key={d} onPress={() => changePeriod(d)} style={[styles.periodChip, days === d && styles.periodChipActive]}>
            <Text style={[styles.periodText, days === d && styles.periodTextActive]}>{d}d</Text>
          </Pressable>
        ))}
      </View>

      {loadError ? (
        <Pressable onPress={() => load(days)} style={styles.errorBanner} accessibilityRole="button">
          <Text style={styles.errorBannerText}>{t('common.loadError')}</Text>
        </Pressable>
      ) : null}

      {!hasData && !loadError ? (
        <Card><EmptyState icon="document-text-outline" message={t('report.noData')} /></Card>
      ) : data ? (
        <>
          <Card accent style={styles.headerCard}>
            <Text style={styles.patient}>{data.patient_name}</Text>
            <Text style={styles.period}>{t('report.period').replace('{n}', String(days))}</Text>
            {data.readiness ? (
              <View style={[
                styles.readinessBanner,
                data.readiness.status === 'ready' && styles.readinessReady,
                data.readiness.status === 'partial' && styles.readinessPartial,
                data.readiness.status === 'insufficient' && styles.readinessSparse,
              ]}>
                <Text style={styles.readinessText}>
                  {data.readiness.status === 'ready'
                    ? t('report.readinessReady')
                    : data.readiness.status === 'partial'
                      ? t('report.readinessPartial')
                      : t('report.readinessInsufficient')}
                </Text>
              </View>
            ) : null}
            {coverageHeadline != null ? (
              <View style={styles.adherenceRow}>
                <Text style={[
                  styles.adherenceNum,
                  data.readiness?.status !== 'ready' && styles.adherenceNumMuted,
                ]}>
                  {coverageHeadline}%
                </Text>
                <View style={styles.adherenceDetail}>
                  <Text style={styles.adherenceLabel}>{t('report.coverageLabel')}</Text>
                  {(data.adherence.expected ?? 0) > 0 ? (
                    <Text style={styles.adherenceSub}>
                      {t('report.loggedOfExpected', {
                        logged: data.adherence.total_events,
                        expected: data.adherence.expected ?? data.adherence.total_events,
                      })}
                      {(data.adherence.unrecorded ?? 0) > 0
                        ? ` · ${t('report.unrecordedCount', { n: data.adherence.unrecorded ?? 0 })}`
                        : ''}
                    </Text>
                  ) : (
                    <Text style={styles.adherenceSub}>
                      {t('report.adherence')} · {data.adherence.taken}/{data.adherence.total_events} {t('report.taken')}
                    </Text>
                  )}
                  {data.readiness?.blood_pressure.expected_slots ? (
                    <Text style={styles.adherenceSub}>
                      {t('report.bpLoggedOfExpected', {
                        filled: data.readiness.blood_pressure.filled_slots,
                        expected: data.readiness.blood_pressure.expected_slots,
                      })}
                    </Text>
                  ) : null}
                </View>
              </View>
            ) : null}
          </Card>

          {patient && (patient.cardiologist_name || patient.conditions?.length || patient.allergies || age != null) ? (
            <>
              <SectionHeader title={t('report.patientSection')} />
              <Card style={styles.list}>
                {age != null ? <InfoRow label={t('report.age')} value={String(age)} /> : null}
                {patient.cardiologist_name ? <InfoRow label={t('report.cardiologist')} value={patient.cardiologist_name} /> : null}
                {patient.conditions?.length ? <InfoRow label={t('report.conditions')} value={patient.conditions.join(', ')} /> : null}
                {patient.allergies ? <InfoRow label={t('report.allergies')} value={patient.allergies} /> : null}
              </Card>
            </>
          ) : null}

          {aiAvailable ? (
            <Card style={styles.aiCard}>
              <SectionHeader title={t('report.aiSummary')} />
              {aiText ? <Text style={styles.aiText}>{aiText}</Text> : null}
              {aiError ? <Text style={styles.exportError}>{aiError}</Text> : null}
              <Button
                label={t('report.generateAiSummary')}
                icon="sparkles-outline"
                variant="secondary"
                loading={loadingAi}
                onPress={generateAi}
              />
            </Card>
          ) : null}

          {data.metrics.length > 0 ? (
            <>
              <SectionHeader title={t('report.metricsSection')} />
              <Card style={styles.list}>
                {data.metrics.map((m) => (
                  <View key={m.metric_key} style={styles.metricRow}>
                    <Text style={styles.metricLabel}>{m.label}</Text>
                    <View style={styles.metricVals}>
                      <Text style={styles.metricLatest}>
                        {m.metric_key === 'weight' && m.latest != null
                          ? weightText(m.latest, weightUnit)
                          : `${formatVal(m.latest, m.latest_secondary)} ${m.unit}`}
                      </Text>
                      <Text style={styles.metricSub}>
                        {t('report.average')} {formatVal(m.avg, m.avg_secondary)} · {m.count} {t('report.readings')}
                      </Text>
                    </View>
                  </View>
                ))}
              </Card>
            </>
          ) : null}

          {glucoseRows(data).length > 0 ? (
            <>
              <SectionHeader title={t('report.glucoseSection')} />
              <Card style={styles.list}>
                {glucoseRows(data).map((g) => (
                  <View key={g.label} style={styles.metricRow} accessible accessibilityLabel={`${g.label}: ${t('report.average')} ${g.avg} mg/dL, ${t('report.range')} ${g.range}, ${g.count} ${t('report.readings')}`}>
                    <Text style={styles.metricLabel}>{g.label}</Text>
                    <View style={styles.metricVals}>
                      <Text style={styles.metricLatest}>{g.avg} mg/dL</Text>
                      <Text style={styles.metricSub}>{t('report.average')} · {t('report.range')} {g.range} · {g.count} {t('report.readings')}</Text>
                    </View>
                  </View>
                ))}
              </Card>
            </>
          ) : null}

          {(() => {
            const w = weightLines(data, weightUnit);
            if (!w) return null;
            return (
              <>
                <SectionHeader title={t('report.weightSection')} />
                <Card style={styles.list}>
                  <InfoRow label={t('report.weightLatest')} value={w.latest} />
                  {w.change ? <InfoRow label={t('report.weightChange')} value={w.change} /> : null}
                  {w.bmi ? <InfoRow label={t('report.bmi')} value={w.bmi} /> : null}
                  <Text style={styles.metricSub}>{w.count} {t('report.readings')}{w.bmi ? ` · ${t('metrics.bmiNote')}` : ''}</Text>
                </Card>
              </>
            );
          })()}

          {bpDiary.length > 0 ? (
            <>
              <SectionHeader title={t('report.diarySection')} />
              <Card style={styles.list}>
                {[...bpDiary].reverse().slice(0, 14).map((e) => (
                  <View key={e.id} style={styles.diaryRow}>
                    <Text style={styles.diaryDate}>
                      {formatDate(e.measured_at, lang, { weekday: 'short', day: 'numeric', month: 'short' })}
                      {e.context ? ` · ${e.context === 'am' ? t('metricForm.contextAm') : t('metricForm.contextPm')}` : ''}
                    </Text>
                    <Text style={styles.diaryVal}>
                      {Math.round(e.value)}/{Math.round(e.value_secondary ?? 0)}
                      {e.heart_rate ? ` · ${e.heart_rate}` : ''}
                    </Text>
                  </View>
                ))}
              </Card>
            </>
          ) : null}

          {data.medications.length > 0 ? (
            <>
              <SectionHeader title={t('report.medications')} />
              <Card style={styles.list}>
                {data.medications.map((m, i) => (
                  <View key={i} style={styles.medRow}>
                    <Text style={styles.medName}>{m.name}</Text>
                    <Text style={styles.medSub}>{[m.dose, m.schedule].filter(Boolean).join(' · ')}</Text>
                  </View>
                ))}
              </Card>
            </>
          ) : null}

          {(data.medication_adherence ?? []).some((r) => r.expected > 0) ? (
            <>
              <SectionHeader title={t('adherence.reportTitle')} />
              <Card style={styles.list}>
                {(data.medication_adherence ?? []).filter((r) => r.expected > 0).map((r) => (
                  <View key={r.medication_id} style={styles.medRow}>
                    <Text style={styles.medName}>{r.name}</Text>
                    <Text style={styles.medSub}>
                      {t(reportRowKey(r), { taken: r.taken, expected: r.expected, percent: r.percent ?? 0, unrecorded: r.unrecorded, notTaken: (r.missed || 0) + (r.skipped || 0) })}
                    </Text>
                  </View>
                ))}
                <Text style={styles.medSub}>{t('adherence.reportNote')}</Text>
              </Card>
            </>
          ) : null}

          {(data.dose_notes ?? []).length > 0 ? (
            <>
              <SectionHeader title={t('doseNote.reportTitle')} />
              <Card style={styles.list}>
                {(data.dose_notes ?? []).slice(0, 12).map((n, i) => (
                  <View key={i} style={styles.medRow}>
                    <Text style={styles.medName}>{n.medication}</Text>
                    <Text style={styles.medSub}>
                      {formatDateTime(n.noted_at, lang)} · {[...n.tags.map((tag) => t(`doseNote.tag_${tag}`)), n.note].filter(Boolean).join(', ')}
                    </Text>
                  </View>
                ))}
              </Card>
            </>
          ) : null}

          {data.studies.length > 0 ? (
            <>
              <SectionHeader title={t('report.studiesSection')} />
              <Card style={styles.list}>
                {data.studies.map((s) => (
                  <View key={s.id} style={styles.studyRow}>
                    <Text style={styles.medName}>{s.name}</Text>
                    <Pill label={t(`studies.status${s.status.charAt(0).toUpperCase()}${s.status.slice(1)}`)} tone={s.status === 'done' ? 'success' : s.status === 'scheduled' ? 'brand' : 'neutral'} />
                  </View>
                ))}
              </Card>
            </>
          ) : null}

          {(data.appointments ?? []).length > 0 ? (
            <>
              <SectionHeader title={t('report.appointmentsSection')} />
              <Card style={styles.list}>
                {data.appointments.map((a) => (
                  <View key={a.id} style={styles.medRow}>
                    <Text style={styles.medName}>{a.title || '—'}</Text>
                    <Text style={styles.medSub}>
                      {formatDate(a.scheduled_at, lang, { day: 'numeric', month: 'short', year: 'numeric' })}{a.location ? ` · ${a.location}` : ''}
                    </Text>
                  </View>
                ))}
              </Card>
            </>
          ) : null}

          {exportError ? <Text style={styles.exportError}>{exportError}</Text> : null}
          <Button label={t('report.export')} icon="share-outline" loading={exporting} onPress={exportPdf} style={styles.exportBtn} />
          {bpDiary.length > 0 ? (
            <Button label={t('report.exportCsv')} icon="list-outline" variant="secondary" onPress={shareDiaryText} style={styles.exportBtnSecondary} />
          ) : null}
        </>
      ) : null}
      <DisclaimerFooter text={t('common.disclaimer')} />
    </Screen>
  );
}

function InfoRow({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.infoRow}>
      <Text style={styles.infoLabel}>{label}</Text>
      <Text style={styles.infoValue}>{value}</Text>
    </View>
  );
}

function buildDiaryText(d: ReportSummary, diary: MetricEntry[], lang: string): string {
  const es = lang === 'es';
  const lines = [
    `COAZON — ${es ? 'Diario de presión' : 'Blood pressure diary'}`,
    `${d.patient_name} · ${es ? 'Últimos' : 'Last'} ${d.period_days} ${es ? 'días' : 'days'}`,
    '',
    `${es ? 'Fecha' : 'Date'}\t${es ? 'Contexto' : 'Context'}\tSYS/DIA\t${es ? 'Pulso' : 'Pulse'}`,
  ];
  for (const e of diary) {
    const when = formatDateTime(e.measured_at, appLang(lang));
    const ctx = e.context === 'am' ? (es ? 'mañana' : 'AM') : e.context === 'pm' ? (es ? 'noche' : 'PM') : '';
    lines.push(`${when}\t${ctx}\t${Math.round(e.value)}/${Math.round(e.value_secondary ?? 0)}\t${e.heart_rate ?? ''}`);
  }
  lines.push('', d.disclaimer);
  return lines.join('\n');
}

const styles = StyleSheet.create({
  periods: { flexDirection: 'row', gap: Spacing.sm, marginBottom: Spacing.md },
  periodChip: { paddingHorizontal: Spacing.md, paddingVertical: Spacing.sm, borderRadius: Radius.full, backgroundColor: Colors.surfaceSunken },
  periodChipActive: { backgroundColor: Colors.primary },
  periodText: { ...Typography.subhead, fontWeight: '600', color: Colors.textSecondary },
  periodTextActive: { color: Colors.textOnPrimary },
  headerCard: { marginBottom: Spacing.md, gap: 4 },
  patient: { ...Typography.title3 },
  period: { ...Typography.footnote },
  readinessBanner: {
    marginTop: Spacing.sm, padding: Spacing.sm, borderRadius: Radius.sm,
  },
  readinessSparse: { backgroundColor: Colors.warningSoft },
  readinessPartial: { backgroundColor: Colors.warningSoft },
  readinessReady: { backgroundColor: Colors.successSoft },
  readinessText: { ...Typography.footnote, color: Colors.text },
  adherenceRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm, marginTop: Spacing.sm },
  adherenceNum: { ...Typography.largeTitle, color: Colors.primary },
  adherenceNumMuted: { color: Colors.warning },
  adherenceDetail: { flex: 1, gap: 2 },
  adherenceLabel: { ...Typography.footnote },
  adherenceSub: { ...Typography.caption, color: Colors.textTertiary },
  exportError: { ...Typography.footnote, color: Colors.danger, marginTop: Spacing.md, textAlign: 'center' },
  aiCard: { marginBottom: Spacing.md, gap: Spacing.sm },
  aiText: { ...Typography.callout, color: Colors.text, marginBottom: Spacing.sm },
  list: { gap: Spacing.md, marginBottom: Spacing.md },
  metricRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  metricLabel: { ...Typography.body, fontWeight: '600', flex: 1 },
  metricVals: { alignItems: 'flex-end' },
  metricLatest: { ...Typography.body, fontWeight: '700', color: Colors.primary },
  metricSub: { ...Typography.footnote },
  medRow: { gap: 2 },
  medName: { ...Typography.body, fontWeight: '600' },
  medSub: { ...Typography.footnote },
  studyRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  diaryRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: Spacing.sm },
  diaryDate: { ...Typography.footnote, flex: 1, color: Colors.textSecondary },
  diaryVal: { ...Typography.body, fontWeight: '700', color: Colors.primary },
  infoRow: { gap: 2 },
  infoLabel: { ...Typography.caption, color: Colors.textTertiary, textTransform: 'uppercase', letterSpacing: 0.4 },
  infoValue: { ...Typography.body },
  exportBtn: { marginTop: Spacing.md },
  exportBtnSecondary: { marginTop: Spacing.sm },
  errorBanner: {
    backgroundColor: Colors.warningSoft, borderRadius: Radius.md,
    padding: Spacing.md, marginBottom: Spacing.md,
  },
  errorBannerText: { ...Typography.footnote, color: Colors.text },
});
