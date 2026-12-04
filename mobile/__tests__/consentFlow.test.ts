import { en, es } from '../i18n/translations';
import { findBannedInTree } from '../services/claimsScan';
import {
  buildRegisterPayload,
  consentRequiredFromResponse,
  DEFAULT_HIDE_MED_NAMES,
  doseNotificationCopy,
  emergencyDial,
  showsConsumerHealthBox,
  shouldGatePrescriptionScan,
  signupCanSubmit,
  wipePlan,
} from '../services/consentFlow';

describe('sign-up consents', () => {
  const base = {
    country: 'MX',
    regionEnabled: true,
    terms: true,
    health: true,
    age: true,
    consumerHealth: false,
    consumerHealthRequired: false,
  };

  test('stays disabled until the required boxes are checked', () => {
    expect(signupCanSubmit({ ...base, terms: false })).toBe(false);
    expect(signupCanSubmit({ ...base, health: false })).toBe(false);
    expect(signupCanSubmit({ ...base, age: false })).toBe(false);
    expect(signupCanSubmit(base)).toBe(true);
  });

  test('the US checkbox is required only for the US', () => {
    expect(showsConsumerHealthBox('US')).toBe(true);
    expect(showsConsumerHealthBox('MX')).toBe(false);
    expect(signupCanSubmit({ ...base, country: 'US', consumerHealthRequired: true, consumerHealth: false })).toBe(false);
    expect(signupCanSubmit({ ...base, country: 'US', consumerHealthRequired: true, consumerHealth: true })).toBe(true);
  });

  test('the payload carries versions and country', () => {
    const body = buildRegisterPayload({
      email: 'a@b.com',
      password: 'password123',
      country: 'us',
      locale: 'en',
      ageConfirmed: true,
      terms: true,
      health: true,
      consumerHealth: true,
      ai: false,
      versions: { privacy_policy: '2026-12-04', terms: '2026-12-04', health_data_consent: '2026-12-04', consumer_health_policy: '2026-12-04' },
    }) as { country: string; consents: Array<{ doc_type: string; doc_version: string }> };
    expect(body.country).toBe('US');
    expect(body.consents.find((c) => c.doc_type === 'privacy_policy')?.doc_version).toBe('2026-12-04');
    expect(body.consents.some((c) => c.doc_type === 'consumer_health_policy')).toBe(true);
    expect(body.consents.some((c) => c.doc_type === 'ai_processing')).toBe(false);
  });

  test('a 428 response opens the re-consent modal', () => {
    const gate = consentRequiredFromResponse(428, { code: 'consent_required', missing: ['terms'], revoked: [] });
    expect(gate.show).toBe(true);
    expect(gate.missing).toEqual(['terms']);
    expect(consentRequiredFromResponse(200, {}).show).toBe(false);
  });
});

describe('privacy behaviors', () => {
  test('the scan path is gated without AI consent', () => {
    expect(shouldGatePrescriptionScan(false)).toBe('explain');
    expect(shouldGatePrescriptionScan(true)).toBe('allow');
  });

  test('notification text hides medication names by default', () => {
    expect(DEFAULT_HIDE_MED_NAMES).toBe(true);
    const copy = doseNotificationCopy({ name: 'Losartán', dose: '50 mg' });
    expect(copy.title).not.toContain('Losartán');
    expect(copy.body).not.toContain('Losartán');
    expect(copy.body).not.toContain('50 mg');
  });

  test('logout and deletion clear token, cache, queue, and notifications', () => {
    expect(wipePlan().clears).toEqual(['token', 'cache', 'queue', 'notifications']);
  });

  test('the region emergency number is used', () => {
    expect(emergencyDial('192')).toBe('tel:192');
    expect(emergencyDial('local emergency number')).toBe('');
    expect(emergencyDial('911')).toBe('tel:911');
  });
});

describe('claims policy', () => {
  test('translations stay inside the allowed framing', () => {
    expect(findBannedInTree(es)).toEqual([]);
    expect(findBannedInTree(en)).toEqual([]);
  });
});
