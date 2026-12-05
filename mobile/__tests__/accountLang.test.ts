jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);

import { langFromAccount } from '../i18n';
import { canContinueBasics } from '../services/onboardingFields';
import { highlightedAuthFields } from '../services/errors';
import { en, es } from '../i18n/translations';

describe('langFromAccount', () => {
  it('accepts only en or es', () => {
    expect(langFromAccount('en')).toBe('en');
    expect(langFromAccount('es')).toBe('es');
    expect(langFromAccount('system')).toBeNull();
    expect(langFromAccount('fr')).toBeNull();
    expect(langFromAccount(undefined)).toBeNull();
    expect(langFromAccount('')).toBeNull();
  });
});

describe('canContinueBasics', () => {
  it('requires a name and an explicit sex choice', () => {
    expect(canContinueBasics('María', null)).toBe(false);
    expect(canContinueBasics('', 'F')).toBe(false);
    expect(canContinueBasics('  ', 'M')).toBe(false);
    expect(canContinueBasics('María', 'F')).toBe(true);
    expect(canContinueBasics('Alex', 'M')).toBe(true);
    expect(canContinueBasics('Alex', 'O')).toBe(true);
  });
});

describe('highlightedAuthFields', () => {
  it('marks the field that failed', () => {
    expect(highlightedAuthFields('errors.emailInvalid')).toEqual({ email: true, password: false });
    expect(highlightedAuthFields('errors.emailTaken')).toEqual({ email: true, password: false });
    expect(highlightedAuthFields('errors.passwordShort')).toEqual({ email: false, password: true });
    expect(highlightedAuthFields('errors.passwordLong')).toEqual({ email: false, password: true });
    expect(highlightedAuthFields('errors.passwordCommon')).toEqual({ email: false, password: true });
    expect(highlightedAuthFields('errors.wrongPassword')).toEqual({ email: false, password: true });
    expect(highlightedAuthFields('errors.badCredentials')).toEqual({ email: true, password: true });
    expect(highlightedAuthFields('errors.checkFields')).toEqual({ email: false, password: false });
    expect(highlightedAuthFields(null)).toEqual({ email: false, password: false });
  });
});

describe('checkFields copy', () => {
  it('does not claim that details are highlighted when they may not be', () => {
    expect(es.errors.checkFields.toLowerCase()).not.toMatch(/destacad|marcados|highlighted/);
    expect(en.errors.checkFields.toLowerCase()).not.toMatch(/highlight/);
    expect(es.errors.checkFields).toContain('Revisa los datos');
    expect(en.errors.checkFields).toContain('Check the details');
  });
});
