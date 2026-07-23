/**
 * Observability wrapper.
 *
 * A thin, dependency-free abstraction so the rest of the app can report errors
 * and breadcrumbs without caring about the backend. In development it logs to
 * the console; in production it is a safe no-op today and is the single place
 * to wire a real crash reporter (e.g. Sentry) later without touching callers.
 */

type Tags = Record<string, string | number | boolean | undefined>;

let _initialized = false;

export function initObservability(): void {
  if (_initialized) return;
  _initialized = true;
  // Future: Sentry.init({ dsn, enabled: !__DEV__, tracesSampleRate: 0.1 })
}

export function identifyUser(id: string | null): void {
  if (__DEV__ && id) console.log('[obs] identify', id);
  // Future: Sentry.setUser(id ? { id } : null)
}

export function captureException(error: unknown, tags?: Tags): void {
  if (__DEV__) console.error('[obs] exception', tags ?? {}, error);
  // Future: Sentry.captureException(error, { tags })
}

export function addBreadcrumb(message: string, data?: Tags): void {
  if (__DEV__) console.log('[obs] breadcrumb', message, data ?? {});
  // Future: Sentry.addBreadcrumb({ message, data })
}
