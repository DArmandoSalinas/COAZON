/**
 * COAZON API client.
 *
 * All requests include the JWT stored in SecureStore. BASE_URL is bundled at
 * Metro start from EXPO_PUBLIC_API_URL (see mobile/.env). The typed ApiError
 * carries the HTTP status so callers can branch (401 -> sign out, 404 -> absent).
 */
import Constants from 'expo-constants';
import { getCalendars } from 'expo-localization';
import * as SecureStore from './secureStore';
import { cacheGet, cacheSet } from './cache';
import { localISODate } from './dates';

const _explicitApiUrl = process.env.EXPO_PUBLIC_API_URL?.trim();

/**
 * In development, derive the backend host from Expo's dev-server host so the
 * app "just works" on a physical device or simulator without hand-editing an
 * IP. Expo serves Metro on e.g. "192.168.1.50:8081"; we reuse that host with
 * the API port (8000). An explicit EXPO_PUBLIC_API_URL always wins (prod / EAS
 * builds, or pointing dev at a remote/staging server).
 */
const API_PORT = 8000;

function _deriveDevApiUrl(): string | null {
  const hostUri =
    Constants.expoConfig?.hostUri
    || (Constants as unknown as { expoGoConfig?: { debuggerHost?: string } }).expoGoConfig?.debuggerHost
    || (Constants as unknown as { manifest2?: { extra?: { expoClient?: { hostUri?: string } } } }).manifest2?.extra?.expoClient?.hostUri
    || (Constants as unknown as { manifest?: { debuggerHost?: string } }).manifest?.debuggerHost
    || null;
  if (!hostUri) return null;
  const host = String(hostUri).replace(/^\w+:\/\//, '').split(':')[0];
  if (!host) return null;
  return `http://${host}:${API_PORT}`;
}

/** Production fallback so a missing env never hard-crashes a release binary. */
const PRODUCTION_API_FALLBACK = 'https://api-production-5ee0.up.railway.app';

function _resolveBaseUrl(): string {
  if (_explicitApiUrl) return _explicitApiUrl;
  const fromExtra = (Constants.expoConfig?.extra as { apiUrl?: string } | undefined)?.apiUrl?.trim();
  if (fromExtra) return fromExtra;
  if (__DEV__) return _deriveDevApiUrl() ?? `http://127.0.0.1:${API_PORT}`;
  return PRODUCTION_API_FALLBACK;
}

export const BASE_URL = _resolveBaseUrl();

export class ApiError extends Error {
  readonly status: number;
  readonly detail: unknown;

  constructor(message: string, status: number, opts?: { detail?: unknown }) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.detail = opts?.detail;
  }
}

/** The request never reached the API (offline, DNS, timeout). */
export class NetworkError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'NetworkError';
  }
}

// --- Centralized 401 handling -----------------------------------------------
type UnauthorizedHandler = () => void;
type ConsentHandler = (payload: { missing?: string[]; revoked?: string[] }) => void;
let _onUnauthorized: UnauthorizedHandler | null = null;
let _onConsentRequired: ConsentHandler | null = null;

export function setConsentRequiredHandler(handler: ConsentHandler | null): void {
  _onConsentRequired = handler;
}
let _unauthorizedInFlight = false;

export function setUnauthorizedHandler(handler: UnauthorizedHandler | null): void {
  _onUnauthorized = handler;
}

function _notifyUnauthorized(): void {
  if (_unauthorizedInFlight) return;
  _unauthorizedInFlight = true;
  try {
    _onUnauthorized?.();
  } finally {
    setTimeout(() => { _unauthorizedInFlight = false; }, 0);
  }
}

const TOKEN_KEY = 'coazon_jwt';
const REFRESH_KEY = 'coazon_refresh';

/**
 * Session tokens.
 *
 * The access token (a short-lived JWT naming a server session) and the
 * refresh token are cached in memory and persisted in expo-secure-store
 * (Keychain / Android Keystore, device-only), so a cold start restores the
 * session. A 401 triggers one refresh (rotating the refresh token) and a
 * retry; if the refresh is refused the app signs out. Sign-out revokes the
 * session on the server, then deleteToken() clears both tokens.
 */
let _memoryToken: string | null = null;
let _memoryRefresh: string | null = null;

export async function saveToken(token: string, refreshToken?: string): Promise<void> {
  _memoryToken = token;
  try {
    await SecureStore.setItemAsync(TOKEN_KEY, token);
  } catch { /* memory token still works for this process */ }
  if (refreshToken !== undefined) {
    _memoryRefresh = refreshToken || null;
    try {
      if (refreshToken) await SecureStore.setItemAsync(REFRESH_KEY, refreshToken);
      else await SecureStore.deleteItemAsync(REFRESH_KEY);
    } catch { /* ignore */ }
  }
}

async function getRefreshToken(): Promise<string | null> {
  if (_memoryRefresh) return _memoryRefresh;
  try {
    _memoryRefresh = await SecureStore.getItemAsync(REFRESH_KEY);
  } catch {
    return null;
  }
  return _memoryRefresh;
}

let _refreshing: Promise<boolean> | null = null;

/**
 * Exchange the refresh token for a new pair. Single-flight: concurrent 401s
 * share one call, because a rotated refresh token cannot be used twice.
 * Resolves false only when the server refused (session ended); a network
 * failure throws so the caller keeps the session for offline use.
 */
export function refreshSession(): Promise<boolean> {
  if (_refreshing) return _refreshing;
  _refreshing = (async () => {
    const refresh = await getRefreshToken();
    if (!refresh) return false;
    const res = await fetchWithTimeout(`${BASE_URL}/auth/refresh`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refresh_token: refresh }),
    }, 15_000);
    if (res.status === 401) return false;
    if (!res.ok) throw new ApiError(`Refresh failed: ${res.status}`, res.status);
    const data = (await res.json()) as TokenResponse;
    await saveToken(data.access_token, data.refresh_token || '');
    return true;
  })().finally(() => { _refreshing = null; });
  return _refreshing;
}

export async function getToken(): Promise<string | null> {
  if (_memoryToken) return _memoryToken;
  try {
    _memoryToken = await SecureStore.getItemAsync(TOKEN_KEY);
  } catch {
    return null;
  }
  return _memoryToken;
}

export async function deleteToken(): Promise<void> {
  _memoryToken = null;
  _memoryRefresh = null;
  try {
    await SecureStore.deleteItemAsync(TOKEN_KEY);
  } catch { /* ignore */ }
  try {
    await SecureStore.deleteItemAsync(REFRESH_KEY);
  } catch { /* ignore */ }
}

// --- Base fetch wrapper ------------------------------------------------------
const DEFAULT_REQUEST_TIMEOUT_MS = 45_000;

function _isUnreachableNetworkMessage(message: string): boolean {
  return /timed out|timeout|network request failed|failed to fetch|aborted|could not connect|connection refused|network error|load failed/i.test(
    message,
  );
}

function _reachabilityHint(apiOrigin: string): string {
  // Bilingual — this path can fire before LanguageProvider is available.
  return (
    `No se pudo conectar con ${apiOrigin} / Could not reach ${apiOrigin}. `
    + 'Revisa tu conexión e inténtalo de nuevo. / Check your connection and try again.'
  );
}

/** RN / Hermes lack AbortSignal.timeout; this is the portable equivalent. */
export async function fetchWithTimeout(
  url: string,
  init: RequestInit = {},
  timeoutMs: number = DEFAULT_REQUEST_TIMEOUT_MS,
): Promise<Response> {
  const ctrl = new AbortController();
  const id = setTimeout(() => ctrl.abort(), timeoutMs);
  let origin = BASE_URL;
  try { origin = new URL(url).origin; } catch { /* keep BASE_URL */ }
  try {
    return await fetch(url, { ...init, signal: ctrl.signal });
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    if (e instanceof Error && e.name === 'AbortError') throw new NetworkError(_reachabilityHint(origin));
    if (_isUnreachableNetworkMessage(msg)) throw new NetworkError(_reachabilityHint(origin));
    throw e;
  } finally {
    clearTimeout(id);
  }
}

const _NO_REFRESH_PATHS = new Set(['/auth/login', '/auth/register', '/auth/refresh', '/auth/logout']);

export async function request<T>(
  method: string,
  path: string,
  body?: unknown,
  opts?: { signOutOn401?: boolean },
): Promise<T> {
  const isGet = method === 'GET';
  try {
    let token = await getToken();
    const send = (tok: string | null) => {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (tok) headers['Authorization'] = `Bearer ${tok}`;
      return fetchWithTimeout(`${BASE_URL}${path}`, {
        method,
        headers,
        body: body !== undefined ? JSON.stringify(body) : undefined,
      });
    };

    let res = await send(token);
    // Access tokens are short-lived: refresh once and retry.
    if (res.status === 401 && token && !_NO_REFRESH_PATHS.has(path)) {
      let refreshed = false;
      try {
        refreshed = await refreshSession();
      } catch (e) {
        // Offline during refresh: keep the session (cached reads still work).
        if (e instanceof NetworkError) throw e;
        refreshed = false;
      }
      if (refreshed) {
        token = await getToken();
        res = await send(token);
      }
    }

    if (!res.ok) {
      const err = await res.json().catch(() => ({ detail: res.statusText }));
      if (res.status === 428) {
        const record = err as { code?: string; missing?: string[]; revoked?: string[]; detail?: { missing?: string[]; revoked?: string[] } };
        const payload = record.code ? record : (record.detail ?? record);
        _onConsentRequired?.(payload as { missing?: string[]; revoked?: string[] });
        throw new ApiError('consent_required', 428, { detail: payload });
      }
      const rawDetail = (err as { detail?: unknown }).detail;
      const detail = formatFastApiDetail(rawDetail);
      if (res.status === 401 && token && opts?.signOutOn401 !== false) _notifyUnauthorized();
      throw new ApiError(detail || `Request failed: ${res.status}`, res.status, { detail: rawDetail });
    }

    if (res.status === 204) return undefined as T;
    const text = await res.text();
    if (!text) return undefined as T;
    const data = JSON.parse(text) as T;
    // Remember the last good response so screens work offline (stale > empty).
    if (isGet) void cacheSet(path, data);
    return data;
  } catch (e) {
    // Network-level failure (not an HTTP error from the server): fall back to
    // the last cached response for reads. ApiError always propagates — the
    // server answered and that answer is the truth.
    if (isGet && !(e instanceof ApiError)) {
      const cached = await cacheGet<T>(path);
      if (cached !== null) return cached;
    }
    throw e;
  }
}

/** Read the last cached response for a GET path (see `apiPaths`), if any. */
export async function readCachedGet<T>(path: string): Promise<T | null> {
  return cacheGet<T>(path);
}

/**
 * Canonical GET paths — single source of truth shared by the typed getters
 * below and by screens that prime their state from cache for instant paint.
 */
export const apiPaths = {
  medications: (includeArchived = false) => `/medications?include_archived=${includeArchived}`,
  metricEntries: (metricKey?: string, days = 90) =>
    metricKey ? `/metrics/entries?metric_key=${metricKey}&days=${days}` : `/metrics/entries?days=${days}`,
  doseEvents: (limit = 200) => `/medications/dose-events?limit=${limit}`,
  appointments: '/appointments',
  profile: '/profile',
} as const;

/** FastAPI returns `detail` as a string or a list of validation objects. */
function formatFastApiDetail(detail: unknown): string {
  if (detail == null) return '';
  if (typeof detail === 'string') return detail;
  if (Array.isArray(detail)) {
    return detail
      .map((item) => {
        if (item && typeof item === 'object' && 'msg' in item) {
          const o = item as { msg?: string; loc?: unknown[] };
          const where = Array.isArray(o.loc) ? o.loc.filter((x) => x !== 'body').join('.') : '';
          return where ? `${where}: ${o.msg ?? ''}` : (o.msg ?? '');
        }
        return JSON.stringify(item);
      })
      .filter(Boolean)
      .join(' \u00b7 ');
  }
  if (typeof detail === 'object' && detail !== null && 'msg' in detail) {
    return String((detail as { msg: string }).msg);
  }
  return String(detail);
}

// --- Auth --------------------------------------------------------------------
export interface TokenResponse {
  access_token: string;
  token_type: string;
  refresh_token?: string;
  expires_in?: number;
}

export async function register(body: Record<string, unknown>): Promise<TokenResponse> {
  return request<TokenResponse>('POST', '/auth/register', body);
}

export async function login(email: string, password: string): Promise<TokenResponse> {
  return request<TokenResponse>('POST', '/auth/login', { email, password });
}

/** Revoke this device's session on the server. Best effort; never throws. */
export async function logoutRemote(): Promise<void> {
  const token = await getToken();
  if (!token) return;
  try {
    await fetchWithTimeout(`${BASE_URL}/auth/logout`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
    }, 8_000);
  } catch { /* offline: the session still ends when it expires */ }
}

/** Change the password; the server signs out every other device. 403 = wrong current password. */
export async function changePassword(currentPassword: string, newPassword: string): Promise<void> {
  return request<void>('POST', '/auth/password', {
    current_password: currentPassword,
    new_password: newPassword,
  }, { signOutOn401: false });
}

export interface Me {
  id: number;
  email: string;
  full_name?: string;
  language?: string;
  locale?: string;
  country?: string | null;
  hide_med_names?: boolean;
  disclaimer_acknowledged?: boolean;
  limits_confirmed?: boolean;
  consent?: { ok: boolean; missing: string[]; revoked: string[] };
}

export async function getMe(): Promise<Me> {
  return request<Me>('GET', '/auth/me');
}

/**
 * A wrong confirmation password must keep the person signed in. Current servers
 * answer 403; older ones answered 401, so never treat this call's 401 as a
 * dead session.
 */
export async function deleteAccount(password: string): Promise<void> {
  return request<void>('DELETE', '/auth/account', { password }, { signOutOn401: false });
}

export async function exportAccount(): Promise<Record<string, unknown>> {
  return request<Record<string, unknown>>('GET', '/auth/export');
}

export async function acknowledgeDisclaimer(): Promise<void> {
  return request<void>('POST', '/auth/disclaimer');
}

export async function updatePreferences(body: { hide_med_names?: boolean; language?: 'es' | 'en' }): Promise<{ hide_med_names: boolean; language?: string }> {
  return request<{ hide_med_names: boolean; language?: string }>('PUT', '/auth/preferences', body);
}

export interface RegionProfile {
  country: string;
  enabled: boolean;
  min_age: number;
  emergency_number: string;
  legal_supplements: string[];
  requires_representative: boolean;
  representative_configured: boolean;
  consumer_health_policy_required: boolean;
  message?: string;
}

export async function getRegion(country: string): Promise<RegionProfile> {
  return request<RegionProfile>('GET', `/regions/${country}`);
}

export async function joinWaitlist(email: string, country: string, locale: 'es' | 'en'): Promise<void> {
  await request('POST', '/regions/waitlist', { email, country, locale, notify_opt_in: true });
}

export async function getLegalVersions(): Promise<{ documents: Record<string, { version: string }> }> {
  return request('GET', '/legal/versions.json');
}

export async function getConsents(): Promise<{
  history: Array<{ doc_type: string; action: string; doc_version: string; created_at: string | null }>;
  missing: string[];
  revoked: string[];
  ai_processing: boolean;
  current_versions: Record<string, string>;
}> {
  return request('GET', '/consents');
}

export async function postConsent(body: {
  doc_type: string;
  action: 'granted' | 'revoked';
  password?: string;
  country?: string;
  age_confirmed?: boolean;
}): Promise<{ missing: string[]; revoked: string[] }> {
  // A wrong confirmation password must not end the session.
  return request('POST', '/consents', body, { signOutOn401: !body.password });
}

export interface MetricLimitRow {
  metric_key: string;
  unit: string;
  lower: number | null;
  upper: number | null;
  delta_max: number | null;
  window_days: number | null;
  enabled: boolean;
  reference_label?: string;
}

export async function getLimits(): Promise<{ limits: MetricLimitRow[]; confirmed_at: string | null; reference_label: string }> {
  return request('GET', '/metrics/limits');
}

export async function confirmLimits(limits?: MetricLimitRow[]): Promise<{ confirmed_at: string | null }> {
  return request('POST', '/metrics/limits/confirm', limits ? { limits } : {});
}

// --- Profile -----------------------------------------------------------------
export interface Profile {
  id: number;
  email: string;
  full_name: string;
  birth_date: string | null;
  sex: string;
  language: string;
  height_cm: number | null;
  weight_kg: number | null;
  conditions: string[];
  allergies: string;
  cardiologist_name: string;
  smoking_status: '' | 'never' | 'former' | 'current' | string;
  /** Metrics the person chose to track. Older servers omit it (= blood pressure). */
  tracked_metrics?: TrackedMetric[];
  /** Weight display unit; values are stored in kg. '' = by country. */
  weight_unit?: '' | 'kg' | 'lb';
}

export type TrackedMetric = 'blood_pressure' | 'glucose' | 'weight';

export interface ProfileInput {
  full_name: string;
  birth_date?: string | null;
  sex?: string;
  language?: 'es' | 'en';
  height_cm?: number | null;
  weight_kg?: number | null;
  conditions?: string[];
  allergies?: string;
  cardiologist_name?: string;
  smoking_status?: '' | 'never' | 'former' | 'current';
  tracked_metrics?: TrackedMetric[];
  weight_unit?: '' | 'kg' | 'lb';
}

export async function getProfile(): Promise<Profile> {
  return request<Profile>('GET', '/profile');
}

export async function upsertProfile(data: ProfileInput): Promise<Profile> {
  return request<Profile>('POST', '/profile', data);
}

// --- Medications -------------------------------------------------------------
export type ScheduleType = 'fixed_times' | 'every_x_hours' | 'daily' | 'weekly' | 'custom';
export type MedForm = 'tablet' | 'capsule' | 'injection' | 'drops' | 'other';
export type CourseType = 'continuous' | 'short';

export interface DoseChange {
  id: number;
  effective_date: string;
  new_dose: string;
  note: string;
  applied: boolean;
}

export interface Medication {
  id: number;
  name: string;
  brand: string;
  form: MedForm;
  dose: string;
  notes: string;
  schedule_type: ScheduleType;
  times: string[];
  interval_hours: number | null;
  weekday: number | null;
  course_type: CourseType;
  start_date: string | null;
  end_date: string | null;
  quantity: number | null;
  refill_threshold: number | null;
  is_injection: boolean;
  archived: boolean;
  dose_changes: DoseChange[];
  /** Doses recorded as taken (all-time) — used for refill estimates. */
  doses_taken: number;
}

export type MedicationInput = Omit<Medication, 'id' | 'archived' | 'dose_changes' | 'doses_taken'>;

export async function getMedications(includeArchived = false): Promise<Medication[]> {
  return request<Medication[]>('GET', apiPaths.medications(includeArchived));
}

export async function createMedication(data: MedicationInput): Promise<Medication> {
  return request<Medication>('POST', '/medications', data);
}

export async function updateMedication(id: number, data: MedicationInput): Promise<Medication> {
  return request<Medication>('PUT', `/medications/${id}`, data);
}

export async function archiveMedication(id: number, archived = true): Promise<Medication> {
  return request<Medication>('POST', `/medications/${id}/archive?archived=${archived}`);
}

export async function deleteMedication(id: number): Promise<void> {
  return request<void>('DELETE', `/medications/${id}`);
}

export interface DoseEvent {
  id: number;
  medication_id: number;
  scheduled_for: string;
  status: 'taken' | 'missed' | 'skipped';
  acted_at: string | null;
}

export async function recordDoseEvent(input: {
  medication_id: number;
  scheduled_for: string;
  status?: 'taken' | 'missed' | 'skipped';
}): Promise<DoseEvent> {
  return request<DoseEvent>('POST', '/medications/dose-events', { status: 'taken', ...input });
}

export async function getDoseEvents(limit = 200): Promise<DoseEvent[]> {
  return request<DoseEvent[]>('GET', apiPaths.doseEvents(limit));
}

/** Undo a dose event (accidental “taken”). */
export async function deleteDoseEvent(medicationId: number, scheduledFor: string): Promise<void> {
  await request<void>('POST', '/medications/dose-events/undo', {
    medication_id: medicationId,
    scheduled_for: scheduledFor,
    status: 'taken',
  });
}

export type InjectionSite = 'abdomen' | 'thigh' | 'arm';
export interface InjectionLog {
  id: number;
  applied_at: string;
  site: InjectionSite;
  note: string;
}

export async function logInjection(medId: number, site: InjectionSite, note = ''): Promise<InjectionLog> {
  return request<InjectionLog>('POST', `/medications/${medId}/injections`, { site, note });
}

export async function getInjections(medId: number): Promise<InjectionLog[]> {
  return request<InjectionLog[]>('GET', `/medications/${medId}/injections`);
}

export async function addDoseChange(medId: number, input: {
  effective_date: string;
  new_dose: string;
  note?: string;
}): Promise<DoseChange> {
  return request<DoseChange>('POST', `/medications/${medId}/dose-changes`, input);
}

// --- 1.1 tracking: notes around a dose, per-medication counts ---------------
export const DOSE_NOTE_TAGS = ['dizziness', 'nausea', 'headache', 'fatigue', 'cough', 'swelling', 'stomach', 'sleep', 'other'] as const;
export type DoseNoteTag = (typeof DOSE_NOTE_TAGS)[number];

export interface DoseNote {
  id: number;
  medication_id: number;
  scheduled_for: string | null;
  noted_at: string;
  tags: DoseNoteTag[];
  note: string;
}

export async function addDoseNote(input: {
  medication_id: number;
  scheduled_for?: string | null;
  tags: DoseNoteTag[];
  note?: string;
}): Promise<DoseNote> {
  return request<DoseNote>('POST', '/tracking/dose-notes', input);
}

export async function getDoseNotes(days = 90, medicationId?: number): Promise<DoseNote[]> {
  const med = medicationId != null ? `&medication_id=${medicationId}` : '';
  return request<DoseNote[]>('GET', `/tracking/dose-notes?days=${days}${med}`);
}

export async function deleteDoseNote(id: number): Promise<void> {
  await request<void>('DELETE', `/tracking/dose-notes/${id}`);
}

export interface MedicationAdherence {
  medication_id: number;
  name: string;
  expected: number;
  taken: number;
  missed: number;
  skipped: number;
  unrecorded: number;
  percent: number | null;
}

export async function getMedicationAdherence(days = 30): Promise<MedicationAdherence[]> {
  return request<MedicationAdherence[]>('GET', `/tracking/adherence?${reportClockQuery(days)}`);
}

// --- Metrics -----------------------------------------------------------------
export interface MetricType {
  id: number;
  key: string;
  label: string;
  unit: string;
  target_min: number | null;
  target_max: number | null;
  enabled: boolean;
}

export interface MetricEntry {
  id: number;
  metric_key: string;
  value: number;
  value_secondary: number | null;
  heart_rate: number | null;
  context: MetricContext;
  note: string;
  measured_at: string;
}

export type GlucoseContext = 'fasting' | 'before_meal' | 'after_meal' | 'bedtime' | 'random';
export type MetricContext = 'am' | 'pm' | '' | GlucoseContext;

export interface TriggeredAlarm {
  message: string;
  metric_key: string;
}

export interface MetricEntryResult {
  entry: MetricEntry;
  alarms: TriggeredAlarm[];
}

export async function getMetricTypes(): Promise<MetricType[]> {
  return request<MetricType[]>('GET', '/metrics/types');
}

export async function getMetricEntries(metricKey?: string, days = 90): Promise<MetricEntry[]> {
  return request<MetricEntry[]>('GET', apiPaths.metricEntries(metricKey, days));
}

export async function createMetricEntry(input: {
  metric_key: string;
  value: number;
  value_secondary?: number | null;
  heart_rate?: number | null;
  context?: MetricContext;
  note?: string;
  measured_at?: string;
}): Promise<MetricEntryResult> {
  return request<MetricEntryResult>('POST', '/metrics/entries', input);
}

export async function deleteMetricEntry(id: number): Promise<void> {
  return request<void>('DELETE', `/metrics/entries/${id}`);
}

// --- Studies -----------------------------------------------------------------
export interface Study {
  id: number;
  name: string;
  status: 'requested' | 'scheduled' | 'done';
  requested_date: string | null;
  scheduled_date: string | null;
  result_note: string;
}

export async function getStudies(): Promise<Study[]> {
  return request<Study[]>('GET', '/studies');
}

export async function createStudy(data: Omit<Study, 'id'>): Promise<Study> {
  return request<Study>('POST', '/studies', data);
}

export async function updateStudy(id: number, data: Omit<Study, 'id'>): Promise<Study> {
  return request<Study>('PUT', `/studies/${id}`, data);
}

export async function deleteStudy(id: number): Promise<void> {
  return request<void>('DELETE', `/studies/${id}`);
}

// --- Appointments ------------------------------------------------------------
export interface Appointment {
  id: number;
  title: string;
  location: string;
  scheduled_at: string;
  note: string;
}

export async function getAppointments(): Promise<Appointment[]> {
  return request<Appointment[]>('GET', apiPaths.appointments);
}

export async function createAppointment(data: Omit<Appointment, 'id'>): Promise<Appointment> {
  return request<Appointment>('POST', '/appointments', data);
}

export async function updateAppointment(id: number, data: Omit<Appointment, 'id'>): Promise<Appointment> {
  return request<Appointment>('PUT', `/appointments/${id}`, data);
}

export async function deleteAppointment(id: number): Promise<void> {
  return request<void>('DELETE', `/appointments/${id}`);
}

// --- Emergency contacts ------------------------------------------------------
export interface EmergencyContact {
  id: number;
  name: string;
  phone: string;
  relationship_label: string;
}

export async function getContacts(): Promise<EmergencyContact[]> {
  return request<EmergencyContact[]>('GET', '/contacts');
}

export async function createContact(data: Omit<EmergencyContact, 'id'>): Promise<EmergencyContact> {
  return request<EmergencyContact>('POST', '/contacts', data);
}

export async function deleteContact(id: number): Promise<void> {
  return request<void>('DELETE', `/contacts/${id}`);
}

// --- Report ------------------------------------------------------------------
export interface MetricSummary {
  metric_key: string;
  label: string;
  unit: string;
  count: number;
  avg: number | null;
  avg_secondary: number | null;
  min: number | null;
  max: number | null;
  latest: number | null;
  latest_secondary: number | null;
  latest_at: string | null;
}

export interface ReportMedication {
  name: string;
  dose: string;
  schedule: string;
  is_injection: boolean;
  course_type: string;
}

export interface AdherenceSummary {
  taken: number;
  missed: number;
  skipped: number;
  unrecorded?: number;
  total_events: number;
  expected?: number;
  percent: number | null;
  coverage_percent?: number | null;
}

export interface DiaryReadiness {
  status: 'insufficient' | 'partial' | 'ready';
  blood_pressure: {
    expected_slots: number;
    filled_slots: number;
    complete_days: number;
    coverage_percent: number | null;
  };
}

export interface ReportSummary {
  patient_name: string;
  generated_at: string;
  period_days: number;
  patient?: {
    birth_date: string | null;
    sex: string;
    height_cm: number | null;
    weight_kg: number | null;
    conditions: string[];
    allergies: string;
    cardiologist_name: string;
    smoking_status: string;
  };
  medications: ReportMedication[];
  metrics: MetricSummary[];
  adherence: AdherenceSummary;
  readiness?: DiaryReadiness;
  studies: Study[];
  appointments: Appointment[];
  glucose_by_context?: GlucoseContextSummary[];
  weight?: WeightSummary | null;
  tracked_metrics?: TrackedMetric[];
  /** 1.1 additions; absent on older servers. */
  medication_adherence?: MedicationAdherence[];
  dose_notes?: { medication: string; noted_at: string; tags: string[]; note: string }[];
  disclaimer: string;
}

export interface GlucoseContextSummary {
  context: GlucoseContext | '';
  label: string;
  count: number;
  avg: number | null;
  min: number | null;
  max: number | null;
}

export interface WeightSummary {
  count: number;
  first_kg: number | null;
  latest_kg: number | null;
  change_kg: number | null;
  bmi: number | null;
  height_cm: number | null;
}

/** The phone's IANA zone (e.g. America/Monterrey), if the OS reports one. */
function deviceTimeZone(): string | null {
  try {
    return getCalendars()[0]?.timeZone ?? Intl.DateTimeFormat().resolvedOptions().timeZone ?? null;
  } catch {
    return null;
  }
}

/** Local day/hour plus zone, so the server files UTC readings into local AM/PM slots. */
export function reportClockQuery(days: number, now: Date = new Date(), tz: string | null = deviceTimeZone()): string {
  const zone = tz ? `&tz=${encodeURIComponent(tz)}` : '';
  return `days=${days}&local_date=${localISODate(now)}&local_hour=${now.getHours()}`
    + `${zone}&tz_offset=${-now.getTimezoneOffset()}`;
}

export async function getReportSummary(days = 30, lang?: 'es' | 'en'): Promise<ReportSummary> {
  const langQuery = lang ? `&lang=${lang}` : '';
  return request<ReportSummary>('GET', `/report/summary?${reportClockQuery(days)}${langQuery}`);
}

// --- AI (bounded) ------------------------------------------------------------
export interface ParsedMedication {
  name: string;
  brand: string;
  dose: string;
  form: MedForm;
  schedule_type: ScheduleType;
  times: string[];
  interval_hours: number | null;
  weekday: number | null;
  course_type: CourseType;
  quantity: number | null;
  notes: string;
  is_injection: boolean;
  /** 1.1: label fields split out by the server (absent on older servers). */
  active_ingredient?: string;
  strength?: string;
  presentation?: string;
  source_kind?: 'prescription' | 'package' | '';
}

export async function getAiStatus(): Promise<{ ai_available: boolean }> {
  return request<{ ai_available: boolean }>('GET', '/ai/status');
}

export async function parsePrescription(imageBase64: string): Promise<{
  medications: ParsedMedication[];
  ai_available: boolean;
  notice: string;
}> {
  return request('POST', '/ai/parse-prescription', { image_base64: imageBase64 });
}

export async function nlLog(text: string, hint?: string | null): Promise<{
  metric_key: string | null;
  value: number | null;
  value_secondary: number | null;
  heart_rate: number | null;
  understood: boolean;
  ai_available: boolean;
  notice: string;
}> {
  return request('POST', '/ai/nl-log', { text, hint: hint || undefined });
}

export async function aiSummary(days = 30): Promise<{ summary: string; ai_available: boolean }> {
  return request('POST', `/ai/summary?${reportClockQuery(days)}`);
}

export async function aiAsk(question: string): Promise<{ answer: string; ai_available: boolean }> {
  return request('POST', '/ai/ask', { question });
}

// --- Family / caregiver sharing (read-only, owner-approved) ------------------
export type ShareScope = 'adherence' | 'readings' | 'alerts';

export interface SharingStatus { enabled: boolean; scopes: ShareScope[]; invite_hours: number }
export interface CareInvite { id: number; scopes: ShareScope[]; created_at: string; expires_at: string; code?: string; link?: string }
export interface OwnerShare {
  id: number; caregiver_name: string; caregiver_email: string; scopes: ShareScope[];
  status: 'pending' | 'active'; created_at: string; approved_at: string | null;
}
export interface FollowedShare {
  id: number; owner_name: string; scopes: ShareScope[]; status: 'pending' | 'active';
  notify_missed: boolean; notify_alerts: boolean; created_at: string;
}
export interface CareAuditRow { id: number; share_id: number | null; actor: 'owner' | 'caregiver'; action: string; detail: string; created_at: string }
export interface CareEntry {
  metric_key: string; value: number; value_secondary: number | null; heart_rate?: number | null;
  context?: string; measured_at: string;
}
export interface CareSummary {
  share: FollowedShare;
  period_days: number;
  read_only: true;
  adherence?: { taken: number; missed: number; skipped: number; pending: number; recent: { scheduled_for: string; status: string; medication: string }[] };
  readings?: { latest: Record<string, CareEntry>; recent: CareEntry[] };
  alerts?: CareEntry[];
}
export interface CareNotice { share_id: number; owner_name: string; kind: 'missed' | 'alert'; count: number }

export const getSharingStatus = () => request<SharingStatus>('GET', '/sharing/status');
export const createCareInvite = (scopes: ShareScope[], consentVersion: string) =>
  request<CareInvite>('POST', '/sharing/invites', { scopes, consent_accepted: true, consent_version: consentVersion });
export const listCareInvites = () => request<CareInvite[]>('GET', '/sharing/invites');
export const cancelCareInvite = (id: number) => request<void>('DELETE', `/sharing/invites/${id}`);
export const listOwnerShares = () => request<OwnerShare[]>('GET', '/sharing/shares');
export const approveShare = (id: number) => request<OwnerShare>('POST', `/sharing/shares/${id}/approve`);
export const updateShareScopes = (id: number, scopes: ShareScope[], consentAccepted = false) =>
  request<OwnerShare>('PUT', `/sharing/shares/${id}/scopes`, { scopes, consent_accepted: consentAccepted });
export const revokeShare = (id: number) => request<void>('DELETE', `/sharing/shares/${id}`);
export const getCareAudit = () => request<CareAuditRow[]>('GET', '/sharing/audit');
export const acceptCareInvite = (code: string) => request<FollowedShare>('POST', '/sharing/accept', { code });
export const listFollowing = () => request<FollowedShare[]>('GET', '/sharing/following');
export const getCareSummary = (id: number) => request<CareSummary>('GET', `/sharing/following/${id}/summary`);
export const setCareNotifications = (id: number, notifyMissed: boolean, notifyAlerts: boolean) =>
  request<FollowedShare>('PUT', `/sharing/following/${id}/notifications`, { notify_missed: notifyMissed, notify_alerts: notifyAlerts });
export const leaveShare = (id: number) => request<void>('DELETE', `/sharing/following/${id}`);
export const getCareNotices = () => request<CareNotice[]>('GET', '/sharing/notifications');
