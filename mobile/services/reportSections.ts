/**
 * Glucose-by-context and weight sections for the doctor report (screen and PDF).
 * Descriptive numbers only: averages, ranges, change, BMI. No interpretation.
 */
import type { ReportSummary } from './api';
import { kgToLb, type WeightUnit } from './healthMetrics';

export interface GlucoseRow {
  label: string;
  avg: string;
  range: string;
  count: number;
}

const fmt0 = (n: number | null | undefined) => (n == null ? '—' : String(Math.round(n)));

export function glucoseRows(d: Pick<ReportSummary, 'glucose_by_context'>): GlucoseRow[] {
  return (d.glucose_by_context ?? []).map((g) => ({
    label: g.label,
    avg: fmt0(g.avg),
    range: g.min == null || g.max == null
      ? '—'
      : fmt0(g.min) === fmt0(g.max) ? fmt0(g.min) : `${fmt0(g.min)}–${fmt0(g.max)}`,
    count: g.count,
  }));
}

/** "80.0 kg" or "80.0 kg (176.4 lb)" when the person reads pounds. */
export function weightText(kg: number | null | undefined, unit: WeightUnit): string {
  if (kg == null) return '—';
  const base = `${kg.toFixed(1)} kg`;
  return unit === 'lb' ? `${base} (${kgToLb(kg).toFixed(1)} lb)` : base;
}

export function signedKg(delta: number | null | undefined, unit: WeightUnit): string {
  if (delta == null) return '—';
  const s = (n: number) => `${n > 0 ? '+' : ''}${n.toFixed(1)}`;
  return unit === 'lb' ? `${s(delta)} kg (${s(kgToLb(delta))} lb)` : `${s(delta)} kg`;
}

export interface WeightLines {
  latest: string;
  change: string | null;
  bmi: string | null;
  count: number;
}

export function weightLines(d: Pick<ReportSummary, 'weight'>, unit: WeightUnit): WeightLines | null {
  const w = d.weight;
  if (!w || !w.count) return null;
  return {
    latest: weightText(w.latest_kg, unit),
    change: w.count > 1 ? signedKg(w.change_kg, unit) : null,
    bmi: w.bmi != null ? w.bmi.toFixed(1) : null,
    count: w.count,
  };
}
