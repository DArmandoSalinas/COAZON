jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);

const mockRecordDoseEvent = jest.fn();
const mockDeleteDoseEvent = jest.fn();
jest.mock('../services/api', () => ({
  ApiError: class ApiError extends Error {
    status: number;
    constructor(message: string, status: number) { super(message); this.status = status; }
  },
  recordDoseEvent: (...a: unknown[]) => mockRecordDoseEvent(...a),
  deleteDoseEvent: (...a: unknown[]) => mockDeleteDoseEvent(...a),
}));
jest.mock('../services/observability', () => ({ captureException: jest.fn() }));

import AsyncStorage from '@react-native-async-storage/async-storage';
import { ApiError as MockApiError } from '../services/api';
import {
  clearDoseEventQueue,
  flushDoseEventQueue,
  getQueuedDoseEvents,
  recordDoseEventResilient,
  undoDoseEventResilient,
} from '../services/offlineQueue';

const dose = { medication_id: 1, scheduled_for: '2026-12-05T08:00:00', status: 'taken' as const };

beforeEach(async () => {
  await AsyncStorage.clear();
  mockRecordDoseEvent.mockReset();
  mockDeleteDoseEvent.mockReset();
});

describe('offline dose queue (drives the "waiting to sync" note on Today)', () => {
  it('queues a dose when the network fails and counts it once per slot', async () => {
    mockRecordDoseEvent.mockRejectedValue(new TypeError('Network request failed'));
    expect(await recordDoseEventResilient(dose)).toBeNull();
    expect(await recordDoseEventResilient(dose)).toBeNull();
    expect(await getQueuedDoseEvents()).toHaveLength(1);
  });

  it('does not queue a dose the server rejected', async () => {
    mockRecordDoseEvent.mockRejectedValue(new (MockApiError as unknown as new (m: string, s: number) => Error)('gone', 404));
    await expect(recordDoseEventResilient(dose)).rejects.toBeInstanceOf(MockApiError);
    expect(await getQueuedDoseEvents()).toHaveLength(0);
  });

  it('empties the queue once the network is back', async () => {
    mockRecordDoseEvent.mockRejectedValueOnce(new TypeError('offline'));
    await recordDoseEventResilient(dose);
    mockRecordDoseEvent.mockResolvedValue({ id: 9 });
    await flushDoseEventQueue();
    expect(await getQueuedDoseEvents()).toHaveLength(0);
  });

  it('keeps the queue while still offline', async () => {
    mockRecordDoseEvent.mockRejectedValue(new TypeError('offline'));
    await recordDoseEventResilient(dose);
    await flushDoseEventQueue();
    expect(await getQueuedDoseEvents()).toHaveLength(1);
  });

  it('undo and sign-out remove queued doses', async () => {
    mockRecordDoseEvent.mockRejectedValue(new TypeError('offline'));
    mockDeleteDoseEvent.mockRejectedValue(new TypeError('offline'));
    await recordDoseEventResilient(dose);
    await undoDoseEventResilient(dose);
    expect(await getQueuedDoseEvents()).toHaveLength(0);
    await recordDoseEventResilient(dose);
    await clearDoseEventQueue();
    expect(await getQueuedDoseEvents()).toHaveLength(0);
  });
});
