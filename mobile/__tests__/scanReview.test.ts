import type { ParsedMedication } from '../services/api';
import {
  doseWithStrength,
  scanNotice,
  wordToTime,
  NotApprovedError,
  normalizeParsedMed,
  prepareForReview,
  saveApproved,
  toMedicationInput,
} from '../services/scanReview';

const base = (over: Partial<ParsedMedication> = {}): ParsedMedication => ({
  name: '', brand: '', dose: '', form: 'tablet', schedule_type: 'daily', times: [],
  interval_hours: null, weekday: null, course_type: 'continuous', quantity: null, notes: '',
  is_injection: false, ...over,
});

describe('extraction parsing', () => {
  it('splits a package label into ingredient name, brand and strength', () => {
    const [m] = prepareForReview([base({
      name: 'Cozaar', active_ingredient: 'losartán potásico', strength: '50 mg',
      presentation: 'Caja con 30 tabletas', quantity: 30, source_kind: 'package',
    })]);
    expect(m.name).toBe('Losartán potásico');
    expect(m.brand).toBe('Cozaar');
    expect(m.strength).toBe('50 mg');
    expect(m.match?.source).toBe('mx');
    expect(m.scheduleMissing).toBe(true);
    expect(m.times).toEqual(['08:00']); // a placeholder the person must confirm
  });

  it('keeps a prescription schedule and does not flag it', () => {
    const [m] = prepareForReview([base({
      name: 'Metformina', dose: '1 tableta', strength: '850 mg', schedule_type: 'fixed_times',
      times: ['08:00', '20:00'], source_kind: 'prescription',
    })]);
    expect(m.scheduleMissing).toBe(false);
    expect(m.times).toEqual(['08:00', '20:00']);
    expect(m.name).toBe('Metformina');
  });

  it('works with an older server that sends no new fields', () => {
    const [m] = prepareForReview([base({ name: 'Concor', dose: '1.25 mg', times: ['08:00'] })]);
    expect(m.name).toBe('Concor');
    expect(m.active_ingredient).toBe('');
    expect(m.scheduleMissing).toBe(false);
  });

  it('promotes a fraction from notes into the dose and maps night to 21:00', () => {
    const m = normalizeParsedMed(base({ dose: '3 mg', notes: 'tomar 1/4 por la noche' }));
    expect(m.dose).toBe('1/4 tableta (3 mg)');
    expect(m.times).toEqual(['21:00']);
  });

  it('stores the strength with the amount unless it is already there', () => {
    expect(doseWithStrength('1 tableta', '50 mg')).toBe('1 tableta (50 mg)');
    expect(doseWithStrength('1 tableta de 50 mg', '50 mg')).toBe('1 tableta de 50 mg');
    expect(doseWithStrength('', '50 mg')).toBe('50 mg');
    expect(doseWithStrength('2 tabletas', '')).toBe('2 tabletas');
  });

  it('turns an edited card into a valid medication', () => {
    const input = toMedicationInput(base({
      name: 'Losartán', brand: 'Cozaar', dose: '1 tableta', strength: '50 mg',
      presentation: 'Caja con 30 tabletas', schedule_type: 'fixed_times', times: [], quantity: 30,
    }));
    expect(input).toMatchObject({
      name: 'Losartán', brand: 'Cozaar', dose: '1 tableta (50 mg)', schedule_type: 'daily',
      times: ['08:00'], quantity: 30, notes: 'Caja con 30 tabletas',
    });
  });
});

describe('confirmation: nothing saves without approval', () => {
  const meds = prepareForReview([
    base({ name: 'Losartán', strength: '50 mg', times: ['08:00'] }),
    base({ name: 'Metformina', strength: '850 mg', times: ['20:00'] }),
    base({ name: '   ' }),
  ]);

  it('refuses to save when approval is missing', async () => {
    const create = jest.fn();
    await expect(saveApproved(meds, { 0: true, 1: true }, { approved: false, create })).rejects.toBeInstanceOf(NotApprovedError);
    await expect(saveApproved(meds, { 0: true }, { approved: undefined as unknown as boolean, create })).rejects.toBeInstanceOf(NotApprovedError);
    expect(create).not.toHaveBeenCalled();
  });

  it('saves only the selected, named cards, with the edits', async () => {
    const create = jest.fn().mockResolvedValue({});
    const edited = meds.map((m, i) => (i === 0 ? { ...m, dose: '1/2 tableta' } : m));
    const n = await saveApproved(edited, { 0: true, 1: false, 2: true }, { approved: true, create });
    expect(n).toBe(1);
    expect(create).toHaveBeenCalledTimes(1);
    expect(create.mock.calls[0][0]).toMatchObject({ name: 'Losartán', dose: '1/2 tableta (50 mg)' });
  });

  it('saves nothing when every card is unchecked', async () => {
    const create = jest.fn();
    expect(await saveApproved(meds, {}, { approved: true, create })).toBe(0);
    expect(create).not.toHaveBeenCalled();
  });
});

describe('what the live model returned on the sample photos (5 Dec 2026)', () => {
  it('turns "con el desayuno y la cena" with no times into 08:00 and 20:00', () => {
    const [m] = prepareForReview([base({
      name: 'Metformina', dose: '1 tableta con el desayuno y la cena', schedule_type: 'fixed_times',
      times: [], active_ingredient: 'Metformina', strength: '850 mg', source_kind: 'prescription',
    })]);
    expect(m.times).toEqual(['08:00', '20:00']);
    expect(m.schedule_type).toBe('fixed_times');
  });

  it('handles a box with blank schedule and course', () => {
    const [m] = prepareForReview([base({
      name: 'Losartán', dose: '1 tableta de 50 mg', schedule_type: '' as never, course_type: '' as never,
      quantity: 30, active_ingredient: 'Losartán potásico', strength: '50 mg',
      presentation: 'caja con 30 tabletas', source_kind: 'package',
    })]);
    expect(m.schedule_type).toBe('daily');
    expect(m.course_type).toBe('continuous');
    expect(m.scheduleMissing).toBe(true);
    expect(toMedicationInput(m).dose).toBe('1 tableta de 50 mg');
  });
});

describe('times returned as words (live gpt-4o-mini, receta-es)', () => {
  it('maps meal words to clock times and keeps the schedule', () => {
    const [m] = prepareForReview([
      { name: 'Metformina', brand: '', dose: '1 tableta', form: 'tablet', schedule_type: 'fixed_times', times: ['desayuno', 'cena'], course_type: 'continuous', notes: '', active_ingredient: 'Metformina', strength: '850 mg', presentation: '', source_kind: 'prescription' } as any,
    ]);
    expect(m.times).toEqual(['08:00', '20:00']);
    expect(m.scheduleMissing).toBe(false);
  });
  it('converts 12-hour text and drops what it cannot read', () => {
    expect(wordToTime('8 pm')).toBe('20:00');
    expect(wordToTime('7:30 a.m.')).toBe('07:30');
    expect(wordToTime('12 am')).toBe('00:00');
    expect(wordToTime('al acostarse')).toBe('21:00');
    expect(wordToTime('cuando duela')).toBeNull();
    expect(wordToTime('25:00')).toBeNull();
  });
});

describe('generic name on a box is not a brand (live gpt-4o-mini, caja-es)', () => {
  it('leaves brand empty when the name read is the generic of the ingredient', () => {
    const [m] = prepareForReview([
      { name: 'Losartán', brand: '', dose: '1 tableta', form: 'tablet', schedule_type: 'daily', times: [], course_type: 'continuous', notes: '', quantity: 30, active_ingredient: 'Losartán potásico', strength: '50 mg', presentation: 'Caja con 30 tabletas', source_kind: 'package' } as any,
    ]);
    expect(m.name).toBe('Losartán potásico');
    expect(m.brand).toBe('');
    expect(m.scheduleMissing).toBe(true);
  });
  it('still splits a real brand out', () => {
    const [m] = prepareForReview([
      { name: 'Cozaar', brand: '', dose: '1 tableta', form: 'tablet', schedule_type: 'daily', times: [], course_type: 'continuous', notes: '', active_ingredient: 'Losartán potásico', strength: '50 mg', presentation: '', source_kind: 'package' } as any,
    ]);
    expect(m.brand).toBe('Cozaar');
    expect(m.name).toBe('Losartán potásico');
  });
});

it('clears a brand the model filled with the generic name', () => {
  const [m] = prepareForReview([
    { name: 'Losartán', brand: 'Losartán', dose: '1 tableta', form: 'tablet', schedule_type: 'daily', times: [], course_type: 'continuous', notes: '', active_ingredient: 'Losartán potásico', strength: '50 mg', presentation: '', source_kind: 'package' } as any,
  ]);
  expect(m.brand).toBe('');
});

describe('found on the English sample (live gpt-4o-mini)', () => {
  it('keeps the salt so succinate and tartrate are not merged', () => {
    const [m] = prepareForReview([
      { name: 'Metoprolol', brand: '', dose: '1 tablet', form: 'tablet', schedule_type: 'daily', times: ['08:00'], course_type: 'continuous', notes: '', active_ingredient: 'Metoprolol succinate', strength: '25 mg', presentation: '', source_kind: 'prescription' } as any,
    ], 'us');
    expect(m.name).toBe('Metoprolol succinate');
    expect(m.brand).toBe('');
  });
  it('shows the review notice in the app language, not the server text', () => {
    const t = (k: string) => k;
    expect(scanNotice({ ai_available: true, medications: [{}] }, t)).toBe('scan.readWarning');
    expect(scanNotice({ ai_available: true, medications: [] }, t)).toBe('scan.noMeds');
    expect(scanNotice({ ai_available: false, medications: [] }, t)).toBe('scan.unavailable');
  });
});

it('keeps a release form printed after the ingredient (Metoprolol succinate ER)', () => {
  const [m] = prepareForReview([
    { name: 'Metoprolol succinate ER', brand: '', dose: '1 tablet', form: 'tablet', schedule_type: 'fixed_times', times: ['08:00'], course_type: 'continuous', notes: 'every morning', active_ingredient: 'Metoprolol succinate', strength: '25 mg', presentation: '', source_kind: 'prescription' } as any,
  ], 'us');
  expect(m.name).toBe('Metoprolol succinate ER');
  expect(m.brand).toBe('');
});
