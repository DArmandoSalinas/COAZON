import { applySuggestion, formFromSource, matchDrugName, searchDrugs, setDrugDbForTests } from '../services/drugSearch';

describe('bundled drug list (real data)', () => {
  afterEach(() => setDrugDbForTests(null));

  it('loads both sources and finds common cardiovascular medicines offline', () => {
    const es = searchDrugs('losar', { prefer: 'mx' });
    expect(es[0].name).toBe('Losartán');
    expect(es[0].source).toBe('mx');
    const en = searchDrugs('losar', { prefer: 'us' });
    expect(en[0].name).toBe('Losartan');
    expect(en[0].strengths).toEqual(expect.arrayContaining(['25 mg', '50 mg', '100 mg']));
  });

  it('is accent- and case-insensitive and finds brands by name', () => {
    expect(searchDrugs('ACIDO ACETIL')[0].name).toBe('Ácido Acetilsalicílico');
    const brand = searchDrugs('cozaar', { prefer: 'us' })[0];
    expect(brand).toMatchObject({ name: 'Cozaar', kind: 'brand', ingredient: 'Losartan' });
  });

  it('needs at least two characters and caps the list', () => {
    expect(searchDrugs('l')).toEqual([]);
    expect(searchDrugs('met').length).toBeLessThanOrEqual(6);
    expect(searchDrugs('met', { limit: 3 })).toHaveLength(3);
  });

  it('returns nothing (free text) for a name not in either list', () => {
    expect(searchDrugs('zzqxw')).toEqual([]);
    expect(matchDrugName('Concor Xyz 1.25 mg')).toBeNull();
  });
});

describe('suggestion helpers', () => {
  beforeEach(() => setDrugDbForTests({
    meta: { sources: { mx: 'mx', us: 'us' } },
    rows: [
      ['Metformina', '', '500 mg|850 mg', 'tableta', 'gmx'],
      ['Metformin', '', '500 mg|1000 mg', '', 'gus'],
      ['Glucophage', 'Metformin', '500 mg', '', 'bus'],
      ['Insulina Glargina', '', '100 UI', 'solución inyectable', 'gmx'],
    ],
  }));
  afterEach(() => setDrugDbForTests(null));

  it('prefers the person’s country list', () => {
    expect(searchDrugs('metf', { prefer: 'mx' })[0].name).toBe('Metformina');
    expect(searchDrugs('metf', { prefer: 'us' })[0].name).toBe('Metformin');
  });

  it('finds a brand through its ingredient and fills name + brand', () => {
    const hits = searchDrugs('metformin', { prefer: 'us' });
    const brand = hits.find((h) => h.kind === 'brand')!;
    expect(brand.name).toBe('Glucophage');
    expect(applySuggestion(brand)).toEqual({ name: 'Metformin', brand: 'Glucophage', form: null });
  });

  it('maps listed forms to the app form only when they agree', () => {
    expect(formFromSource(['tableta'])).toBe('tablet');
    expect(formFromSource(['solución inyectable'])).toBe('injection');
    expect(formFromSource(['tableta', 'solución inyectable'])).toBeNull();
    expect(applySuggestion(searchDrugs('insulina')[0]).form).toBe('injection');
  });

  it('matches a label name with the strength attached', () => {
    expect(matchDrugName('Metformina 850 mg')?.name).toBe('Metformina');
  });
});

describe('bundled list (real file)', () => {
  it('keeps both forms when the Compendio lists "cápsula o tableta", so no form is pre-picked', () => {
    jest.isolateModules(() => {
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      const real = require('../services/drugSearch');
      real.setDrugDbForTests(null);
      const m = real.matchDrugName('Enalapril', 'mx');
      expect(m.forms).toEqual(expect.arrayContaining(['cápsula', 'tableta']));
      expect(real.formFromSource(m.forms)).toBeNull();
      const l = real.matchDrugName('Losartán', 'mx');
      expect(real.formFromSource(l.forms)).toBe('tablet');
    });
  });
});
