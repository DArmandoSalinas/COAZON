/**
 * Offline queue for dose-taken events.
 *
 * Marking a dose "taken" must always succeed from the patient's point of view,
 * even with no connectivity. Failed posts are queued in AsyncStorage and
 * flushed on the next screen focus / app foreground. The server endpoint is
 * idempotent per (medication_id, scheduled_for), so replays are harmless.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { ApiError, deleteDoseEvent, recordDoseEvent, type DoseEvent } from './api';
import { captureException } from './observability';

const QUEUE_KEY = 'coazon.queue.doseEvents';

export interface QueuedDoseEvent {
  medication_id: number;
  scheduled_for: string;
  status: 'taken' | 'missed' | 'skipped';
}

async function readQueue(): Promise<QueuedDoseEvent[]> {
  try {
    const raw = await AsyncStorage.getItem(QUEUE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

async function writeQueue(items: QueuedDoseEvent[]): Promise<void> {
  try {
    await AsyncStorage.setItem(QUEUE_KEY, JSON.stringify(items));
  } catch { /* best-effort */ }
}

/** Pending (not yet synced) dose events — lets the UI show them as taken. */
export async function getQueuedDoseEvents(): Promise<QueuedDoseEvent[]> {
  return readQueue();
}

/**
 * Record a dose event, queueing it locally when the network is unreachable.
 * Returns the server event when online, or null when queued for later.
 */
export async function recordDoseEventResilient(input: QueuedDoseEvent): Promise<DoseEvent | null> {
  try {
    return await recordDoseEvent(input);
  } catch (e) {
    if (e instanceof ApiError) throw e; // server rejected it — surface that
    const queue = await readQueue();
    // Replace any queued entry for the same slot (last action wins).
    const rest = queue.filter(
      (q) => !(q.medication_id === input.medication_id && q.scheduled_for === input.scheduled_for),
    );
    rest.push(input);
    await writeQueue(rest);
    return null;
  }
}

let _flushing = false;

/** Post queued events; stops at the first network failure, drops rejected ones. */
export async function flushDoseEventQueue(): Promise<void> {
  if (_flushing) return;
  _flushing = true;
  try {
    const queue = await readQueue();
    if (queue.length === 0) return;
    const remaining = [...queue];
    while (remaining.length > 0) {
      const item = remaining[0];
      try {
        await recordDoseEvent(item);
        remaining.shift();
      } catch (e) {
        if (e instanceof ApiError) {
          // Server saw it and said no (e.g. med deleted) — don't retry forever.
          captureException(e, { area: 'offline-queue.rejected' });
          remaining.shift();
          continue;
        }
        break; // still offline — keep the rest for next time
      }
    }
    await writeQueue(remaining);
  } finally {
    _flushing = false;
  }
}

/** Drop everything (sign-out). */
export async function clearDoseEventQueue(): Promise<void> {
  try {
    await AsyncStorage.removeItem(QUEUE_KEY);
  } catch { /* ignore */ }
}

/**
 * Undo a dose: remove from the offline queue and delete on the server when online.
 */
export async function undoDoseEventResilient(input: {
  medication_id: number;
  scheduled_for: string;
}): Promise<void> {
  const queue = await readQueue();
  await writeQueue(
    queue.filter(
      (q) => !(q.medication_id === input.medication_id && q.scheduled_for === input.scheduled_for),
    ),
  );
  try {
    await deleteDoseEvent(input.medication_id, input.scheduled_for);
  } catch (e) {
    if (e instanceof ApiError) throw e;
    // Offline: local UI + queue clear is enough until next sync of a new taken.
  }
}
