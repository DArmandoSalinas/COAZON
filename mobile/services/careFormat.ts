/** Plain-text formatting for a read-only shared entry (caregiver view). */
import type { CareEntry } from './api';

export const CARE_METRIC_ORDER = ['blood_pressure', 'heart_rate', 'glucose', 'weight'] as const;

export const CARE_METRIC_LABEL_KEY: Record<string, string> = {
  blood_pressure: 'metrics.bloodPressure',
  heart_rate: 'metrics.heartRate',
  glucose: 'metrics.glucose',
  weight: 'metrics.weight',
};

export function careValueText(e: CareEntry): string {
  const n = (v: number) => (Number.isInteger(v) ? String(v) : v.toFixed(1));
  switch (e.metric_key) {
    case 'blood_pressure':
      return `${n(e.value)}/${e.value_secondary != null ? n(e.value_secondary) : '–'} mmHg`;
    case 'heart_rate':
      return `${n(e.value)} bpm`;
    case 'glucose':
      return `${n(e.value)} mg/dL`;
    case 'weight':
      return `${n(e.value)} kg`;
    default:
      return n(e.value);
  }
}
