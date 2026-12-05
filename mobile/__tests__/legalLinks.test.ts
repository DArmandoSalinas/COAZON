import { legalLinkKeys } from '../services/legalLinks';

describe('legalLinkKeys', () => {
  it('lists the Mexican notice for Mexican accounts only', () => {
    expect(legalLinkKeys('MX')).toContain('aviso');
    expect(legalLinkKeys('mx')).toContain('aviso');
    expect(legalLinkKeys('US')).not.toContain('aviso');
    expect(legalLinkKeys('ES')).not.toContain('aviso');
  });

  it('keeps the Mexican notice when the country is unknown', () => {
    expect(legalLinkKeys(null)).toContain('aviso');
    expect(legalLinkKeys(undefined)).toContain('aviso');
  });

  it('lists the US consumer-health policy for US accounts only', () => {
    expect(legalLinkKeys('US')).toContain('consumerHealth');
    expect(legalLinkKeys('MX')).not.toContain('consumerHealth');
    expect(legalLinkKeys(null)).not.toContain('consumerHealth');
  });

  it('always lists the core documents, support, and web deletion', () => {
    for (const cc of ['MX', 'US', 'CA', null]) {
      const keys = legalLinkKeys(cc);
      for (const k of ['privacy', 'terms', 'healthConsent', 'ai', 'support', 'deleteAccount'] as const) {
        expect(keys).toContain(k);
      }
    }
  });
});
