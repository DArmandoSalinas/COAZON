/**
 * Public legal / support URLs for App Store Connect and in-app links.
 *
 * Defaults to {API}/legal/*.html so links work in local dev and on Railway
 * without a separate static host (same pattern as ARMATUS).
 */
import { BASE_URL } from '@/services/api';

function legalBase(): string {
  const override = process.env.EXPO_PUBLIC_LEGAL_BASE_URL?.replace(/\/$/, '');
  if (override) return override;
  return `${BASE_URL.replace(/\/$/, '')}/legal`;
}

const base = legalBase();

import { OPERATOR } from './operator';

/** From legal/operator.json via backend/legal_render.py. */
export const PRIVACY_EMAIL: string = OPERATOR.privacyEmail;

export const LegalUrls = {
  /** Required by App Store Connect */
  privacyPolicy:
    process.env.EXPO_PUBLIC_PRIVACY_URL?.trim()
    || `${base}/privacy.html`,
  /** Required by App Store Connect */
  support:
    process.env.EXPO_PUBLIC_SUPPORT_URL?.trim()
    || `${base}/support.html`,
  terms: `${base}/terms.html`,
  healthConsent: `${base}/health-consent.html`,
  ai: `${base}/ai.html`,
  consumerHealth: `${base}/consumer-health-data.html`,
  aviso: `${base}/aviso-privacidad.html`,
  deleteAccount: `${base}/delete-account.html`,
  shareConsent: `${base}/share-consent.html`,
};
