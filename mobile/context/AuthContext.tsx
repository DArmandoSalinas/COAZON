/**
 * Auth state for COAZON.
 *
 * Holds the session token in memory (see api.ts) and exposes a simple state
 * machine:
 *   'loading' -> ('authenticated' | 'unauthenticated')
 *
 * The session token is stored in expo-secure-store and cleared on sign-out
 * and account deletion, along with the health cache and offline queue.
 *
 * When a token is present it is validated with GET /auth/me:
 *   - 200 → authenticated
 *   - 401 → (after one refresh attempt in api.ts) clear tokens, unauthenticated
 *   - network error → keep token, stay authenticated (offline)
 *
 * Registers a 401 handler with the API client so an expired/invalid token
 * later triggers exactly one sign-out.
 */
import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { langFromAccount, useLang } from '@/i18n';
import {
  ApiError,
  deleteAccount as apiDeleteAccount,
  deleteToken,
  getMe,
  getToken,
  login as apiLogin,
  logoutRemote,
  register as apiRegister,
  saveToken,
  setConsentRequiredHandler,
  setUnauthorizedHandler,
  type Me,
} from '@/services/api';
import { identifyUser } from '@/services/observability';

type AuthState = 'loading' | 'authenticated' | 'unauthenticated';

export interface ConsentGate {
  consentOk: boolean;
  missing: string[];
  revoked: string[];
  disclaimerAcknowledged: boolean;
  limitsConfirmed: boolean;
  country: string | null;
  hideMedNames: boolean;
}

interface AuthCtx {
  state: AuthState;
  gate: ConsentGate | null;
  signIn: (email: string, password: string) => Promise<void>;
  signUp: (body: Record<string, unknown>) => Promise<void>;
  signOut: () => Promise<void>;
  /** Delete the server account, then wipe token, cache, queue, reminders, and local prefs. Throws ApiError on a wrong password and stays signed in. */
  deleteAccountAndWipe: (password: string) => Promise<void>;
  refreshGate: () => Promise<void>;
  noteConsentRequired: (missing: string[], revoked: string[]) => void;
}

function gateFromMe(me: Me): ConsentGate {
  const missing = me.consent?.missing ?? [];
  const revoked = me.consent?.revoked ?? [];
  return {
    consentOk: me.consent ? me.consent.ok : missing.length === 0,
    missing,
    revoked,
    disclaimerAcknowledged: !!me.disclaimer_acknowledged,
    limitsConfirmed: !!me.limits_confirmed,
    country: me.country ?? null,
    hideMedNames: me.hide_med_names !== false,
  };
}

const Ctx = createContext<AuthCtx | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const { applyAccountLanguage, resetLanguage } = useLang();
  const [state, setState] = useState<AuthState>('loading');
  const [gate, setGate] = useState<ConsentGate | null>(null);

  const applyAccountLang = useCallback(async (language?: string | null) => {
    const next = langFromAccount(language);
    if (next) await applyAccountLanguage(next);
  }, [applyAccountLanguage]);

  const refreshGate = useCallback(async () => {
    const me = await getMe();
    identifyUser(String(me.id));
    setGate(gateFromMe(me));
    await applyAccountLang(me.language);
  }, [applyAccountLang]);

  const noteConsentRequired = useCallback((missing: string[], revoked: string[]) => {
    setGate((prev) => ({
      consentOk: false,
      missing,
      revoked,
      disclaimerAcknowledged: prev?.disclaimerAcknowledged ?? false,
      limitsConfirmed: prev?.limitsConfirmed ?? false,
      country: prev?.country ?? null,
      hideMedNames: prev?.hideMedNames ?? true,
    }));
  }, []);

  const signOut = useCallback(async (opts?: { remote?: boolean }) => {
    // Revoke the server session first (needs the token), then forget it.
    if (opts?.remote !== false) await logoutRemote();
    await deleteToken();
    identifyUser(null);
    // Lazy-load so a native/module glitch cannot crash cold start.
    try {
      const { cancelAllReminders } = await import('@/services/notifications');
      await cancelAllReminders();
    } catch { /* ignore */ }
    try {
      const { clearReviewState } = await import('@/services/reviewPrompt');
      await clearReviewState();
    } catch { /* ignore */ }
    // Wipe cached health data + offline queue so the next account sees nothing.
    try {
      const { cacheClearAll } = await import('@/services/cache');
      await cacheClearAll();
    } catch { /* ignore */ }
    try {
      const { clearDoseEventQueue } = await import('@/services/offlineQueue');
      await clearDoseEventQueue();
    } catch { /* ignore */ }
    await resetLanguage();
    setGate(null);
    setState('unauthenticated');
  }, [resetLanguage]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const token = await getToken();
        if (!token) {
          if (!cancelled) setState('unauthenticated');
          return;
        }
        try {
          const me = await getMe();
          if (cancelled) return;
          identifyUser(String(me.id));
          setGate(gateFromMe(me));
          await applyAccountLang(me.language);
          setState('authenticated');
        } catch (e) {
          if (cancelled) return;
          // Invalid / expired token — force a clean sign-out.
          if (e instanceof ApiError && e.status === 401) {
            await deleteToken();
            identifyUser(null);
            setState('unauthenticated');
            return;
          }
          // Offline or transient network: keep the session so the app can use cache.
          setState('authenticated');
        }
      } catch {
        if (!cancelled) setState('unauthenticated');
      }
    })();
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    // The server already ended the session; no remote logout call.
    setUnauthorizedHandler(() => { void signOut({ remote: false }); });
    setConsentRequiredHandler((payload) => {
      noteConsentRequired(payload.missing ?? [], payload.revoked ?? []);
    });
    return () => {
      setUnauthorizedHandler(null);
      setConsentRequiredHandler(null);
    };
  }, [signOut, noteConsentRequired]);

  const value = useMemo<AuthCtx>(() => ({
    state,
    gate,
    signIn: async (email, password) => {
      const res = await apiLogin(email, password);
      await saveToken(res.access_token, res.refresh_token ?? '');
      setState('authenticated');
      await refreshGate().catch(() => {});
    },
    signUp: async (body) => {
      const res = await apiRegister(body);
      await saveToken(res.access_token, res.refresh_token ?? '');
      setState('authenticated');
      await refreshGate().catch(() => {});
    },
    signOut: () => signOut(),
    deleteAccountAndWipe: async (password) => {
      await apiDeleteAccount(password);
      try {
        const { clearLocalReminderPrefs } = await import('@/services/notifications');
        await clearLocalReminderPrefs();
      } catch { /* ignore */ }
      // The account and its sessions are gone on the server.
      await signOut({ remote: false });
    },
    refreshGate,
    noteConsentRequired,
  }), [state, gate, signOut, refreshGate, noteConsentRequired]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAuth(): AuthCtx {
  const v = useContext(Ctx);
  if (!v) throw new Error('useAuth must be used within AuthProvider');
  return v;
}
