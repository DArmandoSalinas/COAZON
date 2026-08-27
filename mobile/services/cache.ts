/**
 * Last-known-good response cache (offline resilience).
 *
 * Successful GET responses are stored in AsyncStorage so screens can render
 * instantly with stale data and survive being offline. AsyncStorage (not
 * SecureStore) is deliberate: payloads are large JSON lists and iOS encrypts
 * app storage at rest. The session token itself is kept in memory only (see
 * api.ts) so killing the app forces a fresh login.
 *
 * Keys are the exact API path (e.g. "/medications?include_archived=false"),
 * namespaced under a prefix so sign-out can wipe everything in one sweep.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';

const PREFIX = 'coazon.cache:';

export async function cacheSet(path: string, value: unknown): Promise<void> {
  try {
    await AsyncStorage.setItem(PREFIX + path, JSON.stringify({ v: value, at: Date.now() }));
  } catch { /* cache is best-effort */ }
}

export async function cacheGet<T>(path: string): Promise<T | null> {
  try {
    const raw = await AsyncStorage.getItem(PREFIX + path);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { v: T };
    return parsed.v ?? null;
  } catch {
    return null;
  }
}

/** Wipe all cached responses (called on sign-out — next user must not see them). */
export async function cacheClearAll(): Promise<void> {
  try {
    const keys = await AsyncStorage.getAllKeys();
    const ours = keys.filter((k) => k.startsWith(PREFIX));
    if (ours.length) await AsyncStorage.multiRemove(ours);
  } catch { /* ignore */ }
}
