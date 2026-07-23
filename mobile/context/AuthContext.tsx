/**
 * Auth state for COAZON.
 *
 * Holds the session token in SecureStore and exposes a simple state machine:
 *   'loading' -> ('authenticated' | 'unauthenticated')
 *
 * Registers a 401 handler with the API client so an expired/invalid token
 * triggers exactly one sign-out.
 */
import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import {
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

  useEffect(() => {
    (async () => {
      try {
        const token = await getToken();
        setState(token ? 'authenticated' : 'unauthenticated');
      } catch {
        setState('unauthenticated');
      }
    })();
  }, []);

  const signOut = useCallback(async () => {
    await deleteToken();
    identifyUser(null);
    // Lazy-load notifications so a native module glitch cannot crash cold start.
    try {
      const { cancelAllReminders } = await import('@/services/notifications');
      await cancelAllReminders();
    } catch { /* ignore */ }
    setState('unauthenticated');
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
