import { en, es } from '../i18n/translations';

function flatten(obj: unknown, prefix = ''): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  if (obj && typeof obj === 'object' && !Array.isArray(obj)) {
    for (const [k, v] of Object.entries(obj as Record<string, unknown>)) {
      const key = prefix ? `${prefix}.${k}` : k;
      if (v && typeof v === 'object' && !Array.isArray(v)) Object.assign(out, flatten(v, key));
      else out[key] = v;
    }
  }
  return out;
}

describe('ES/EN translations', () => {
  const esKeys = Object.keys(flatten(es)).sort();
  const enKeys = Object.keys(flatten(en)).sort();

  it('have the same keys', () => {
    expect(enKeys).toEqual(esKeys);
  });

  it('have no empty strings', () => {
    for (const [k, v] of Object.entries({ ...flatten(es), ...flatten(en) })) {
      if (typeof v === 'string') expect(`${k}:${v.trim().length > 0}`).toBe(`${k}:true`);
    }
  });

  it('include the device-QA strings in both languages', () => {
    for (const key of ['launch.deleteWrongPassword', 'launch.limitSystolic', 'launch.limitDiastolic', 'more.signOut']) {
      expect(esKeys).toContain(key);
      expect(enKeys).toContain(key);
    }
  });
});
