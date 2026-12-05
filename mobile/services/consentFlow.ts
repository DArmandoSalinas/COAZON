/** Pure helpers for sign-up, re-consent, alerts, and local wipe. No native modules. */

export const LEGAL_VERSION = '2026-12-05';

export const REQUIRED_DOCS = ['privacy_policy', 'terms', 'health_data_consent'] as const;

export interface SignupFlags {
  country: string;
  regionEnabled: boolean;
  terms: boolean;
  health: boolean;
  age: boolean;
  consumerHealth: boolean;
  consumerHealthRequired: boolean;
}

export function signupCanSubmit(flags: SignupFlags): boolean {
  if (!flags.regionEnabled || flags.country.trim().length !== 2) return false;
  if (!flags.terms || !flags.health || !flags.age) return false;
  if (flags.consumerHealthRequired && !flags.consumerHealth) return false;
  return true;
}

export function showsConsumerHealthBox(country: string): boolean {
  return country.trim().toUpperCase() === 'US';
}

export interface ConsentChoice {
  doc_type: string;
  doc_version: string;
  accepted: boolean;
}

export function buildRegisterPayload(input: {
  email: string;
  password: string;
  country: string;
  locale: 'es' | 'en';
  ageConfirmed: boolean;
  terms: boolean;
  health: boolean;
  consumerHealth: boolean;
  ai: boolean;
  versions: Record<string, string>;
  appVersion?: string;
  platform?: string;
}): Record<string, unknown> {
  const version = (doc: string) => input.versions[doc] || LEGAL_VERSION;
  const consents: ConsentChoice[] = [
    { doc_type: 'privacy_policy', doc_version: version('privacy_policy'), accepted: input.terms },
    { doc_type: 'terms', doc_version: version('terms'), accepted: input.terms },
    { doc_type: 'health_data_consent', doc_version: version('health_data_consent'), accepted: input.health },
  ];
  if (showsConsumerHealthBox(input.country)) {
    consents.push({
      doc_type: 'consumer_health_policy',
      doc_version: version('consumer_health_policy'),
      accepted: input.consumerHealth,
    });
  }
  if (input.ai) {
    consents.push({
      doc_type: 'ai_processing',
      doc_version: version('ai_processing'),
      accepted: true,
    });
  }
  return {
    email: input.email.trim(),
    password: input.password,
    country: input.country.trim().toUpperCase(),
    locale: input.locale,
    age_confirmed: input.ageConfirmed,
    consents,
    app_version: input.appVersion ?? '',
    platform: input.platform ?? '',
  };
}

export function consentRequiredFromResponse(status: number, body: unknown): { show: boolean; missing: string[]; revoked: string[] } {
  if (status !== 428 || !body || typeof body !== 'object') {
    return { show: false, missing: [], revoked: [] };
  }
  const record = body as { code?: string; missing?: string[]; revoked?: string[]; detail?: { code?: string; missing?: string[]; revoked?: string[] } };
  const payload = record.code ? record : record.detail;
  if (!payload || payload.code !== 'consent_required') return { show: false, missing: [], revoked: [] };
  return {
    show: true,
    missing: Array.isArray(payload.missing) ? payload.missing : [],
    revoked: Array.isArray(payload.revoked) ? payload.revoked : [],
  };
}

export function shouldGatePrescriptionScan(aiConsent: boolean): 'allow' | 'explain' {
  return aiConsent ? 'allow' : 'explain';
}

/** Lock-screen default: do not put a medication name in the notification. */
export const DEFAULT_HIDE_MED_NAMES = true;

export function doseNotificationCopy(
  med: { name: string; dose?: string },
  hideNames: boolean = DEFAULT_HIDE_MED_NAMES,
): { title: string; body: string } {
  if (hideNames) {
    return { title: 'Recordatorio', body: 'Es hora de tu dosis' };
  }
  return {
    title: med.name,
    body: med.dose ? `Es hora de tu dosis: ${med.dose}` : 'Es hora de tu dosis',
  };
}

export function emergencyDial(emergencyNumber: string): string {
  const raw = (emergencyNumber || '').trim();
  const digits = raw.replace(/[^\d+]/g, '');
  if (!digits) return '';
  return `tel:${digits}`;
}

export function wipePlan(): { clears: string[] } {
  return { clears: ['token', 'cache', 'queue', 'notifications'] };
}

export interface LimitBounds {
  metric_key: string;
  lower: number | null;
  upper: number | null;
}

/**
 * Color a reading only against limits the person confirmed.
 * Null means there is no confirmed bound to compare, so the screen stays uncolored.
 */
export function outsideConfirmedLimit(
  confirmed: boolean,
  limits: LimitBounds[],
  metricKey: string,
  value: number,
  secondary?: number | null,
): 'inside' | 'outside' | null {
  if (!confirmed) return null;
  const checks: Array<[number | null | undefined, string]> = [[value, metricKey]];
  if (metricKey === 'blood_pressure') checks.push([secondary, 'blood_pressure_diastolic']);
  const flags: boolean[] = [];
  for (const [reading, key] of checks) {
    if (reading == null) continue;
    const row = limits.find((item) => item.metric_key === key);
    if (!row || (row.lower == null && row.upper == null)) continue;
    const above = row.upper != null && reading > row.upper;
    const below = row.lower != null && reading < row.lower;
    flags.push(above || below);
  }
  if (flags.length === 0) return null;
  return flags.some(Boolean) ? 'outside' : 'inside';
}
