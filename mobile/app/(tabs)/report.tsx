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
import type { WeightUnit } from '@/services/healthMetrics';
import { useHealthPrefs } from '@/services/useHealthPrefs';

const appLang = (l: string): AppLang => (l === 'en' ? 'en' : 'es');

const PERIODS = [7, 30, 90];

function ageFromBirth(iso: string | null | undefined): number | null {
  if (!iso) return null;
  const d = new Date(`${iso}T12:00:00`);
  if (Number.isNaN(d.getTime())) return null;
  const now = new Date();
  let age = now.getFullYear() - d.getFullYear();
  const m = now.getMonth() - d.getMonth();
  if (m < 0 || (m === 0 && now.getDate() < d.getDate())) age -= 1;
  return age >= 0 && age < 130 ? age : null;
}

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

          {glucoseRows(data).length > 0 ? (
            <>
              <SectionHeader title={t('report.glucoseSection')} />
              <Card style={styles.list}>
                {glucoseRows(data).map((g) => (
                  <View key={g.label} style={styles.metricRow} accessible accessibilityLabel={`${g.label}: ${t('report.average')} ${g.avg} mg/dL, ${t('report.range')} ${g.range}, ${g.count} ${t('report.readings')}`}>
                    <Text style={styles.metricLabel}>{g.label}</Text>
                    <View style={styles.metricVals}>
                      <Text style={styles.metricLatest}>{g.avg} mg/dL</Text>
                      <Text style={styles.metricSub}>{t('report.range')} {g.range} · {g.count} {t('report.readings')}</Text>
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

function formatVal(v: number | null, secondary: number | null): string {
  if (v === null || v === undefined) return '—';
  if (secondary !== null && secondary !== undefined) return `${Math.round(v)}/${Math.round(secondary)}`;
  return `${v}`;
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

/** Escape text placed into the printable HTML (names, notes, AI text). */
function esc(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function sexLabel(code: string, t: (key: string) => string): string {
  if (code === 'M') return t('onboarding.male');
  if (code === 'F') return t('onboarding.female');
  if (code === 'O') return t('onboarding.other');
  return code;
}

function buildHtml(
  d: ReportSummary,
  aiText: string,
  lang: string,
  diary: MetricEntry[],
  t: (key: string, vars?: Record<string, string | number>) => string,
  weightUnit: WeightUnit = 'kg',
): string {
  const gRows = glucoseRows(d);
  const glucoseHtml = gRows.length
    ? `<table><tr><th>${t('report.glucoseWhen')}</th><th>${t('report.average')}</th><th>${t('report.range')}</th><th>n</th></tr>${gRows.map((g) => `<tr><td>${esc(g.label)}</td><td>${g.avg} mg/dL</td><td>${g.range}</td><td>${g.count}</td></tr>`).join('')}</table>`
    : '';
  const w = weightLines(d, weightUnit);
  const weightHtml = w
    ? `<ul><li><strong>${t('report.weightLatest')}:</strong> ${esc(w.latest)}</li>${w.change ? `<li><strong>${t('report.weightChange')}:</strong> ${esc(w.change)}</li>` : ''}${w.bmi ? `<li><strong>${t('report.bmi')}:</strong> ${w.bmi}</li>` : ''}<li>n = ${w.count}</li></ul>`
    : '';
  const es = lang === 'es';
  const rows = (title: string, body: string) => `<h2>${title}</h2>${body}`;
  const metricsHtml = d.metrics.map((m) =>
    `<tr><td>${esc(m.label)}</td><td>${formatVal(m.latest, m.latest_secondary)} ${esc(m.unit)}</td><td>${formatVal(m.avg, m.avg_secondary)}</td><td>${m.min ?? '—'}–${m.max ?? '—'}</td><td>${m.count}</td></tr>`
  ).join('');
  const medsHtml = d.medications.map((m) =>
    `<li><strong>${esc(m.name)}</strong> — ${esc([m.dose, m.schedule].filter(Boolean).join(' · '))}</li>`
  ).join('');
  const statusEs: Record<string, string> = { requested: 'solicitado', scheduled: 'agendado', done: 'realizado' };
  const studiesHtml = d.studies.map((s) => `<li>${esc(s.name)} — ${esc(es ? (statusEs[s.status] ?? s.status) : s.status)}</li>`).join('');
  const apptsHtml = (d.appointments ?? []).map((a) =>
    `<li>${formatDate(a.scheduled_at, appLang(lang), { day: 'numeric', month: 'short', year: 'numeric' })} — ${esc(a.title || '—')}${a.location ? ` (${esc(a.location)})` : ''}</li>`
  ).join('');
  const adherenceDetail = [
    d.adherence.unrecorded ? `${d.adherence.unrecorded} ${es ? 'sin registrar' : 'not logged'}` : '',
    d.adherence.missed ? `${d.adherence.missed} ${es ? 'no tomadas' : 'missed'}` : '',
    d.adherence.skipped ? `${d.adherence.skipped} ${es ? 'omitidas' : 'skipped'}` : '',
  ].filter(Boolean).join(' · ');
  const readiness = d.readiness;
  const readinessCopy = readiness
    ? (readiness.status === 'ready'
      ? (es ? 'Diario suficientemente completo para la consulta.' : 'Diary is complete enough for the visit.')
      : readiness.status === 'partial'
        ? (es ? 'Registro parcial — hay huecos; no se puede hablar de constancia.' : 'Partial log — gaps remain; do not call this consistent.')
        : (es ? 'Registro incompleto — no hay constancia todavía.' : 'Incomplete log — not a consistent register.'))
    : '';
  const coveragePct = d.adherence.coverage_percent ?? d.adherence.percent;
  const expected = d.adherence.expected ?? d.adherence.total_events;
  const adherence = coveragePct !== null && coveragePct !== undefined
    ? `<p><strong>${es ? 'Completitud del diario' : 'Diary completeness'}:</strong> ${coveragePct}% (${d.adherence.total_events}/${expected} ${es ? 'tomas anotadas' : 'doses logged'})${adherenceDetail ? ` — ${adherenceDetail}` : ''}</p>
       ${readinessCopy ? `<p>${readinessCopy}</p>` : ''}
       ${readiness?.blood_pressure.expected_slots
         ? `<p>${es ? 'Presión' : 'Blood pressure'}: ${readiness.blood_pressure.filled_slots}/${readiness.blood_pressure.expected_slots} ${es ? 'mediciones del protocolo' : 'protocol readings'}</p>`
         : ''}`
    : '';

  const p = d.patient;
  const age = ageFromBirth(p?.birth_date);
  const patientBits = [
    age != null ? `<li><strong>${es ? 'Edad' : 'Age'}:</strong> ${age}</li>` : '',
    p?.sex ? `<li><strong>${es ? 'Sexo' : 'Sex'}:</strong> ${esc(sexLabel(p.sex, t))}</li>` : '',
    p?.height_cm != null ? `<li><strong>${es ? 'Talla' : 'Height'}:</strong> ${p.height_cm} cm</li>` : '',
    p?.weight_kg != null ? `<li><strong>${es ? 'Peso' : 'Weight'}:</strong> ${esc(weightText(p.weight_kg, weightUnit))}</li>` : '',
    p?.cardiologist_name ? `<li><strong>${es ? 'Cardiólogo' : 'Cardiologist'}:</strong> ${esc(p.cardiologist_name)}</li>` : '',
    p?.conditions?.length ? `<li><strong>${es ? 'Condiciones' : 'Conditions'}:</strong> ${esc(p.conditions.join(', '))}</li>` : '',
    p?.allergies ? `<li><strong>${es ? 'Alergias' : 'Allergies'}:</strong> ${esc(p.allergies)}</li>` : '',
  ].filter(Boolean).join('');

  const diaryHtml = diary.map((e) => {
    const ctx = e.context === 'am' ? t('metricForm.contextAm') : e.context === 'pm' ? t('metricForm.contextPm') : '';
    return `<tr><td>${formatDateTime(e.measured_at, appLang(lang))}</td><td>${ctx}</td><td>${Math.round(e.value)}/${Math.round(e.value_secondary ?? 0)}</td><td>${e.heart_rate ?? '—'}</td></tr>`;
  }).join('');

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
    <div class="muted">${esc(d.patient_name)} · ${es ? 'Últimos' : 'Last'} ${d.period_days} ${es ? 'días' : 'days'} · ${formatDateTime(d.generated_at, appLang(lang))}</div>
    ${adherence}
    ${patientBits ? rows(es ? 'Datos del paciente' : 'Patient details', `<ul>${patientBits}</ul>`) : ''}
    ${aiText ? rows(es ? 'Resumen' : 'Summary', `<div class="ai">${esc(aiText).replace(/\n/g, '<br/>')}</div>`) : ''}
    ${d.metrics.length ? rows(es ? 'Mediciones' : 'Measurements', `<table><tr><th>${es ? 'Métrica' : 'Metric'}</th><th>${es ? 'Última' : 'Latest'}</th><th>${es ? 'Prom.' : 'Avg'}</th><th>${es ? 'Rango' : 'Range'}</th><th>n</th></tr>${metricsHtml}</table>`) : ''}
    ${glucoseHtml ? rows(t('report.glucoseSection'), glucoseHtml) : ''}
    ${weightHtml ? rows(t('report.weightSection'), weightHtml) : ''}
    ${diaryHtml ? rows(es ? 'Diario de presión' : 'Blood pressure diary', `<table><tr><th>${es ? 'Fecha' : 'Date'}</th><th>${es ? 'Momento' : 'When'}</th><th>SYS/DIA</th><th>${es ? 'Pulso' : 'Pulse'}</th></tr>${diaryHtml}</table>`) : ''}
    ${d.medications.length ? rows(es ? 'Medicamentos' : 'Medications', `<ul>${medsHtml}</ul>`) : ''}
    ${d.studies.length ? rows(es ? 'Estudios' : 'Studies', `<ul>${studiesHtml}</ul>`) : ''}
    ${apptsHtml ? rows(es ? 'Próximas citas' : 'Upcoming appointments', `<ul>${apptsHtml}</ul>`) : ''}
    <div class="disclaimer">${esc(d.disclaimer)}</div>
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
