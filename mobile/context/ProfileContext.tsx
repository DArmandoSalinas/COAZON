/**
 * Tracks whether the patient profile exists, driving onboarding vs. app routing.
 *
 * `hasProfile === null` means "not yet resolved" — the route guard fetches
 * /profile once authenticated and sets true (found) / false (404). This mirrors
 * ARMATUS's minimal-flag pattern: the context drives routing only; screens
 * fetch the full profile themselves.
 */
import React, { createContext, useContext, useMemo, useState } from 'react';

interface ProfileCtx {
  hasProfile: boolean | null;
  setHasProfile: (v: boolean | null) => void;
}

const Ctx = createContext<ProfileCtx | null>(null);

export function ProfileProvider({ children }: { children: React.ReactNode }) {
  const [hasProfile, setHasProfile] = useState<boolean | null>(null);
  const value = useMemo(() => ({ hasProfile, setHasProfile }), [hasProfile]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useProfile(): ProfileCtx {
  const v = useContext(Ctx);
  if (!v) throw new Error('useProfile must be used within ProfileProvider');
  return v;
}
