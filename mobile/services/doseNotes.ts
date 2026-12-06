/** Pure helpers for notes around a dose and the per-medication counts. */
import type { DoseNoteTag, MedicationAdherence } from './api';

export function buildDoseNote(input: { medId: number; scheduledFor?: string | null; tags: DoseNoteTag[]; note: string }):
  { medication_id: number; scheduled_for: string | null; tags: DoseNoteTag[]; note: string } | null {
  const note = input.note.trim().slice(0, 500);
  const tags = [...new Set(input.tags)];
  if (!Number.isFinite(input.medId) || input.medId <= 0) return null;
  if (tags.length === 0 && !note) return null;
  return { medication_id: input.medId, scheduled_for: input.scheduledFor || null, tags, note };
}

/** Fewer than this many expected doses: show the counts but no percentage. */
export const MIN_EXPECTED_FOR_PERCENT = 7;

export type AdherenceLine =
  | { kind: 'none' }
  | { kind: 'early'; taken: number; expected: number }
  | { kind: 'counts'; taken: number; expected: number; percent: number; unrecorded: number; notTaken: number };

/** What the medication card says. Counts what was marked; never a judgement. */
export function adherenceLine(row: MedicationAdherence | undefined): AdherenceLine {
  if (!row || row.expected <= 0) return { kind: 'none' };
  if (row.expected < MIN_EXPECTED_FOR_PERCENT || row.percent == null) {
    return { kind: 'early', taken: row.taken, expected: row.expected };
  }
  return { kind: 'counts', taken: row.taken, expected: row.expected, percent: row.percent, unrecorded: row.unrecorded, notTaken: (row.missed || 0) + (row.skipped || 0) };
}

/** Report line key: the "not taken" part only appears when there is at least one. */
export function reportRowKey(row: { missed?: number; skipped?: number }): 'adherence.reportRow' | 'adherence.reportRowNotTaken' {
  return (row.missed || 0) + (row.skipped || 0) > 0 ? 'adherence.reportRowNotTaken' : 'adherence.reportRow';
}
