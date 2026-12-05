import { buildHtml } from '../services/reportHtml';
import { en, es } from '../i18n/translations';
import type { ReportSummary } from '../services/api';

function tFor(lang: 'es' | 'en') {
  return (key: string) => {
    const [ns, k] = key.split('.');
    return (((lang === 'es' ? es : en) as any)?.[ns]?.[k] as string) ?? key;
  };
}

const base: ReportSummary = {
  patient_name: 'Ana <b>',
  generated_at: '2026-12-05T10:00:00Z',
  period_days: 30,
  patient: {
    birth_date: null, sex: 'F', height_cm: 160, weight_kg: 64,
    conditions: [], allergies: '', cardiologist_name: '', smoking_status: '',
  },
  medications: [],
  metrics: [],
  adherence: { total_events: 0, taken: 0, percent: null } as any,
  studies: [],
  appointments: [],
  glucose_by_context: [
    { context: 'fasting', label: 'En ayunas', count: 3, avg: 99.3, min: 96, max: 104 },
  ],
  weight: { count: 2, first_kg: 66, latest_kg: 64, change_kg: -2, bmi: 25, height_cm: 160 },
  disclaimer: 'No es un dispositivo médico.',
};

describe('doctor report PDF', () => {
  it('includes glucose by time of day and the weight block (ES)', () => {
    const html = buildHtml(base, '', 'es', [], tFor('es'), 'kg');
    expect(html).toContain('Glucosa por momento');
    expect(html).toContain('<td>En ayunas</td><td>99 mg/dL</td><td>96–104</td><td>3</td>');
    expect(html).toContain('Cambio en el periodo:</strong> -2.0 kg');
    expect(html).toContain('IMC:</strong> 25.0');
    expect(html).toContain('Ana &lt;b&gt;');
    expect(html).not.toMatch(/insulin/i);
  });

  it('shows pounds next to kg for an English, pound-reading patient', () => {
    const html = buildHtml(base, '', 'en', [], tFor('en'), 'lb');
    expect(html).toContain('Glucose by time of day');
    expect(html).toContain('Latest reading:</strong> 64.0 kg (141.1 lb)');
    expect(html).toContain('BMI:</strong> 25.0');
  });

  it('leaves the sections out when there is no data', () => {
    const html = buildHtml({ ...base, glucose_by_context: [], weight: null }, '', 'en', [], tFor('en'));
    expect(html).not.toContain('Glucose by time of day');
    expect(html).not.toContain('Change in this period');
  });
});
