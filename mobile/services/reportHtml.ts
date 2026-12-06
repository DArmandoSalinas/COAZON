/** Printable doctor report (expo-print HTML). Pure, so it can be tested without the screen. */
import type { MetricEntry, ReportSummary } from './api';
import { formatDate, formatDateTime, type AppLang } from './datetime';
import type { WeightUnit } from './healthMetrics';
import { glucoseRows, weightLines, weightText } from './reportSections';

export const appLang = (l: string): AppLang => (l === 'en' ? 'en' : 'es');

export function ageFromBirth(iso: string | null | undefined): number | null {
  if (!iso) return null;
  const d = new Date(`${iso}T12:00:00`);
  if (Number.isNaN(d.getTime())) return null;
  const now = new Date();
  let age = now.getFullYear() - d.getFullYear();
  const m = now.getMonth() - d.getMonth();
  if (m < 0 || (m === 0 && now.getDate() < d.getDate())) age -= 1;
  return age >= 0 && age < 130 ? age : null;
}

export function formatVal(v: number | null, secondary: number | null): string {
  if (v === null || v === undefined) return '—';
  if (secondary !== null && secondary !== undefined) return `${Math.round(v)}/${Math.round(secondary)}`;
  return `${v}`;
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

export function buildHtml(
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
  // 1.1: per-medication counts and notes around doses (absent on older servers).
  const perMedHtml = (d.medication_adherence ?? []).filter((r) => r.expected > 0).map((r) =>
    `<tr><td>${esc(r.name)}</td><td>${r.taken}/${r.expected}</td><td>${r.percent ?? '—'}${r.percent != null ? '%' : ''}</td><td>${r.missed}</td><td>${r.skipped}</td><td>${r.unrecorded}</td></tr>`
  ).join('');
  const notesHtml = (d.dose_notes ?? []).map((n) =>
    `<tr><td>${formatDateTime(n.noted_at, appLang(lang))}</td><td>${esc(n.medication)}</td><td>${esc([...n.tags.map((tag) => t(`doseNote.tag_${tag}`)), n.note].filter(Boolean).join(', '))}</td></tr>`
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
    ${perMedHtml ? rows(t('adherence.reportTitle'), `<table><tr><th>${es ? 'Medicamento' : 'Medication'}</th><th>${es ? 'Marcadas como tomadas' : 'Marked taken'}</th><th>%</th><th>${es ? 'No tomadas' : 'Missed'}</th><th>${es ? 'Omitidas' : 'Skipped'}</th><th>${es ? 'Sin registrar' : 'Not logged'}</th></tr>${perMedHtml}</table><p class="muted">${esc(t('adherence.reportNote'))}</p>`) : ''}
    ${notesHtml ? rows(t('doseNote.reportTitle'), `<table><tr><th>${es ? 'Fecha' : 'Date'}</th><th>${es ? 'Medicamento' : 'Medication'}</th><th>${es ? 'Lo que anotó' : 'What they noted'}</th></tr>${notesHtml}</table><p class="muted">${esc(t('doseNote.reportNote'))}</p>`) : ''}
    ${d.studies.length ? rows(es ? 'Estudios' : 'Studies', `<ul>${studiesHtml}</ul>`) : ''}
    ${apptsHtml ? rows(es ? 'Próximas citas' : 'Upcoming appointments', `<ul>${apptsHtml}</ul>`) : ''}
    <div class="disclaimer">${esc(d.disclaimer)}</div>
  </body></html>`;
}
