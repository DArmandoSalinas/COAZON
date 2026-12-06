import { adherenceLine, buildDoseNote, MIN_EXPECTED_FOR_PERCENT, reportRowKey } from '../services/doseNotes';
import { buildHtml } from '../services/reportHtml';
import { en, es } from '../i18n/translations';
import type { MedicationAdherence, ReportSummary } from '../services/api';

const row = (over: Partial<MedicationAdherence> = {}): MedicationAdherence => ({
  medication_id: 1, name: 'Losartán', expected: 30, taken: 26, missed: 1, skipped: 0, unrecorded: 3, percent: 87, ...over,
});

describe('dose notes', () => {
  it('needs a tag or some text, trims and dedupes', () => {
    expect(buildDoseNote({ medId: 3, tags: [], note: '   ' })).toBeNull();
    expect(buildDoseNote({ medId: 0, tags: ['cough'], note: '' })).toBeNull();
    expect(buildDoseNote({ medId: 3, tags: ['cough', 'cough'], note: ' leve ', scheduledFor: '2026-12-05T08:00:00' }))
      .toEqual({ medication_id: 3, scheduled_for: '2026-12-05T08:00:00', tags: ['cough'], note: 'leve' });
    expect(buildDoseNote({ medId: 3, tags: [], note: 'x'.repeat(600) })!.note).toHaveLength(500);
  });
});

describe('per-medication line', () => {
  it('says nothing before any dose was expected', () => {
    expect(adherenceLine(undefined)).toEqual({ kind: 'none' });
    expect(adherenceLine(row({ expected: 0, percent: null }))).toEqual({ kind: 'none' });
  });

  it('shows counts but no percentage with little data', () => {
    expect(adherenceLine(row({ expected: MIN_EXPECTED_FOR_PERCENT - 1, taken: 5, percent: 83 })))
      .toEqual({ kind: 'early', taken: 5, expected: 6 });
  });

  it('shows counts and percentage with enough data', () => {
    expect(adherenceLine(row())).toEqual({ kind: 'counts', taken: 26, expected: 30, percent: 87, unrecorded: 3, notTaken: 1 });
  });

  it('copy counts marks, never judges, in both languages', () => {
    for (const dict of [es, en]) {
      const all = Object.values(dict.adherence).join(' ').toLowerCase();
      expect(all).not.toMatch(/bien|buen|excelente|great|good job|perfect|cumpl|compliant|adherent/);
    }
  });
});

function tFor(lang: 'es' | 'en') {
  return (key: string) => {
    const [ns, k] = key.split('.');
    return (((lang === 'es' ? es : en) as any)?.[ns]?.[k] as string) ?? key;
  };
}

describe('doctor PDF with 1.1 sections', () => {
  const d = {
    patient_name: 'Ana', generated_at: '2026-12-05T10:00:00Z', period_days: 30,
    medications: [], metrics: [], adherence: { total_events: 0, taken: 0, percent: null } as any,
    studies: [], appointments: [], disclaimer: 'x',
    medication_adherence: [row(), row({ medication_id: 2, name: 'Nuevo', expected: 0, taken: 0, percent: null })],
    dose_notes: [{ medication: 'Losartán <i>', noted_at: '2026-12-04T15:00:00Z', tags: ['dizziness'], note: 'al levantarme' }],
  } as ReportSummary;

  it('lists doses by medication and the patient’s notes, escaped', () => {
    const html = buildHtml(d, '', 'es', [], tFor('es'), 'kg');
    expect(html).toContain('Tomas por medicamento');
    expect(html).toContain('<td>Losartán</td><td>26/30</td><td>87%</td>');
    expect(html).not.toContain('<td>Nuevo</td>');
    expect(html).toContain('Lo que anotó el paciente');
    expect(html).toContain('Mareo, al levantarme');
    expect(html).toContain('Losartán &lt;i&gt;');
  });

  it('is unchanged for an older server without the new fields', () => {
    const { medication_adherence: _a, dose_notes: _b, ...old } = d;
    const html = buildHtml(old as ReportSummary, '', 'en', [], tFor('en'), 'kg');
    expect(html).not.toContain('Doses by medication');
    expect(html).not.toContain('What the patient noted');
  });
});

it('the card line also counts doses marked not taken (found in QA: 4 missed were hidden)', () => {
  const l = adherenceLine({ medication_id: 2, name: 'Metformina', expected: 60, taken: 54, missed: 3, skipped: 1, unrecorded: 2, percent: 90 } as any);
  expect(l).toMatchObject({ kind: 'counts', notTaken: 4, unrecorded: 2 });
});

describe('report line hides "0 not taken"', () => {
  it('uses the short line when nothing was marked not taken', () => {
    expect(reportRowKey({ missed: 0, skipped: 0 })).toBe('adherence.reportRow');
    expect(reportRowKey({ missed: 1, skipped: 0 })).toBe('adherence.reportRowNotTaken');
    expect(reportRowKey({ missed: 0, skipped: 2 })).toBe('adherence.reportRowNotTaken');
    for (const dict of [es, en]) {
      expect(dict.adherence.reportRow).not.toMatch(/notTaken/);
      expect(dict.adherence.reportRowNotTaken).toMatch(/\{notTaken\}/);
    }
  });
});
