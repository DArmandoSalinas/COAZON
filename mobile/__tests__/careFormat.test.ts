import { careValueText } from '../services/careFormat';

const base = { value_secondary: null, measured_at: '2026-12-05T10:00:00Z' };

describe('careValueText', () => {
  it('formats each metric', () => {
    expect(careValueText({ ...base, metric_key: 'blood_pressure', value: 128, value_secondary: 82 })).toBe('128/82 mmHg');
    expect(careValueText({ ...base, metric_key: 'heart_rate', value: 71 })).toBe('71 bpm');
    expect(careValueText({ ...base, metric_key: 'glucose', value: 48 })).toBe('48 mg/dL');
    expect(careValueText({ ...base, metric_key: 'weight', value: 72.456 })).toBe('72.5 kg');
    expect(careValueText({ ...base, metric_key: 'weight', value: 80 }, 'lb')).toBe('80.0 kg (176.4 lb)');
  });
});
