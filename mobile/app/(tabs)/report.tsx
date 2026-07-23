import { useCallback, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect } from 'expo-router';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import { Button, Card, EmptyState, Pill, Screen, SectionHeader } from '@/components/ui';
import { useLang } from '@/i18n';
import { aiSummary, getAiStatus, getReportSummary, type ReportSummary } from '@/services/api';
import { Colors, Radius, Spacing, Typography } from '@/constants/theme';
import { tapLight } from '@/services/haptics';

const PERIODS = [7, 30, 90];

export default function Report() {
  const { t, lang } = useLang();
  const [days, setDays] = useState(30);
  const [data, setData] = useState<ReportSummary | null>(null);
  const [aiText, setAiText] = useState('');
  const [aiError, setAiError] = useState<string | null>(null);
  const [aiAvailable, setAiAvailable] = useState(false);
  const [loadingAi, setLoadingAi] = useState(false);
  const [exporting, setExporting] = useState(false);

  const load = useCallback((d: number) => {
    getReportSummary(d).then(setData).catch(() => setData(null));
  }, []);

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

  const [exportError, setExportError] = useState<string | null>(null);

  const exportPdf = async () => {
    if (!data) return;
    setExporting(true);
    setExportError(null);
    try {
      const html = buildHtml(data, aiText, lang);
      const { uri } = await Print.printToFileAsync({ html });
      if (await Sharing.isAvailableAsync()) {
        await Sharing.shareAsync(uri, { mimeType: 'application/pdf', dialogTitle: t('report.forDoctor'), UTI: 'com.adobe.pdf' });
      }
    } catch {
      setExportError(t('report.exportError'));
    } finally {
      setExporting(false);
    }
  };

  const hasData = data && (data.medications.length > 0 || data.metrics.length > 0);

  return (
    <Screen title={t('report.title')}>
      <View style={styles.periods}>
        {PERIODS.map((d) => (
          <Pressable key={d} onPress={() => changePeriod(d)} style={[styles.periodChip, days === d && styles.periodChipActive]}>
            <Text style={[styles.periodText, days === d && styles.periodTextActive]}>{d}d</Text>
          </Pressable>
        ))}
      </View>

      {!hasData ? (
        <Card><EmptyState icon="document-text-outline" message={t('report.noData')} /></Card>
      ) : (
        <>
          <Card accent style={styles.headerCard}>
            <Text style={styles.patient}>{data!.patient_name}</Text>
            <Text style={styles.period}>{t('report.period').replace('{n}', String(days))}</Text>
            {data!.adherence.percent !== null ? (
              <View style={styles.adherenceRow}>
                <Text style={styles.adherenceNum}>{data!.adherence.percent}%</Text>
                <View style={styles.adherenceDetail}>
                  <Text style={styles.adherenceLabel}>{t('report.adherence')} · {data!.adherence.taken}/{data!.adherence.total_events} {t('report.taken')}</Text>
                  {(data!.adherence.missed ?? 0) + (data!.adherence.skipped ?? 0) > 0 ? (
                    <Text style={styles.adherenceSub}>
                      {data!.adherence.missed ? `${data!.adherence.missed} ${t('report.missed')}` : ''}
                      {data!.adherence.missed && data!.adherence.skipped ? ' · ' : ''}
                      {data!.adherence.skipped ? `${data!.adherence.skipped} ${t('report.skipped')}` : ''}
                    </Text>
                  ) : null}
                </View>
              </View>
            ) : null}
          </Card>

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

          {data!.metrics.length > 0 ? (
            <>
              <SectionHeader title={t('report.metricsSection')} />
              <Card style={styles.list}>
                {data!.metrics.map((m) => (
                  <View key={m.metric_key} style={styles.metricRow}>
                    <Text style={styles.metricLabel}>{m.label}</Text>
                    <View style={styles.metricVals}>
                      <Text style={styles.metricLatest}>
                        {formatVal(m.latest, m.latest_secondary)} {m.unit}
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

          {data!.medications.length > 0 ? (
            <>
              <SectionHeader title={t('report.medications')} />
              <Card style={styles.list}>
                {data!.medications.map((m, i) => (
                  <View key={i} style={styles.medRow}>
                    <Text style={styles.medName}>{m.name}</Text>
                    <Text style={styles.medSub}>{[m.dose, m.schedule].filter(Boolean).join(' · ')}</Text>
                  </View>
                ))}
              </Card>
            </>
          ) : null}

          {data!.studies.length > 0 ? (
            <>
              <SectionHeader title={t('report.studiesSection')} />
              <Card style={styles.list}>
                {data!.studies.map((s) => (
                  <View key={s.id} style={styles.studyRow}>
                    <Text style={styles.medName}>{s.name}</Text>
                    <Pill label={t(`studies.status${s.status.charAt(0).toUpperCase()}${s.status.slice(1)}`)} tone={s.status === 'done' ? 'success' : s.status === 'scheduled' ? 'brand' : 'neutral'} />
                  </View>
                ))}
              </Card>
            </>
          ) : null}

          {(data!.appointments ?? []).length > 0 ? (
            <>
              <SectionHeader title={t('report.appointmentsSection')} />
              <Card style={styles.list}>
                {data!.appointments.map((a) => (
                  <View key={a.id} style={styles.medRow}>
                    <Text style={styles.medName}>{a.title || '—'}</Text>
                    <Text style={styles.medSub}>
                      {new Date(a.scheduled_at).toLocaleDateString()}{a.location ? ` · ${a.location}` : ''}
                    </Text>
                  </View>
                ))}
              </Card>
            </>
          ) : null}

          {exportError ? <Text style={styles.exportError}>{exportError}</Text> : null}
          <Button label={t('report.export')} icon="share-outline" loading={exporting} onPress={exportPdf} style={styles.exportBtn} />
        </>
      )}
    </Screen>
  );
}

function formatVal(v: number | null, secondary: number | null): string {
  if (v === null || v === undefined) return '—';
  if (secondary !== null && secondary !== undefined) return `${Math.round(v)}/${Math.round(secondary)}`;
  return `${v}`;
}

function buildHtml(d: ReportSummary, aiText: string, lang: string): string {
  const es = lang === 'es';
  const rows = (title: string, body: string) => `<h2>${title}</h2>${body}`;
  const metricsHtml = d.metrics.map((m) =>
    `<tr><td>${m.label}</td><td>${formatVal(m.latest, m.latest_secondary)} ${m.unit}</td><td>${formatVal(m.avg, m.avg_secondary)}</td><td>${m.min ?? '—'}–${m.max ?? '—'}</td><td>${m.count}</td></tr>`
  ).join('');
  const medsHtml = d.medications.map((m) =>
    `<li><strong>${m.name}</strong> — ${[m.dose, m.schedule].filter(Boolean).join(' · ')}</li>`
  ).join('');
  const statusEs: Record<string, string> = { requested: 'solicitado', scheduled: 'agendado', done: 'realizado' };
  const studiesHtml = d.studies.map((s) => `<li>${s.name} — ${es ? (statusEs[s.status] ?? s.status) : s.status}</li>`).join('');
  const apptsHtml = (d.appointments ?? []).map((a) =>
    `<li>${new Date(a.scheduled_at).toLocaleDateString()} — ${a.title || '—'}${a.location ? ` (${a.location})` : ''}</li>`
  ).join('');
  const adherenceDetail = [
    d.adherence.missed ? `${d.adherence.missed} ${es ? 'no tomadas' : 'missed'}` : '',
    d.adherence.skipped ? `${d.adherence.skipped} ${es ? 'omitidas' : 'skipped'}` : '',
  ].filter(Boolean).join(' · ');
  const adherence = d.adherence.percent !== null
    ? `<p><strong>${es ? 'Adherencia' : 'Adherence'}:</strong> ${d.adherence.percent}% (${d.adherence.taken}/${d.adherence.total_events})${adherenceDetail ? ` — ${adherenceDetail}` : ''}</p>`
    : '';

  return `<!DOCTYPE html><html lang="${lang}"><head><meta charset="utf-8" />
  <style>
    body { font-family: -apple-system, Helvetica, Arial, sans-serif; color: #1A1D21; padding: 24px; }
    h1 { color: #771617; margin-bottom: 2px; }
    h2 { color: #1A1D21; border-bottom: 2px solid #C48A8C; padding-bottom: 4px; margin-top: 24px; font-size: 15px; }
    .muted { color: #5B6470; font-size: 12px; }
    table { width: 100%; border-collapse: collapse; font-size: 12px; margin-top: 8px; }
    th, td { text-align: left; padding: 6px 8px; border-bottom: 1px solid #E4E7EC; }
    th { color: #5B6470; font-weight: 600; }
    ul { font-size: 13px; padding-left: 18px; }
    .disclaimer { margin-top: 32px; font-size: 11px; color: #5B6470; border-top: 1px solid #E4E7EC; padding-top: 12px; }
    .ai { background: #EEF1F4; border-radius: 8px; padding: 12px; font-size: 13px; }
  </style></head><body>
    <h1>COAZON</h1>
    <div class="muted">${d.patient_name} · ${es ? 'Últimos' : 'Last'} ${d.period_days} ${es ? 'días' : 'days'} · ${new Date(d.generated_at).toLocaleString()}</div>
    ${adherence}
    ${aiText ? rows(es ? 'Resumen' : 'Summary', `<div class="ai">${aiText.replace(/\n/g, '<br/>')}</div>`) : ''}
    ${d.metrics.length ? rows(es ? 'Mediciones' : 'Measurements', `<table><tr><th>${es ? 'Métrica' : 'Metric'}</th><th>${es ? 'Última' : 'Latest'}</th><th>${es ? 'Prom.' : 'Avg'}</th><th>${es ? 'Rango' : 'Range'}</th><th>n</th></tr>${metricsHtml}</table>`) : ''}
    ${d.medications.length ? rows(es ? 'Medicamentos' : 'Medications', `<ul>${medsHtml}</ul>`) : ''}
    ${d.studies.length ? rows(es ? 'Estudios' : 'Studies', `<ul>${studiesHtml}</ul>`) : ''}
    ${apptsHtml ? rows(es ? 'Próximas citas' : 'Upcoming appointments', `<ul>${apptsHtml}</ul>`) : ''}
    <div class="disclaimer">${d.disclaimer}</div>
  </body></html>`;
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
  adherenceRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm, marginTop: Spacing.sm },
  adherenceNum: { ...Typography.largeTitle, color: Colors.primary },
  adherenceDetail: { flex: 1, gap: 2 },
  adherenceLabel: { ...Typography.footnote },
  adherenceSub: { ...Typography.caption, color: Colors.textTertiary },
  exportError: { ...Typography.footnote, color: Colors.danger, marginTop: Spacing.md, textAlign: 'center' },
  aiCard: { marginBottom: Spacing.md, gap: Spacing.sm },
  aiText: { ...Typography.callout, color: Colors.text, marginBottom: Spacing.sm },
  list: { gap: Spacing.md },
  metricRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  metricLabel: { ...Typography.body, fontWeight: '600', flex: 1 },
  metricVals: { alignItems: 'flex-end' },
  metricLatest: { ...Typography.body, fontWeight: '700', color: Colors.primary },
  metricSub: { ...Typography.footnote },
  medRow: { gap: 2 },
  medName: { ...Typography.body, fontWeight: '600' },
  medSub: { ...Typography.footnote },
  studyRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  exportBtn: { marginTop: Spacing.lg },
});
