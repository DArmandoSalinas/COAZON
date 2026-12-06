/**
 * App Store review prompt (roadmap item 4).
 *
 * Asks for a rating only after the person has a reminder set up and has
 * saved records on at least 3 different days, never after a reading that
 * triggered an alert, at most once per app version and no more than once
 * every 120 days. Apple's StoreKit sheet still decides whether to show
 * anything (it caps prompts at 3 per year), and nothing leaves the phone
 * except through Apple.
 *
 * State is device-only (secureStore) and is wiped on logout / account deletion.
 * The native module is loaded lazily so a JS bundle running on a binary
 * without it (e.g. an older build) degrades to a no-op instead of crashing.
 */
import Constants from 'expo-constants';
import * as SecureStore from './secureStore';
import { captureException } from './observability';

export const REVIEW_KEY = 'coazon.reviewPrompt';
export const MIN_DISTINCT_DAYS = 3;
export const MIN_DAYS_BETWEEN_ASKS = 120;
const MAX_DAYS_KEPT = 10;
const DAY_MS = 24 * 60 * 60 * 1000;

export interface ReviewState {
  /** Distinct local days (YYYY-MM-DD) with a saved record, newest last. */
  days: string[];
  /** A medication with a reminder has been saved on this device. */
  hasReminder: boolean;
  /** App versions for which the prompt was already requested. */
  askedVersions: string[];
  /** Epoch ms of the last request. */
  lastAskedAt: number | null;
}

export const EMPTY_STATE: ReviewState = { days: [], hasReminder: false, askedVersions: [], lastAskedAt: null };

export function localDay(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function withDay(state: ReviewState, now: Date): ReviewState {
  const day = localDay(now);
  if (state.days.includes(day)) return state;
  return { ...state, days: [...state.days, day].slice(-MAX_DAYS_KEPT) };
}

export function shouldAskForReview(state: ReviewState, opts: { now: Date; appVersion: string }): boolean {
  if (!state.hasReminder) return false;
  if (new Set(state.days).size < MIN_DISTINCT_DAYS) return false;
  if (state.askedVersions.includes(opts.appVersion)) return false;
  if (state.lastAskedAt != null && opts.now.getTime() - state.lastAskedAt < MIN_DAYS_BETWEEN_ASKS * DAY_MS) return false;
  return true;
}

function parse(raw: string | null): ReviewState {
  if (!raw) return { ...EMPTY_STATE };
  try {
    const v = JSON.parse(raw);
    return {
      days: Array.isArray(v?.days) ? v.days.filter((d: unknown) => typeof d === 'string') : [],
      hasReminder: v?.hasReminder === true,
      askedVersions: Array.isArray(v?.askedVersions) ? v.askedVersions.filter((d: unknown) => typeof d === 'string') : [],
      lastAskedAt: typeof v?.lastAskedAt === 'number' ? v.lastAskedAt : null,
    };
  } catch {
    return { ...EMPTY_STATE };
  }
}

async function load(): Promise<ReviewState> {
  try {
    return parse(await SecureStore.getItemAsync(REVIEW_KEY));
  } catch {
    return { ...EMPTY_STATE };
  }
}

async function save(state: ReviewState): Promise<void> {
  try {
    await SecureStore.setItemAsync(REVIEW_KEY, JSON.stringify(state));
  } catch (e) {
    captureException(e, { area: 'reviewPrompt.save' });
  }
}

function appVersion(): string {
  return Constants.expoConfig?.version ?? '0';
}

type StoreReviewModule = { isAvailableAsync: () => Promise<boolean>; requestReview: () => Promise<void> };

function loadStoreReview(): StoreReviewModule | null {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return require('expo-store-review') as StoreReviewModule;
  } catch {
    return null;
  }
}

/** Call after a medication with at least one reminder is saved. */
export async function noteReminderSaved(): Promise<void> {
  const state = await load();
  if (!state.hasReminder) await save({ ...state, hasReminder: true });
}

/**
 * Call after a record is saved with no alert. Never throws.
 * Returns true when the StoreKit request was made.
 */
export async function noteRecordSaved(now: Date = new Date()): Promise<boolean> {
  try {
    const state = withDay(await load(), now);
    const version = appVersion();
    // Development builds only: EXPO_PUBLIC_QA_REVIEW_PROMPT=1 skips the day/version/interval rules so the
    // real StoreKit sheet can be checked on a simulator. Release builds ignore it (__DEV__ is false).
    const qaForce = typeof __DEV__ !== 'undefined' && __DEV__ && process.env.EXPO_PUBLIC_QA_REVIEW_PROMPT === '1';
    if (!qaForce && !shouldAskForReview(state, { now, appVersion: version })) {
      await save(state);
      return false;
    }
    const mod = loadStoreReview();
    if (!mod || !(await mod.isAvailableAsync())) {
      await save(state);
      return false;
    }
    await save({ ...state, askedVersions: [...state.askedVersions, version].slice(-5), lastAskedAt: now.getTime() });
    await mod.requestReview();
    return true;
  } catch (e) {
    captureException(e, { area: 'reviewPrompt.request' });
    return false;
  }
}

export async function clearReviewState(): Promise<void> {
  try { await SecureStore.deleteItemAsync(REVIEW_KEY); } catch { /* ignore */ }
}
