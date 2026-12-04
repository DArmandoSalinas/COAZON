jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);

import { ApiError, NetworkError } from '../services/api';
import { errorKey, signUpFieldError } from '../services/errors';

describe('errorKey', () => {
  it('maps Pydantic email errors to a friendly key', () => {
    const e = new ApiError('email: value is not a valid email address', 422, {
      detail: [{ loc: ['body', 'email'], msg: 'value is not a valid email address', type: 'value_error' }],
    });
    expect(errorKey(e, 'auth')).toBe('errors.emailInvalid');
  });
  it('maps short and long passwords', () => {
    expect(errorKey(new ApiError('x', 422, { detail: [{ loc: ['body', 'password'], type: 'string_too_short' }] }))).toBe('errors.passwordShort');
    expect(errorKey(new ApiError('x', 422, { detail: [{ loc: ['body', 'password'], type: 'string_too_long' }] }))).toBe('errors.passwordLong');
  });
  it('maps common passwords', () => {
    expect(errorKey(new ApiError('x', 422, { detail: [{ loc: ['body', 'password'], type: 'value_error', msg: 'Value error, password_too_common' }] }))).toBe('errors.passwordCommon');
  });
  it('maps coded and status errors', () => {
    expect(errorKey(new ApiError('x', 422, { detail: { code: 'consent_missing' } }))).toBe('errors.consentMissing');
    expect(errorKey(new ApiError('x', 403, { detail: { code: 'region_unavailable' } }))).toBe('errors.regionUnavailable');
    expect(errorKey(new ApiError('x', 409), 'auth')).toBe('errors.emailTaken');
    expect(errorKey(new ApiError('x', 401), 'auth')).toBe('errors.badCredentials');
    expect(errorKey(new ApiError('x', 429))).toBe('errors.tooMany');
    expect(errorKey(new ApiError('x', 503))).toBe('errors.server');
    expect(errorKey(new ApiError('Debes confirmar que tienes al menos 18 años.', 422, { detail: 'Debes confirmar que tienes al menos 18 años.' }))).toBe('errors.ageRequired');
    expect(errorKey(new NetworkError('offline'))).toBe('errors.network');
  });
  it('leaves unknown errors to the caller fallback', () => {
    expect(errorKey(new Error('boom'))).toBeNull();
    expect(errorKey(new ApiError('x', 404))).toBeNull();
  });
});

describe('signUpFieldError', () => {
  it('validates before calling the server', () => {
    expect(signUpFieldError('foo', 'corazon123')).toBe('errors.emailInvalid');
    expect(signUpFieldError('a@b.co', 'short')).toBe('errors.passwordShort');
    expect(signUpFieldError('a@b.co', 'ñ'.repeat(40))).toBe('errors.passwordLong');
    expect(signUpFieldError(' a@b.co ', 'corazon123')).toBeNull();
  });
});
