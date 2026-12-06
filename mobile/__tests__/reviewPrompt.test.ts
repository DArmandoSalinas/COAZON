const mockItems = new Map<string, string>();
const mockRequest = jest.fn(async () => undefined);
const mockAvailable = jest.fn(async () => true);

jest.mock('expo-secure-store', () => ({
  WHEN_UNLOCKED: 0,
  WHEN_UNLOCKED_THIS_DEVICE_ONLY: 6,
  getItemAsync: jest.fn(async (key: string) => mockItems.get(key) ?? null),
  setItemAsync: jest.fn(async (key: string, value: string) => { mockItems.set(key, value); }),
  deleteItemAsync: jest.fn(async (key: string) => { mockItems.delete(key); }),
}));
jest.mock('expo-store-review', () => ({ isAvailableAsync: () => mockAvailable(), requestReview: () => mockRequest() }));
jest.mock('expo-constants', () => ({ __esModule: true, default: { expoConfig: { version: '1.1.0' } } }));

import * as Store from '../services/secureStore';
import {
  EMPTY_STATE,
  REVIEW_KEY,
  clearReviewState,
  noteRecordSaved,
  noteReminderSaved,
  shouldAskForReview,
  withDay,
} from '../services/reviewPrompt';

const day = (n: number) => new Date(2027, 0, n, 10, 0, 0);

beforeEach(() => {
  mockItems.clear();
  mockRequest.mockClear();
  mockAvailable.mockReset();
  mockAvailable.mockImplementation(async () => true);
  Store.__resetForTests();
});

describe('shouldAskForReview', () => {
  const ready = { ...EMPTY_STATE, hasReminder: true, days: ['2027-01-01', '2027-01-02', '2027-01-03'] };

  it('needs a reminder and three distinct days', () => {
    expect(shouldAskForReview(ready, { now: day(3), appVersion: '1.1.0' })).toBe(true);
    expect(shouldAskForReview({ ...ready, hasReminder: false }, { now: day(3), appVersion: '1.1.0' })).toBe(false);
    expect(shouldAskForReview({ ...ready, days: ['2027-01-01', '2027-01-02'] }, { now: day(3), appVersion: '1.1.0' })).toBe(false);
  });

  it('asks once per version and waits 120 days between asks', () => {
    expect(shouldAskForReview({ ...ready, askedVersions: ['1.1.0'] }, { now: day(3), appVersion: '1.1.0' })).toBe(false);
    const lastAskedAt = day(1).getTime();
    expect(shouldAskForReview({ ...ready, lastAskedAt }, { now: day(30), appVersion: '1.2.0' })).toBe(false);
    expect(shouldAskForReview({ ...ready, lastAskedAt }, { now: new Date(2027, 4, 2), appVersion: '1.2.0' })).toBe(true);
  });

  it('counts a day once', () => {
    const s = withDay(withDay(EMPTY_STATE, day(1)), new Date(2027, 0, 1, 22));
    expect(s.days).toEqual(['2027-01-01']);
  });
});

describe('noteRecordSaved', () => {
  it('requests a review on the third day after a reminder exists, then not again this version', async () => {
    await noteReminderSaved();
    expect(await noteRecordSaved(day(1))).toBe(false);
    expect(await noteRecordSaved(day(2))).toBe(false);
    expect(await noteRecordSaved(day(3))).toBe(true);
    expect(mockRequest).toHaveBeenCalledTimes(1);
    expect(await noteRecordSaved(day(4))).toBe(false);
    expect(mockRequest).toHaveBeenCalledTimes(1);
    const saved = JSON.parse(mockItems.get(REVIEW_KEY) as string);
    expect(saved.askedVersions).toEqual(['1.1.0']);
  });

  it('never asks without a reminder', async () => {
    for (const n of [1, 2, 3, 4]) expect(await noteRecordSaved(day(n))).toBe(false);
    expect(mockRequest).not.toHaveBeenCalled();
  });

  it('does nothing when StoreKit is unavailable and does not burn the version', async () => {
    mockAvailable.mockImplementation(async () => false);
    await noteReminderSaved();
    for (const n of [1, 2, 3]) await noteRecordSaved(day(n));
    expect(mockRequest).not.toHaveBeenCalled();
    expect(JSON.parse(mockItems.get(REVIEW_KEY) as string).askedVersions).toEqual([]);
  });

  it('survives corrupt stored state and never throws', async () => {
    mockItems.set(REVIEW_KEY, '{not json');
    await expect(noteRecordSaved(day(1))).resolves.toBe(false);
    mockRequest.mockImplementationOnce(async () => { throw new Error('boom'); });
    await noteReminderSaved();
    await noteRecordSaved(day(2));
    await expect(noteRecordSaved(day(3))).resolves.toBe(false);
  });

  it('clears on logout', async () => {
    await noteReminderSaved();
    await clearReviewState();
    expect(mockItems.has(REVIEW_KEY)).toBe(false);
  });
});
