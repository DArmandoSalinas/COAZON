/**
 * First-launch language picker for the legal flow.
 *
 * Terms, disclosures and consent boxes must never render before the person has
 * chosen a language. The choice is stored under its own device-only key, apart
 * from `coazon_lang`, because `coazon_lang` is also written by sign-in (account
 * language) and would otherwise look like a choice nobody made.
 *
 * No React or native imports besides the secure-store wrapper, so jest can run it.
 */
import * as SecureStore from '@/services/secureStore';

export const LANG_CONFIRMED_KEY = 'coazon_lang_confirmed';

export type PickerLang = 'es' | 'en';

/** Spanish first: it is the primary audience and the default option. */
export const PICKER_OPTIONS: ReadonlyArray<{ code: PickerLang; label: string; primary: boolean }> = [
  { code: 'es', label: 'Español', primary: true },
  { code: 'en', label: 'English', primary: false },
];

/** Shown in both languages on purpose: it appears before any choice exists. */
export const PICKER_COPY = {
  title: 'Elige tu idioma / Choose your language',
  note: 'Puedes cambiarlo después en Más > Idioma. / You can change it later in More > Language.',
};

export async function readLangConfirmed(): Promise<boolean> {
  try {
    return (await SecureStore.getItemAsync(LANG_CONFIRMED_KEY)) === '1';
  } catch {
    return false;
  }
}

export async function writeLangConfirmed(): Promise<void> {
  try { await SecureStore.setItemAsync(LANG_CONFIRMED_KEY, '1'); } catch { /* asked again next launch */ }
}

export async function clearLangConfirmed(): Promise<void> {
  try { await SecureStore.deleteItemAsync(LANG_CONFIRMED_KEY); } catch { /* ignore */ }
}

export interface PickerInputs {
  /** true = chosen, false = never chosen, null = still reading storage. */
  confirmed: boolean | null;
  authState: 'loading' | 'authenticated' | 'unauthenticated';
  gate: { consentOk: boolean; disclaimerAcknowledged: boolean; limitsConfirmed: boolean } | null;
  hasProfile: boolean | null;
}

/** True while any screen that shows terms, disclosures or consents could appear. */
export function legalFlowActive(i: Omit<PickerInputs, 'confirmed'>): boolean {
  if (i.authState === 'unauthenticated') return true; // sign-up shows the consent boxes
  if (i.authState !== 'authenticated' || !i.gate) return false;
  if (!i.gate.consentOk || !i.gate.disclaimerAcknowledged || !i.gate.limitsConfirmed) return true;
  return i.hasProfile === false; // onboarding
}

/** The picker (or the blank cover while storage is read) must sit above the flow. */
export function languagePickerVisible(i: PickerInputs): boolean {
  if (i.confirmed === true) return false;
  return legalFlowActive(i);
}

/** Buttons only show once we know nothing was chosen; until then the cover is blank. */
export function languagePickerShowsButtons(i: PickerInputs): boolean {
  return i.confirmed === false && languagePickerVisible(i);
}

/** The re-consent form (terms, health consent, AI) only mounts after the picker is out of the way. */
export function reconsentVisible(i: PickerInputs): boolean {
  return !!i.gate && !i.gate.consentOk && !languagePickerVisible(i);
}
