/**
 * Countries the sign-up screen can offer. v1 launch scope: Mexico and the
 * United States only (EU/EEA/UK out of scope). Availability still comes from
 * GET /regions/{cc}, which enforces the same scope on the server.
 */

export interface CountryOption {
  code: string;
  es: string;
  en: string;
}

export const COUNTRIES: CountryOption[] = [
  { code: 'MX', es: 'México', en: 'Mexico' },
  { code: 'US', es: 'Estados Unidos', en: 'United States' },
];
