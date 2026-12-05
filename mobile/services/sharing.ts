/** Pure helpers for family sharing (tested). */
import type { ShareScope } from './api';

export const SHARE_SCOPES: ShareScope[] = ['adherence', 'readings', 'alerts'];

export function toggleScope(current: ShareScope[], key: ShareScope): ShareScope[] {
  const next = current.includes(key) ? current.filter((k) => k !== key) : [...current, key];
  return SHARE_SCOPES.filter((k) => next.includes(k));
}

/** True when the new set adds something: the server then asks for a fresh consent. */
export function widensScopes(before: ShareScope[], after: ShareScope[]): boolean {
  return after.some((s) => !before.includes(s));
}

/** Keep only code characters; group as ABCD-EFGH while typing. */
export function formatInviteCode(raw: string): string {
  const clean = raw.toUpperCase().replace(/[^ABCDEFGHJKMNPQRSTUVWXYZ23456789]/g, '').slice(0, 8);
  return clean.length > 4 ? `${clean.slice(0, 4)}-${clean.slice(4)}` : clean;
}

export function isCompleteCode(raw: string): boolean {
  return formatInviteCode(raw).replace('-', '').length === 8;
}

/** Code from a coazon://share?code=... link or pasted text. */
export function codeFromLink(url: string | null | undefined): string | null {
  if (!url) return null;
  const m = /[?&]code=([^&#]+)/i.exec(url);
  const code = formatInviteCode(decodeURIComponent(m ? m[1] : ''));
  return code.replace('-', '').length === 8 ? code : null;
}

/** Hours (rounded up) left on an invite; 0 when expired. */
export function hoursLeft(expiresAtIso: string, now: Date = new Date()): number {
  const ms = new Date(expiresAtIso).getTime() - now.getTime();
  return ms <= 0 ? 0 : Math.ceil(ms / 3_600_000);
}
