import { glucoseRows, signedKg, weightLines, weightText } from '../services/reportSections';

describe('report glucose rows', () => {
  it('rounds and formats per context, in server order', () => {
    const rows = glucoseRows({
      glucose_by_context: [
        { context: 'fasting', label: 'En ayunas', count: 2, avg: 100.4, min: 95, max: 105 },
        { context: '', label: 'Sin momento indicado', count: 1, avg: 120, min: null, max: null },
        { context: 'bedtime', label: 'Al acostarse', count: 1, avg: 118, min: 118, max: 118 },
      ],
    });
    expect(rows).toEqual([
      { label: 'En ayunas', avg: '100', range: '95–105', count: 2 },
      { label: 'Sin momento indicado', avg: '120', range: '—', count: 1 },
      { label: 'Al acostarse', avg: '118', range: '118', count: 1 },
    ]);
    expect(glucoseRows({})).toEqual([]);
  });
});

describe('report weight', () => {
  it('shows kg, with lb alongside for pound readers', () => {
    expect(weightText(80, 'kg')).toBe('80.0 kg');
    expect(weightText(80, 'lb')).toBe('80.0 kg (176.4 lb)');
    expect(signedKg(-2, 'kg')).toBe('-2.0 kg');
    expect(signedKg(1, 'lb')).toBe('+1.0 kg (+2.2 lb)');
  });
  it('builds the weight block only when there are readings', () => {
    expect(weightLines({ weight: null }, 'kg')).toBeNull();
    expect(weightLines({
      weight: { count: 3, first_kg: 66, latest_kg: 64, change_kg: -2, bmi: 25, height_cm: 160 },
    }, 'kg')).toEqual({ latest: '64.0 kg', change: '-2.0 kg', bmi: '25.0', count: 3 });
    expect(weightLines({
      weight: { count: 1, first_kg: 64, latest_kg: 64, change_kg: 0, bmi: null, height_cm: null },
    }, 'kg')).toEqual({ latest: '64.0 kg', change: null, bmi: null, count: 1 });
  });
});
