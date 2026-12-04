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
    if (field === 'password') return raw?.type === 'string_too_long' ? 'errors.passwordLong' : 'errors.passwordShort';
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

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

/** Checks that need no server round trip. Returns a translation key or null. */
export function signUpFieldError(email: string, password: string): string | null {
  if (!EMAIL_RE.test(email.trim())) return 'errors.emailInvalid';
  if (password.length < 8) return 'errors.passwordShort';
  if (password.length > 128) return 'errors.passwordLong';
  return null;
}
