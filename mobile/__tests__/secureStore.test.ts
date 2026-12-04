const mockItems = new Map<string, { value: string; accessible?: number }>();

jest.mock('expo-secure-store', () => ({
  WHEN_UNLOCKED: 0,
  WHEN_UNLOCKED_THIS_DEVICE_ONLY: 6,
  getItemAsync: jest.fn(async (key: string) => mockItems.get(key)?.value ?? null),
  setItemAsync: jest.fn(async (key: string, value: string, opts?: { keychainAccessible?: number }) => {
    // Like iOS: updating an existing item keeps its old accessibility class.
    const prev = mockItems.get(key);
    mockItems.set(key, { value, accessible: prev ? prev.accessible : opts?.keychainAccessible });
  }),
  deleteItemAsync: jest.fn(async (key: string) => { mockItems.delete(key); }),
}));

import * as Store from '../services/secureStore';

beforeEach(() => {
  mockItems.clear();
  Store.__resetForTests();
});

it('migrates values saved by older builds to device-only', async () => {
  mockItems.set('coazon_jwt', { value: 'tok', accessible: 0 });
  mockItems.set('coazon_lang', { value: 'en', accessible: 0 });
  expect(await Store.getItemAsync('coazon_jwt')).toBe('tok');
  expect(mockItems.get('coazon_jwt')).toEqual({ value: 'tok', accessible: 6 });
  expect(mockItems.get('coazon_lang')).toEqual({ value: 'en', accessible: 6 });
  expect(mockItems.get('coazon.kc.deviceOnly.v1')?.value).toBe('1');
});

it('runs the migration only once', async () => {
  await Store.getItemAsync('coazon_jwt');
  mockItems.set('coazon_jwt', { value: 'old', accessible: 0 });
  Store.__resetForTests();
  await Store.getItemAsync('coazon_jwt');
  expect(mockItems.get('coazon_jwt')?.accessible).toBe(0);
});

it('writes replace the item so the device-only class always applies', async () => {
  await Store.getItemAsync('x');
  mockItems.set('coazon_jwt', { value: 'a', accessible: 0 });
  await Store.setItemAsync('coazon_jwt', 'b');
  expect(mockItems.get('coazon_jwt')).toEqual({ value: 'b', accessible: 6 });
});
