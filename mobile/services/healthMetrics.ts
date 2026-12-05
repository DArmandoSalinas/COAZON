/**
 * Glucose and weight helpers shared by the log form, Metrics, Today and the report.
 *
 * Weight is always stored in kg; pounds are only a display and entry unit.
 * BMI is shown as a number with no category label (descriptive, not a judgment).
 * Entry ranges mirror backend/schemas.py METRIC_RANGES (plausible meter or
 * scale values, not targets).
 */
import type { GlucoseContext, TrackedMetric } from './api';

export const GLUCOSE_CONTEXTS: GlucoseContext[] = ['fasting', 'before_meal', 'after_meal', 'bedtime', 'random'];

export const TRACKABLE: TrackedMetric[] = ['blood_pressure', 'glucose', 'weight'];

export type WeightUnit = 'kg' | 'lb';

const LB_PER_KG = 2.2046226218;

export function kgToLb(kg: number): number {
  return kg * LB_PER_KG;
}

export function lbToKg(lb: number): number {
  return lb / LB_PER_KG;
}

/** The unit to show: the saved choice, else pounds for US accounts, else kg. */
export function resolveWeightUnit(saved: string | null | undefined, country: string | null | undefined): WeightUnit {
  if (saved === 'kg' || saved === 'lb') return saved;
  return (country ?? '').toUpperCase() === 'US' ? 'lb' : 'kg';
}

/** A stored kg value shown in the person's unit, one decimal. */
export function displayWeight(kg: number, unit: WeightUnit): string {
  const v = unit === 'lb' ? kgToLb(kg) : kg;
  return v.toFixed(1);
}

/** Typed weight (in the person's unit) to kg for saving; null if not a number. */
export function enteredWeightToKg(text: string, unit: WeightUnit): number | null {
  const n = Number(String(text).replace(',', '.'));
  if (!Number.isFinite(n) || n <= 0) return null;
  const kg = unit === 'lb' ? lbToKg(n) : n;
  return Math.round(kg * 100) / 100;
}

export function bmi(weightKg: number | null | undefined, heightCm: number | null | undefined): number | null {
  if (!weightKg || !heightCm || heightCm <= 0) return null;
  const m = heightCm / 100;
  return Math.round((weightKg / (m * m)) * 10) / 10;
}

export const ENTRY_RANGES = {
  systolic: [50, 300],
  diastolic: [20, 200],
  heart_rate: [20, 300],
  glucose: [20, 600],
  weight_kg: [20, 400],
} as const;

export type RangeKey = keyof typeof ENTRY_RANGES;

export function inRange(key: RangeKey, value: number): boolean {
  const [lo, hi] = ENTRY_RANGES[key];
  return Number.isFinite(value) && value >= lo && value <= hi;
}

/** Normalize what the server sent; anything unknown falls back to blood pressure. */
export function normalizeTracked(list: readonly string[] | null | undefined): TrackedMetric[] {
  const out = TRACKABLE.filter((k) => (list ?? []).includes(k));
  return out.length ? out : ['blood_pressure'];
}

/** Morning reading before food reads as "fasting" by default; otherwise "random". */
export function defaultGlucoseContext(now: Date = new Date()): GlucoseContext {
  const h = now.getHours();
  return h >= 5 && h < 9 ? 'fasting' : 'random';
}

/** Profile limits (match the API: 50 < height < 280 cm, 20 < weight < 400 kg). */
export interface BodyFieldIssue { field: 'height' | 'weight'; min: number; max: number; unit: string }

export function bodyFieldsIssue(heightRaw: string, weightRaw: string, unit: WeightUnit): BodyFieldIssue | null {
  if (heightRaw.trim()) {
    const h = Number(heightRaw.replace(',', '.').trim());
    if (!Number.isFinite(h) || h <= 50 || h >= 280) return { field: 'height', min: 50, max: 280, unit: 'cm' };
  }
  if (weightRaw.trim()) {
    const kg = enteredWeightToKg(weightRaw, unit);
    if (kg == null || kg <= 20 || kg >= 400) {
      return unit === 'lb'
        ? { field: 'weight', min: Math.round(kgToLb(20)), max: Math.round(kgToLb(400)), unit: 'lb' }
        : { field: 'weight', min: 20, max: 400, unit: 'kg' };
    }
  }
  return null;
}
