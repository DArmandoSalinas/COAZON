/**
 * Auth state for COAZON.
 *
 * Holds the session token in memory (see api.ts) and exposes a simple state
 * machine:
 *   'loading' -> ('authenticated' | 'unauthenticated')
 *
 * Because the token is not persisted, a cold start (app killed from the app
 * switcher) has no token and lands on login. Backgrounding keeps the process
 * alive, so the in-memory token survives and the user stays signed in.
 *
 * When a token is present it is validated with GET /auth/me:
 *   - 200 → authenticated
 *   - 401 → clear token, unauthenticated
 *   - network error → keep token, stay authenticated (offline)
 *
 * Registers a 401 handler with the API client so an expired/invalid token
 * later triggers exactly one sign-out.
 */
import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import {
  ApiError,
  deleteToken,
  getMe,
  getToken,
  login as apiLogin,
  register as apiRegister,
  saveToken,
  setUnauthorizedHandler,
} from '@/services/api';
import { identifyUser } from '@/services/observability';

type AuthState = 'loading' | 'authenticated' | 'unauthenticated';

interface AuthCtx {
  state: AuthState;
  signIn: (email: string, password: string) => Promise<void>;
  signUp: (email: string, password: string) => Promise<void>;
  signOut: () => Promise<void>;
}

const Ctx = createContext<AuthCtx | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState<AuthState>('loading');

  const signOut = useCallback(async () => {
    await deleteToken();
    identifyUser(null);
    // Lazy-load so a native/module glitch cannot crash cold start.
    try {
      const { cancelAllReminders } = await import('@/services/notifications');
      await cancelAllReminders();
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
    setState('unauthenticated');
  }, []);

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
    setUnauthorizedHandler(() => { void signOut(); });
    return () => setUnauthorizedHandler(null);
  }, [signOut]);

  const value = useMemo<AuthCtx>(() => ({
    state,
    signIn: async (email, password) => {
      const res = await apiLogin(email, password);
      await saveToken(res.access_token);
      setState('authenticated');
      getMe().then((me) => identifyUser(String(me.id))).catch(() => {});
    },
    signUp: async (email, password) => {
      const res = await apiRegister(email, password);
      await saveToken(res.access_token);
      setState('authenticated');
      getMe().then((me) => identifyUser(String(me.id))).catch(() => {});
    },
    signOut,
  }), [state, signOut]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAuth(): AuthCtx {
  const v = useContext(Ctx);
  if (!v) throw new Error('useAuth must be used within AuthProvider');
  return v;
}
