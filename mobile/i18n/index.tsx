/**
 * Tiny i18n layer for COAZON.
 *
 * Public API:
 *   - <LanguageProvider> at the app root
 *   - useLang() returns { lang, choice, setChoice, t }
 *   - t('tabs.today')                 -> 'Hoy'
 *   - t('emergency.warningSignsTitle')
 *
 * Persists the user's choice in SecureStore. If the user has never chosen a
 * language we fall back to the device locale, then to Spanish (primary audience).
 */
import React, { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { getLocales } from 'expo-localization';
import * as SecureStore from '@/services/secureStore';
import { en, es, type TranslationKeys } from './translations';

const STORE_KEY = 'coazon_lang';

export type LangCode = 'en' | 'es';
export type LangChoice = LangCode | 'system';

const DICTS: Record<LangCode, TranslationKeys> = { en, es };

function detectSystemLang(): LangCode {
  const locales = getLocales();
  const code = locales?.[0]?.languageCode?.toLowerCase();
  // Default to Spanish unless the device is explicitly English.
  return code === 'en' ? 'en' : 'es';
}

function resolve(choice: LangChoice): LangCode {
  return choice === 'system' ? detectSystemLang() : choice;
}

/** Account language from /auth/me or preferences. Null means keep the current choice. */
export function langFromAccount(value: string | null | undefined): LangCode | null {
  return value === 'en' || value === 'es' ? value : null;
}


function lookup(dict: TranslationKeys, path: string): string {
  const parts = path.split('.');
  let cur: any = dict;
  for (const p of parts) {
    if (cur == null) return path;
    cur = cur[p];
  }
  if (typeof cur === 'string') return cur;
  // Fall back to English if a key is missing in the active dict.
  let fb: any = en;
  for (const p of parts) {
    if (fb == null) return path;
    fb = fb[p];
  }
  return typeof fb === 'string' ? fb : path;
}

function format(s: string, vars?: Record<string, string | number>): string {
  if (!vars) return s;
  return s.replace(/\{(\w+)\}/g, (_, k) => (vars[k] !== undefined ? String(vars[k]) : `{${k}}`));
}

interface LanguageCtx {
  /** The locale actually being rendered (always 'en' or 'es'). */
  lang: LangCode;
  /** The user's stored preference, including 'system'. */
  choice: LangChoice;
  setChoice: (next: LangChoice) => Promise<void>;
  t: (key: string, vars?: Record<string, string | number>) => string;
}

const Ctx = createContext<LanguageCtx | null>(null);

export function LanguageProvider({ children }: { children: React.ReactNode }) {
  const [choice, setChoiceState] = useState<LangChoice>('system');
  // If sign-in already applied the account language, do not let a slower
  // SecureStore read overwrite it with the previous session's choice.
  const choiceSetByCaller = useRef(false);

  useEffect(() => {
    (async () => {
      try {
        const saved = (await SecureStore.getItemAsync(STORE_KEY)) as LangChoice | null;
        if (choiceSetByCaller.current) return;
        if (saved === 'en' || saved === 'es' || saved === 'system') {
          setChoiceState(saved);
        }
      } catch {}
    })();
  }, []);

  const lang = useMemo(() => resolve(choice), [choice]);

  const value = useMemo<LanguageCtx>(() => ({
    lang,
    choice,
    setChoice: async (next) => {
      choiceSetByCaller.current = true;
      setChoiceState(next);
      try { await SecureStore.setItemAsync(STORE_KEY, next); } catch {}
    },
    t: (key, vars) => format(lookup(DICTS[lang], key), vars),
  }), [lang, choice]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useLang(): LanguageCtx {
  const v = useContext(Ctx);
  if (!v) {
    return {
      lang: 'es',
      choice: 'system',
      setChoice: async () => {},
      t: (k, vars) => format(lookup(es, k), vars),
    };
  }
  return v;
}

/** Stand-alone t() for callers outside the React tree (rare). */
export function tStatic(lang: LangCode, key: string, vars?: Record<string, string | number>) {
  return format(lookup(DICTS[lang], key), vars);
}
