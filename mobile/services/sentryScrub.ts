/**
 * Privacy filters for crash reports. Pure functions, no Sentry import, so they can be unit tested.
 *
 * COAZON is a health diary. A report may leave the phone only with: the error type, the code
 * locations in the stack, release, environment, and coarse device/OS info. Everything else is
 * dropped by an allow-list (not a block-list): request data, headers, URLs, query strings, user,
 * breadcrumbs (they hold typed text and network calls), extras, exception message text and
 * frame variables, because those can echo readings, medicine names or notes.
 */

type AnyRecord = Record<string, unknown>;

const ALLOWED_TOP = new Set([
  'event_id', 'timestamp', 'platform', 'level', 'logger', 'release', 'dist', 'environment', 'sdk', 'fingerprint',
]);
const ALLOWED_FRAME = new Set(['filename', 'abs_path', 'function', 'module', 'lineno', 'colno', 'in_app', 'platform', 'instruction_addr', 'package', 'image_addr', 'symbol_addr']);
const ALLOWED_CONTEXT: Record<string, string[]> = {
  os: ['name', 'version', 'build'],
  app: ['app_version', 'app_build', 'app_identifier', 'app_name'],
  device: ['family', 'model', 'simulator', 'arch', 'brand'],
  runtime: ['name', 'version'],
};
const MAX_MESSAGE = 200;

const SCRUB_RULES: Array<[RegExp, string]> = [
  [/\b\d{2,3}\s*\/\s*\d{2,3}\b/g, '[redacted-bp]'],
  [/\b\d+(?:[.,]\d+)?\s*(?:mmHg|mg\/dL|mg\/dl|lpm|bpm|kg)\b/gi, '[redacted-measure]'],
  [/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '[redacted-email]'],
  [/https?:\/\/\S+/gi, '[redacted-url]'],
];

export function scrubText(text: string): string {
  let out = text;
  for (const [re, repl] of SCRUB_RULES) out = out.replace(re, repl);
  return out;
}

function pick(source: unknown, keys: string[]): AnyRecord | undefined {
  if (!source || typeof source !== 'object') return undefined;
  const out: AnyRecord = {};
  for (const k of keys) {
    const v = (source as AnyRecord)[k];
    if (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') out[k] = v;
  }
  return Object.keys(out).length ? out : undefined;
}

function cleanException(exception: unknown): AnyRecord | undefined {
  const values = (exception as AnyRecord | undefined)?.values;
  if (!Array.isArray(values)) return undefined;
  return {
    values: values
      .filter((v) => v && typeof v === 'object')
      .map((v) => {
        const item = v as AnyRecord;
        const out: AnyRecord = {};
        for (const k of ['type', 'module', 'mechanism']) if (item[k] !== undefined) out[k] = item[k];
        const frames = ((item.stacktrace as AnyRecord | undefined)?.frames ?? []) as unknown[];
        if (Array.isArray(frames)) {
          out.stacktrace = {
            frames: frames
              .filter((f) => f && typeof f === 'object')
              .map((f) => {
                const fr: AnyRecord = {};
                for (const k of ALLOWED_FRAME) if ((f as AnyRecord)[k] !== undefined) fr[k] = (f as AnyRecord)[k];
                return fr;
              }),
          };
        }
        return out;
      }),
  };
}

/** Sentry `beforeSend`: rebuild the event from the allow-list. */
export function scrubEvent<T extends object>(event: T): T {
  const src = event as AnyRecord;
  const out: AnyRecord = {};
  for (const k of ALLOWED_TOP) if (src[k] !== undefined) out[k] = src[k];
  const exception = cleanException(src.exception);
  if (exception) out.exception = exception;
  const logentry = src.logentry as AnyRecord | undefined;
  const message =
    typeof src.message === 'string' ? src.message : typeof logentry?.message === 'string' ? logentry.message : undefined;
  if (message) out.message = scrubText(message).slice(0, MAX_MESSAGE);
  const contexts: AnyRecord = {};
  for (const [name, keys] of Object.entries(ALLOWED_CONTEXT)) {
    const c = pick((src.contexts as AnyRecord | undefined)?.[name], keys);
    if (c) contexts[name] = c;
  }
  if (Object.keys(contexts).length) out.contexts = contexts;
  // Only the fixed `area` label our own code sets (e.g. 'notifications.handler').
  const area = (src.tags as AnyRecord | undefined)?.area;
  if (typeof area === 'string' && /^[A-Za-z0-9_.-]{1,64}$/.test(area)) out.tags = { area };
  // Never: user, request, breadcrumbs, extra, other tags, server_name, spans.
  return out as T;
}

/** Sentry `beforeBreadcrumb`: no breadcrumbs at all (typed text, taps and network calls can hold health data). */
export function dropBreadcrumb(): null {
  return null;
}
