jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);
jest.mock('../services/secureStore', () => {
  const mockItems: Record<string, string> = {};
  return {
    setItemAsync: jest.fn(async (k: string, v: string) => { mockItems[k] = v; }),
    getItemAsync: jest.fn(async (k: string) => mockItems[k] ?? null),
    deleteItemAsync: jest.fn(async (k: string) => { delete mockItems[k]; }),
  };
});

import { deleteToken, getToken, request, saveToken, setUnauthorizedHandler } from '../services/api';

type Call = { url: string; init: RequestInit };

function jsonRes(status: number, body: unknown): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    statusText: String(status),
    json: async () => body,
    text: async () => JSON.stringify(body),
  } as unknown as Response;
}

let calls: Call[] = [];

function mockFetch(handler: (url: string, init: RequestInit) => Response) {
  calls = [];
  (global as unknown as { fetch: unknown }).fetch = jest.fn(async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    return handler(url, init);
  });
}

const auth = (c: Call) => (c.init.headers as Record<string, string> | undefined)?.Authorization;

beforeEach(async () => {
  await deleteToken();
  setUnauthorizedHandler(null);
});

describe('session refresh', () => {
  it('refreshes once on 401 and retries with the new access token', async () => {
    await saveToken('old-access', 'refresh-1');
    mockFetch((url, init) => {
      if (url.endsWith('/auth/refresh')) {
        expect(JSON.parse(String(init.body))).toEqual({ refresh_token: 'refresh-1' });
        return jsonRes(200, { access_token: 'new-access', refresh_token: 'refresh-2', token_type: 'bearer' });
      }
      const h = (init.headers as Record<string, string>).Authorization;
      return h === 'Bearer new-access' ? jsonRes(200, { ok: true }) : jsonRes(401, { detail: 'expired' });
    });
    const out = await request<{ ok: boolean }>('POST', '/medications', {});
    expect(out).toEqual({ ok: true });
    expect(calls.map((c) => c.url.replace(/^.*?(\/[a-z])/, '$1'))).toEqual(['/medications', '/auth/refresh', '/medications']);
    expect(auth(calls[2])).toBe('Bearer new-access');
    expect(await getToken()).toBe('new-access');
  });

  it('signs out when the server refuses the refresh', async () => {
    await saveToken('old-access', 'refresh-1');
    const onUnauthorized = jest.fn();
    setUnauthorizedHandler(onUnauthorized);
    mockFetch(() => jsonRes(401, { detail: 'Session ended' }));
    await expect(request('POST', '/medications', {})).rejects.toMatchObject({ status: 401 });
    expect(onUnauthorized).toHaveBeenCalledTimes(1);
  });

  it('shares one refresh between concurrent 401s', async () => {
    await saveToken('old-access', 'refresh-1');
    let refreshCalls = 0;
    mockFetch((url, init) => {
      if (url.endsWith('/auth/refresh')) {
        refreshCalls += 1;
        return jsonRes(200, { access_token: 'new-access', refresh_token: 'refresh-2', token_type: 'bearer' });
      }
      const h = (init.headers as Record<string, string>).Authorization;
      return h === 'Bearer new-access' ? jsonRes(200, { ok: true }) : jsonRes(401, {});
    });
    await Promise.all([request('POST', '/a', {}), request('POST', '/b', {}), request('POST', '/c', {})]);
    expect(refreshCalls).toBe(1);
  });

  it('does not try to refresh a failed login', async () => {
    mockFetch(() => jsonRes(401, { detail: 'bad' }));
    await expect(request('POST', '/auth/login', { email: 'a', password: 'b' })).rejects.toMatchObject({ status: 401 });
    expect(calls).toHaveLength(1);
  });
});
