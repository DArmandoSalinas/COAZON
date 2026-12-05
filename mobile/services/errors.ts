/**
 * Turn API and network failures into short, translated messages.
 *
 * Server error text is Spanish-only and sometimes technical (Pydantic
 * validation output), so it is never shown as-is.
 */
import { ApiError, NetworkError } from './api';

type T = (key: string, vars?: Record<string, string | number>) => string;

type ValidationItem = { loc?: unknown[]; type?: string; msg?: string };

function validationKey(detail: unknown): string | null {
  if (!Array.isArray(detail)) return null;
  for (const raw of detail as ValidationItem[]) {
    const loc = Array.isArray(raw?.loc) ? raw.loc.map(String) : [];
    const field = loc.filter((x) => x !== 'body')[0];
    if (field === 'email') return 'errors.emailInvalid';
    if (field === 'password' || field === 'new_password') {
      const msg = String(raw?.msg ?? '');
      if (msg.includes('password_too_common')) return 'errors.passwordCommon';
      if (raw?.type === 'string_too_long' || msg.includes('password_too_long')) return 'errors.passwordLong';
      return 'errors.passwordShort';
    }
    if (field === 'country') return 'errors.countryInvalid';
  }
  return 'errors.checkFields';
}

function codeOf(detail: unknown): string | null {
  if (detail && typeof detail === 'object' && !Array.isArray(detail) && 'code' in detail) {
    const code = (detail as { code?: unknown }).code;
    return typeof code === 'string' ? code : null;
  }
  return null;
}

/** Translation key for an error, or null when the caller's fallback fits best. */
export function errorKey(e: unknown, context: 'auth' | 'form' = 'form'): string | null {
  if (e instanceof NetworkError) return 'errors.network';
  if (!(e instanceof ApiError)) {
    if (e instanceof TypeError && /network request failed/i.test(e.message)) return 'errors.network';
    return null;
  }
  const code = codeOf(e.detail);
  if (code === 'consent_missing') return 'errors.consentMissing';
  if (code === 'stale_consent') return 'errors.consentStale';
  if (code === 'region_unavailable') return 'errors.regionUnavailable';
  if (e.status === 429) return 'errors.tooMany';
  if (e.status >= 500) return 'errors.server';
  if (e.status === 409 && context === 'auth') return 'errors.emailTaken';
  if (e.status === 401) return context === 'auth' ? 'errors.badCredentials' : 'errors.sessionExpired';
  if (e.status === 403 && context === 'auth') return 'errors.wrongPassword';
  if (e.status === 422) {
    if (typeof e.detail === 'string' && /edad|años|age/i.test(e.detail)) return 'errors.ageRequired';
    return validationKey(e.detail) ?? 'errors.checkFields';
  }
  return null;
}

export function friendlyError(e: unknown, t: T, fallbackKey = 'auth.errorGeneric', context: 'auth' | 'form' = 'form'): string {
  return t(errorKey(e, context) ?? fallbackKey);
}

function utf8Length(s: string): number {
  let n = 0;
  for (const ch of s) {
    const c = ch.codePointAt(0) ?? 0;
    n += c < 0x80 ? 1 : c < 0x800 ? 2 : c < 0x10000 ? 3 : 4;
  }
  return n;
}


const EMAIL_KEYS = new Set(['errors.emailInvalid', 'errors.emailTaken']);
const PASSWORD_KEYS = new Set([
  'errors.passwordShort',
  'errors.passwordLong',
  'errors.passwordCommon',
  'errors.wrongPassword',
]);

/** Which sign-in/sign-up fields should show an error border for a given key. */
export function highlightedAuthFields(key: string | null): { email: boolean; password: boolean } {
  if (!key) return { email: false, password: false };
  if (key === 'errors.badCredentials') return { email: true, password: true };
  return { email: EMAIL_KEYS.has(key), password: PASSWORD_KEYS.has(key) };
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

/** Checks that need no server round trip. Returns a translation key or null. */
export function signUpFieldError(email: string, password: string): string | null {
  if (!EMAIL_RE.test(email.trim())) return 'errors.emailInvalid';
  if (password.length < 8) return 'errors.passwordShort';
  // bcrypt uses at most 72 bytes; the server rejects longer passwords.
  if (utf8Length(password) > 72) return 'errors.passwordLong';
  return null;
}
