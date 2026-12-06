/**
 * Observability wrapper around Sentry.
 *
 * The rest of the app reports errors and breadcrumbs through this module and
 * never imports Sentry directly. Sentry activates only in release builds when a DSN is present
 * (EXPO_PUBLIC_SENTRY_DSN or app.json extra.sentryDsn) — without one, every
 * function is a safe no-op (console in dev), so a missing/broken Sentry setup
 * can never affect patients.
 */
import * as Sentry from '@sentry/react-native';
import Constants from 'expo-constants';
import { dropBreadcrumb, scrubEvent } from './sentryScrub';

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
      // Release builds only: never from the simulator or a dev client.
      enabled: !__DEV__,
      environment: process.env.EXPO_PUBLIC_APP_ENV?.trim() || (__DEV__ ? 'development' : 'production'),
      // Health app: no PII, no tracing, no replay, no screenshots, no view hierarchy,
      // no breadcrumbs, no network-failure capture (URLs). Events are rebuilt from an allow-list.
      sendDefaultPii: false,
      tracesSampleRate: 0,
      attachScreenshot: false,
      attachViewHierarchy: false,
      enableUserInteractionTracing: false,
      enableCaptureFailedRequests: false,
      maxBreadcrumbs: 0,
      beforeBreadcrumb: dropBreadcrumb,
      beforeSend: (event) => scrubEvent(event),
    });
    _enabled = !__DEV__;
  } catch {
    // Crash reporting must never crash the app.
    _enabled = false;
  }
}

export function identifyUser(id: string | null): void {
  // Crash reports are anonymous on purpose: the account id is never attached to Sentry.
  if (__DEV__ && id) console.log('[obs] identify', id);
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
  // Breadcrumbs are disabled for Sentry (privacy); kept for dev logging so call sites stay unchanged.
  if (__DEV__) console.log('[obs] breadcrumb', message, data ?? {});
}
