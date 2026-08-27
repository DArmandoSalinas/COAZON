/**
 * Observability wrapper around Sentry.
 *
 * The rest of the app reports errors and breadcrumbs through this module and
 * never imports Sentry directly. Sentry activates only when a DSN is present
 * (EXPO_PUBLIC_SENTRY_DSN or app.json extra.sentryDsn) — without one, every
 * function is a safe no-op (console in dev), so a missing/broken Sentry setup
 * can never affect patients.
 */
import * as Sentry from '@sentry/react-native';
import Constants from 'expo-constants';

type Tags = Record<string, string | number | boolean | undefined>;

function _resolveDsn(): string {
  const fromEnv = process.env.EXPO_PUBLIC_SENTRY_DSN?.trim();
  if (fromEnv) return fromEnv;
  const fromExtra = (Constants.expoConfig?.extra as { sentryDsn?: string } | undefined)?.sentryDsn?.trim();
  return fromExtra || '';
}

let _initialized = false;
let _enabled = false;

export function initObservability(): void {
  if (_initialized) return;
  _initialized = true;
  const dsn = _resolveDsn();
  if (!dsn) return;
  try {
    Sentry.init({
      dsn,
      enabled: !__DEV__,
      environment: __DEV__ ? 'development' : 'production',
      tracesSampleRate: 0.1,
      // Health app: never attach user IP/PII to events.
      sendDefaultPii: false,
      maxBreadcrumbs: 50,
    });
    _enabled = !__DEV__;
  } catch {
    // Crash reporting must never crash the app.
    _enabled = false;
  }
}

export function identifyUser(id: string | null): void {
  if (__DEV__ && id) console.log('[obs] identify', id);
  if (!_enabled) return;
  try {
    Sentry.setUser(id ? { id } : null);
  } catch { /* ignore */ }
}

export function captureException(error: unknown, tags?: Tags): void {
  if (__DEV__) console.error('[obs] exception', tags ?? {}, error);
  if (!_enabled) return;
  try {
    Sentry.captureException(error, (scope) => {
      if (tags) {
        for (const [k, v] of Object.entries(tags)) {
          if (v !== undefined) scope.setTag(k, String(v));
        }
      }
      return scope;
    });
  } catch { /* ignore */ }
}

export function addBreadcrumb(message: string, data?: Tags): void {
  if (__DEV__) console.log('[obs] breadcrumb', message, data ?? {});
  if (!_enabled) return;
  try {
    Sentry.addBreadcrumb({ message, data: data as Record<string, unknown> | undefined, level: 'info' });
  } catch { /* ignore */ }
}
