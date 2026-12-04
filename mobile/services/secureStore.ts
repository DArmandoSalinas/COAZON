/**
 * Device-only wrapper around expo-secure-store.
 *
 * Every value is written with WHEN_UNLOCKED_THIS_DEVICE_ONLY, so on iOS the
 * Keychain item is readable only while the phone is unlocked and is never
 * restored onto another phone from a backup. (expo-secure-store never marks
 * items as iCloud-Keychain synchronizable.) On Android the option is ignored;
 * values stay in the Android Keystore-backed store as before.
 *
 * iOS keeps an item's accessibility when only its value is updated, so writes
 * delete the old item first, and a one-time migration re-writes values saved
 * by earlier builds with the default (backup-restorable) WHEN_UNLOCKED class.
 */
import * as SecureStore from 'expo-secure-store';

export const DEVICE_ONLY: SecureStore.SecureStoreOptions = {
  keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
};

/** Keys written by earlier builds that need the one-time migration. */
export const MIGRATED_KEYS = [
  'coazon_jwt',
  'coazon_lang',
  'coazon.notif.measure',
  'coazon.treatmentReminders',
  'coazon.notif.hideMedNames',
] as const;

const MIGRATION_FLAG = 'coazon.kc.deviceOnly.v1';

let _ready: Promise<void> | null = null;

async function writeDeviceOnly(key: string, value: string): Promise<void> {
  try { await SecureStore.deleteItemAsync(key); } catch { /* nothing to delete */ }
  await SecureStore.setItemAsync(key, value, DEVICE_ONLY);
}

async function migrate(): Promise<void> {
  try {
    if (await SecureStore.getItemAsync(MIGRATION_FLAG)) return;
    for (const key of MIGRATED_KEYS) {
      try {
        const value = await SecureStore.getItemAsync(key);
        if (value != null) await writeDeviceOnly(key, value);
      } catch {
        /* keep going: a failed key keeps its old value and class */
      }
    }
    await writeDeviceOnly(MIGRATION_FLAG, '1');
  } catch {
    /* Keychain unavailable (e.g. before first unlock): retry next launch */
    _ready = null;
  }
}

/** Runs the migration once per app launch, before the first read or write. */
export function ensureMigrated(): Promise<void> {
  if (!_ready) _ready = migrate();
  return _ready;
}

export async function getItemAsync(key: string): Promise<string | null> {
  await ensureMigrated();
  return SecureStore.getItemAsync(key, DEVICE_ONLY);
}

export async function setItemAsync(key: string, value: string): Promise<void> {
  await ensureMigrated();
  await writeDeviceOnly(key, value);
}

export async function deleteItemAsync(key: string): Promise<void> {
  await ensureMigrated();
  await SecureStore.deleteItemAsync(key, DEVICE_ONLY);
}

/** Test hook. */
export function __resetForTests(): void {
  _ready = null;
}
