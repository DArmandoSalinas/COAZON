/** Countries the sign-up screen can offer. Availability comes from GET /regions/{cc}. */

export interface CountryOption {
  code: string;
  es: string;
  en: string;
}

export const COUNTRIES: CountryOption[] = [
  { code: 'MX', es: 'México', en: 'Mexico' },
  { code: 'US', es: 'Estados Unidos', en: 'United States' },
  { code: 'CA', es: 'Canadá', en: 'Canada' },
  { code: 'BR', es: 'Brasil', en: 'Brazil' },
  { code: 'AR', es: 'Argentina', en: 'Argentina' },
  { code: 'CO', es: 'Colombia', en: 'Colombia' },
  { code: 'CL', es: 'Chile', en: 'Chile' },
  { code: 'PE', es: 'Perú', en: 'Peru' },
  { code: 'UY', es: 'Uruguay', en: 'Uruguay' },
  { code: 'ES', es: 'España', en: 'Spain' },
  { code: 'DE', es: 'Alemania', en: 'Germany' },
  { code: 'FR', es: 'Francia', en: 'France' },
  { code: 'GB', es: 'Reino Unido', en: 'United Kingdom' },
];
