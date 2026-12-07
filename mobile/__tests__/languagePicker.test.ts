const mockItems = new Map<string, string>();

jest.mock('expo-secure-store', () => ({
  WHEN_UNLOCKED: 0,
  WHEN_UNLOCKED_THIS_DEVICE_ONLY: 6,
  getItemAsync: jest.fn(async (key: string) => mockItems.get(key) ?? null),
  setItemAsync: jest.fn(async (key: string, value: string) => { mockItems.set(key, value); }),
  deleteItemAsync: jest.fn(async (key: string) => { mockItems.delete(key); }),
}));
// An English phone: the case that showed dad the legal text in English.
jest.mock('expo-localization', () => ({
  getLocales: () => [{ languageCode: 'en' }],
}));

import React from 'react';
// react-test-renderer ships no types in this project.
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { act, create } = require('react-test-renderer');

import * as Store from '../services/secureStore';
import {
  LANG_CONFIRMED_KEY,
  PICKER_OPTIONS,
  PICKER_COPY,
  languagePickerShowsButtons,
  languagePickerVisible,
  legalFlowActive,
  reconsentVisible,
  type PickerInputs,
} from '../services/languagePicker';
import { LanguageProvider, useLang } from '../i18n';
import { en, es } from '../i18n/translations';

const gate = (over: Partial<NonNullable<PickerInputs['gate']>> = {}) => ({
  consentOk: false,
  disclaimerAcknowledged: false,
  limitsConfirmed: false,
  ...over,
});
const base = (over: Partial<PickerInputs> = {}): PickerInputs => ({
  confirmed: false,
  authState: 'authenticated',
  gate: gate(),
  hasProfile: null,
  ...over,
});

beforeEach(() => {
  mockItems.clear();
  Store.__resetForTests();
});

describe('picker options', () => {
  it('lists Español first and primary, English second', () => {
    expect(PICKER_OPTIONS.map((o) => o.code)).toEqual(['es', 'en']);
    expect(PICKER_OPTIONS.map((o) => o.label)).toEqual(['Español', 'English']);
    expect(PICKER_OPTIONS[0].primary).toBe(true);
    expect(PICKER_OPTIONS[1].primary).toBe(false);
  });
  it('title is bilingual with Spanish first', () => {
    expect(PICKER_COPY.title.indexOf('Elige')).toBeLessThan(PICKER_COPY.title.indexOf('Choose'));
  });
});

describe('no legal text before a choice', () => {
  it('covers the re-consent form while nothing is chosen (and while storage is still being read)', () => {
    for (const confirmed of [false, null] as const) {
      const i = base({ confirmed });
      expect(languagePickerVisible(i)).toBe(true);
      expect(reconsentVisible(i)).toBe(false);
    }
    expect(languagePickerShowsButtons(base({ confirmed: false }))).toBe(true);
    expect(languagePickerShowsButtons(base({ confirmed: null }))).toBe(false); // blank cover, no buttons yet
  });
  it('lets the consent form show once a language is chosen', () => {
    const i = base({ confirmed: true });
    expect(languagePickerVisible(i)).toBe(false);
    expect(reconsentVisible(i)).toBe(true);
  });
  it('covers sign-up (consent boxes), disclaimer, limits and onboarding too', () => {
    expect(languagePickerVisible(base({ authState: 'unauthenticated', gate: null }))).toBe(true);
    expect(legalFlowActive({ authState: 'authenticated', gate: gate({ consentOk: true }), hasProfile: null })).toBe(true);
    expect(legalFlowActive({ authState: 'authenticated', gate: gate({ consentOk: true, disclaimerAcknowledged: true }), hasProfile: null })).toBe(true);
    expect(legalFlowActive({ authState: 'authenticated', gate: gate({ consentOk: true, disclaimerAcknowledged: true, limitsConfirmed: true }), hasProfile: false })).toBe(true);
  });
  it('stays out of the way for a fully set-up account and while auth loads', () => {
    const ok = gate({ consentOk: true, disclaimerAcknowledged: true, limitsConfirmed: true });
    expect(languagePickerVisible(base({ gate: ok, hasProfile: true, confirmed: false }))).toBe(false);
    expect(languagePickerVisible(base({ authState: 'loading', gate: null, confirmed: false }))).toBe(false);
  });
});

describe('persistence and provider', () => {
  async function mount() {
    let ctx!: ReturnType<typeof useLang>;
    function Probe() { ctx = useLang(); return null; }
    let r: { unmount: () => void };
    await act(async () => { r = create(React.createElement(LanguageProvider, null, React.createElement(Probe))); });
    return { get: () => ctx, unmount: () => r.unmount() };
  }

  it('fresh install on an English phone: nothing chosen yet, so the picker is needed', async () => {
    const m = await mount();
    expect(m.get().confirmed).toBe(false);
    expect(m.get().lang).toBe('en'); // device language only applies to the bilingual picker, never to legal text
    m.unmount();
  });

  it('choosing Español applies Spanish to the dictionary and persists the choice', async () => {
    const m = await mount();
    await act(async () => { await m.get().confirmLanguage('es'); });
    expect(m.get().lang).toBe('es');
    expect(m.get().t('launch.reconsentTitle')).toBe(es.launch.reconsentTitle);
    expect(m.get().confirmed).toBe(true);
    expect(mockItems.get(LANG_CONFIRMED_KEY)).toBe('1');
    expect(mockItems.get('coazon_lang')).toBe('es');
    m.unmount();
    // Later launch: loaded from storage, picker not asked again.
    const again = await mount();
    expect(again.get().confirmed).toBe(true);
    expect(again.get().lang).toBe('es');
    again.unmount();
  });

  it('choosing English applies English', async () => {
    const m = await mount();
    await act(async () => { await m.get().confirmLanguage('en'); });
    expect(m.get().t('launch.reconsentTitle')).toBe(en.launch.reconsentTitle);
    m.unmount();
  });

  it('the account language never overrides a language chosen on this device', async () => {
    const m = await mount();
    await act(async () => { await m.get().confirmLanguage('es'); });
    await act(async () => { await m.get().applyAccountLanguage('en'); });
    expect(m.get().lang).toBe('es');
    m.unmount();
  });

  it('the account language still applies when nothing was chosen, without counting as a choice', async () => {
    const m = await mount();
    await act(async () => { await m.get().applyAccountLanguage('en'); });
    expect(m.get().lang).toBe('en');
    expect(m.get().confirmed).toBe(false);
    expect(mockItems.has(LANG_CONFIRMED_KEY)).toBe(false);
    m.unmount();
  });

  it('Settings writes the same keys (explicit choice) and can change it later', async () => {
    const m = await mount();
    await act(async () => { await m.get().setChoice('en', { explicit: true }); });
    expect(mockItems.get('coazon_lang')).toBe('en');
    expect(mockItems.get(LANG_CONFIRMED_KEY)).toBe('1');
    await act(async () => { await m.get().setChoice('es', { explicit: true }); });
    expect(m.get().lang).toBe('es');
    expect(mockItems.get('coazon_lang')).toBe('es');
    m.unmount();
  });

  it('a non-explicit setChoice (onboarding sync) does not mark the language as chosen', async () => {
    const m = await mount();
    await act(async () => { await m.get().setChoice('en'); });
    expect(m.get().confirmed).toBe(false);
    m.unmount();
  });

  it('sign-out resets the choice so the next account is asked again', async () => {
    const m = await mount();
    await act(async () => { await m.get().confirmLanguage('es'); });
    await act(async () => { await m.get().resetLanguage(); });
    expect(m.get().confirmed).toBe(false);
    expect(mockItems.has(LANG_CONFIRMED_KEY)).toBe(false);
    expect(mockItems.get('coazon_lang')).toBe('system');
    m.unmount();
  });
});
