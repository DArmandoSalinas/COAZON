import { parseMetricText } from '../services/nlMetric';

describe('parseMetricText (elder-friendly)', () => {
  test('understands 130/80 and Spanish "sobre"', () => {
    expect(parseMetricText('130/80')).toMatchObject({
      metric_key: 'blood_pressure', value: 130, value_secondary: 80,
    });
    expect(parseMetricText('presión 130 sobre 85')).toMatchObject({
      metric_key: 'blood_pressure', value: 130, value_secondary: 85,
    });
  });

  test('bare "130" fills systolic and asks for diastolic', () => {
    const r = parseMetricText('130', 'blood_pressure');
    expect(r).toMatchObject({
      metric_key: 'blood_pressure', value: 130, value_secondary: null, needsDiastolic: true,
    });
  });

  test('understands glucose, pulse, and weight phrases', () => {
    expect(parseMetricText('glucosa 110')).toMatchObject({ metric_key: 'glucose', value: 110 });
    expect(parseMetricText('pulso 72')).toMatchObject({ metric_key: 'heart_rate', value: 72 });
    expect(parseMetricText('pesé 78 kg')).toMatchObject({ metric_key: 'weight', value: 78 });
  });

  test('bare number respects the form hint', () => {
    expect(parseMetricText('110', 'glucose')?.metric_key).toBe('glucose');
    expect(parseMetricText('72', 'heart_rate')?.metric_key).toBe('heart_rate');
    expect(parseMetricText('78.5', 'weight')?.value).toBe(78.5);
  });
});
