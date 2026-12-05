/**
 * Which legal documents the Privacy center lists for an account.
 *
 * Country-specific notices only show where they apply: the US consumer-health
 * policy for US accounts, the Mexican "Aviso de privacidad" for Mexican
 * accounts. When the country is not known yet, the Mexican notice stays listed
 * (Mexico is the operator's home market), so nobody loses access to it.
 */
export type LegalLinkKey =
  | 'privacy'
  | 'terms'
  | 'healthConsent'
  | 'ai'
  | 'consumerHealth'
  | 'aviso'
  | 'support'
  | 'deleteAccount';

export function legalLinkKeys(country: string | null | undefined): LegalLinkKey[] {
  const cc = (country ?? '').trim().toUpperCase();
  const keys: LegalLinkKey[] = ['privacy', 'terms', 'healthConsent', 'ai'];
  if (cc === 'US') keys.push('consumerHealth');
  if (cc === 'MX' || cc === '') keys.push('aviso');
  keys.push('support', 'deleteAccount');
  return keys;
}
