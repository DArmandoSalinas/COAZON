/**
 * Photo-to-log review: turn what the vision model read off a prescription or a
 * package into editable cards, and save only what the person approved.
 *
 * Pure (no React Native) so the "nothing saves without approval" rule is tested.
 */
import type { MedicationInput, ParsedMedication } from './api';
import { fold, matchDrugName, type DrugSource, type DrugSuggestion } from './drugSearch';

export interface ReviewMed extends ParsedMedication {
  /** Bundled-list entry that matches the name read, if any (for strength chips and the source badge). */
  match: DrugSuggestion | null;
  /** The label had no schedule (typical for a box); the person must pick the time. */
  scheduleMissing: boolean;
}

const HHMM = /^\d{1,2}:\d{2}$/;

/** The model sometimes returns words ("desayuno", "noche") instead of HH:MM. */
export function wordToTime(raw: string): string | null {
  const t = raw.trim().toLowerCase();
  const hm = t.match(/^(\d{1,2})(?::(\d{2}))?\s*(am|pm|a\.m\.|p\.m\.)?$/);
  if (hm && (hm[2] || hm[3])) {
    let h = Number(hm[1]);
    const mm = hm[2] ? Number(hm[2]) : 0;
    const ap = hm[3]?.replace(/\./g, '');
    if (ap === 'pm' && h < 12) h += 12;
    if (ap === 'am' && h === 12) h = 0;
    if (h > 23 || mm > 59) return null;
    return `${String(h).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
  }
  if (/desayuno|breakfast/.test(t)) return '08:00';
  if (/comida|almuerzo|lunch/.test(t)) return '14:00';
  if (/cena|dinner|supper/.test(t)) return '20:00';
  if (/acostarse|dormir|bedtime|noche|night/.test(t)) return '21:00';
  if (/ma[nñ]ana|morning|ayunas/.test(t)) return '08:00';
  if (/tarde|afternoon|evening/.test(t)) return '18:00';
  return null;
}

/**
 * Post-OCR cleanup: AI often puts "1/4" / "por la noche" only in notes and
 * leaves dose as the tablet strength ("3 mg") with time 00:00. Promote the
 * take-amount into dose and map night language to a sensible clock time.
 */
export function normalizeParsedMed(m: ParsedMedication): ParsedMedication {
  const notes = (m.notes || '').trim();
  const dose = (m.dose || '').trim();
  const notesLower = notes.toLowerCase();
  let nextDose = dose;
  let nextNotes = notes;
  let nextTimes = (Array.isArray(m.times) ? m.times : [])
    .map((t) => wordToTime(String(t ?? '')))
    .filter((t): t is string => !!t);
  nextTimes = nextTimes.filter((t, i) => nextTimes.indexOf(t) === i);

  const fraction =
    notes.match(/\b(\d+\s*\/\s*\d+)\b/)?.[1]?.replace(/\s+/g, '')
    || notes.match(/\b(media|½)\b/i)?.[1];

  const hasFractionInDose = /\d+\s*\/\s*\d+|media|½/i.test(dose);
  if (fraction && !hasFractionInDose) {
    const strength = dose || '';
    nextDose = strength ? `${fraction} tableta (${strength})` : `${fraction} tableta`;
    nextNotes = notes
      .replace(/\btomar\s+\d+\s*\/\s*\d+(\s*(de\s+)?tableta)?/gi, '')
      .replace(/\s{2,}/g, ' ')
      .replace(/^[\s·,.-]+|[\s·,.-]+$/g, '')
      .trim();
  }

  const looksMidnight = nextTimes.length === 0 || nextTimes.every((t) => t === '00:00' || t === '0:00');
  const said = `${notesLower} ${dose.toLowerCase()}`;
  const meals = [
    /desayuno|breakfast/.test(said) ? '08:00' : '',
    /\bcomida\b|almuerzo|lunch/.test(said) ? '14:00' : '',
    /\bcena\b|dinner|supper/.test(said) ? '20:00' : '',
  ].filter(Boolean);
  if (looksMidnight && meals.length > 0) {
    nextTimes = meals;
  } else if (looksMidnight) {
    if (/noche|acostarse|antes de dormir|bedtime|night/i.test(notesLower) || /noche|night/i.test(dose.toLowerCase())) {
      nextTimes = ['21:00'];
    } else if (/mañana|morning|ayunas/i.test(notesLower)) {
      nextTimes = ['08:00'];
    } else if (/tarde|afternoon|evening/i.test(notesLower)) {
      nextTimes = ['18:00'];
    } else if (nextTimes.length === 0) {
      nextTimes = ['08:00'];
    }
  }

  const scheduleType = nextTimes.length > 1 && (m.schedule_type === 'daily' || !m.schedule_type) ? 'fixed_times' : (m.schedule_type || 'daily');
  return { ...m, dose: nextDose, notes: nextNotes, times: nextTimes, schedule_type: scheduleType, course_type: m.course_type || 'continuous' };
}

/** Cards shown after extraction. Builds on normalizeParsedMed; changes nothing on the server. */
export function prepareForReview(raw: ParsedMedication[], prefer: DrugSource = 'mx'): ReviewMed[] {
  return raw.map((r) => {
    const hadTimes = Array.isArray(r.times) && r.times.some((t) => { const v = wordToTime(String(t ?? '')); return !!v && v !== '00:00'; });
    const m = normalizeParsedMed({
      ...r,
      active_ingredient: (r.active_ingredient || '').trim(),
      strength: (r.strength || '').trim(),
      presentation: (r.presentation || '').trim(),
      source_kind: r.source_kind || '',
    });
    const readName = (m.name || '').trim();
    const ingredient = m.active_ingredient || '';
    const match = matchDrugName(ingredient || readName, prefer) ?? (ingredient ? matchDrugName(readName, prefer) : null);
    // Name = the active ingredient when the label shows one; the brand stays in its own field.
    let name = readName;
    let brand = (m.brand || '').trim();
    if (ingredient) {
      // Keep the salt when the label prints one ("Metoprolol succinate" and "tartrate" are different products).
      name = match && match.kind === 'generic' && fold(match.name) === fold(ingredient)
        ? match.name
        : ingredient.charAt(0).toUpperCase() + ingredient.slice(1);
      // "Metoprolol succinate ER": the label adds a release form to the ingredient; keep it.
      if (readName && fold(readName).startsWith(`${fold(ingredient)} `)) name = readName;
      // "Losartán" read off a box whose ingredient is "Losartán potásico" is the generic name, not a brand.
      const isGeneric = (label: string) =>
        fold(label) === fold(ingredient)
        || fold(ingredient).startsWith(`${fold(label)} `)
        || fold(label).startsWith(`${fold(ingredient)} `)
        || (match?.kind === 'generic' && fold(label) === fold(match.name))
        || matchDrugName(label, prefer)?.kind === 'generic';
      if (!brand && readName && !isGeneric(readName)) brand = readName;
      if (brand && isGeneric(brand)) brand = '';
    } else if (match && match.kind === 'brand' && match.ingredient) {
      name = match.ingredient;
      brand = brand || match.name;
    }
    return {
      ...m,
      name,
      brand,
      match,
      scheduleMissing: !hadTimes && m.source_kind === 'package',
    };
  });
}

/** Dose text to store: how much to take, with the printed strength when it is not already in it. */
export function doseWithStrength(dose: string, strength?: string): string {
  const d = (dose || '').trim();
  const s = (strength || '').trim();
  if (!s) return d;
  if (!d) return s;
  return fold(d).replace(/\s/g, '').includes(fold(s).replace(/\s/g, '')) ? d : `${d} (${s})`;
}

export function toMedicationInput(m: ParsedMedication): MedicationInput {
  // Normalize incomplete schedules so they pass server validation.
  let scheduleType = m.schedule_type || 'daily';
  const times = Array.isArray(m.times) ? m.times.filter((x) => HHMM.test(x)) : [];
  if (scheduleType === 'every_x_hours' && !m.interval_hours) scheduleType = 'daily';
  if (scheduleType === 'fixed_times' && times.length === 0) scheduleType = 'daily';
  const notes = [m.notes, m.presentation].map((x) => (x || '').trim()).filter(Boolean);
  return {
    name: m.name.trim(),
    brand: (m.brand || '').trim(),
    form: m.form || 'tablet',
    dose: doseWithStrength(m.dose, m.strength),
    notes: [...new Set(notes)].join(' · '),
    schedule_type: scheduleType,
    times: times.length ? times : ['08:00'],
    interval_hours: scheduleType === 'every_x_hours' ? m.interval_hours : null,
    weekday: scheduleType === 'weekly' ? (m.weekday ?? 0) : null,
    course_type: m.course_type || 'continuous',
    start_date: null,
    end_date: null,
    quantity: m.quantity ?? null,
    refill_threshold: null,
    is_injection: !!m.is_injection || m.form === 'injection',
  };
}

export function selectedForSave(meds: ParsedMedication[], selected: Record<number, boolean>): ParsedMedication[] {
  return meds.filter((m, i) => selected[i] && m.name.trim());
}

export class NotApprovedError extends Error {
  constructor() {
    super('not_approved');
  }
}

/**
 * The only path from an extraction to the server. Requires the explicit
 * approval flag that the confirm button passes; saves the selected cards with
 * whatever the person edited, and nothing else.
 */
export async function saveApproved(
  meds: ParsedMedication[],
  selected: Record<number, boolean>,
  opts: { approved: boolean; create: (input: MedicationInput) => Promise<unknown> },
): Promise<number> {
  if (opts.approved !== true) throw new NotApprovedError();
  const chosen = selectedForSave(meds, selected);
  for (const m of chosen) await opts.create(toMedicationInput(m));
  return chosen.length;
}

/** Notice in the app's language (the server's text is Spanish-only). */
export function scanNotice(
  res: { ai_available: boolean; medications: unknown[] },
  t: (key: string) => string,
): string {
  if (!res.ai_available) return t('scan.unavailable');
  return res.medications.length > 0 ? t('scan.readWarning') : t('scan.noMeds');
}
