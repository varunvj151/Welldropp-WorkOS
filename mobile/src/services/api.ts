import { fetch as expoFetch } from 'expo/fetch';
import { assertCurrent, session } from './session';
import { Platform } from 'react-native';
import Constants from 'expo-constants';
import { clearTokens, getAccessToken, getRefreshToken, saveTokens } from './authStorage';

function resolveLocalWebHost(configuredUrl: string, suffix: string): string {
  if (__DEV__ && Platform.OS === 'web' && typeof window !== 'undefined') {
    const host = window.location.hostname;
    if (host === 'localhost' || host === '127.0.0.1') {
      return `http://${host}:5000${suffix}`;
    }
  }
  return configuredUrl;
}

const rawApiUrl =
  process.env.EXPO_PUBLIC_API_URL ||
  (Constants.expoConfig?.extra?.apiUrl as string | undefined) ||
  (__DEV__ ? 'http://10.0.2.2:5000/api/v1' : '');

const rawSocketUrl =
  process.env.EXPO_PUBLIC_SOCKET_URL ||
  (Constants.expoConfig?.extra?.socketUrl as string | undefined) ||
  (__DEV__ ? 'http://10.0.2.2:5000' : '');

export const API_BASE_URL: string = resolveLocalWebHost(rawApiUrl, '/api/v1');
export const SOCKET_BASE_URL: string = resolveLocalWebHost(rawSocketUrl, '');

if (!__DEV__) require('../../endpoints').validateEndpoints(API_BASE_URL, SOCKET_BASE_URL);

export class ApiError extends Error {
  status: number;
  code: string;
  details?: unknown;

  constructor(status: number, message: string, code = 'ERROR', details?: unknown) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

let refreshPromise: Promise<string | null> | null = null;
let refreshOwner: ReturnType<typeof session> | null = null;
let onSessionExpired: (() => void) | null = null;

// Session-scoped in-memory GET cache & in-flight deduplication.
// Never shared across users; automatically cleared when session owner changes
// and invalidated on any write mutation.
const GET_CACHE_MAX_AGE_MS = 5 * 60 * 1000;
const getCache = new Map<string, { data: unknown; ts: number }>();
const inflightGets = new Map<string, Promise<unknown>>();
let cacheOwner: ReturnType<typeof session> | null = null;

function syncCacheOwner(owner: ReturnType<typeof session>) {
  if (cacheOwner !== owner) {
    getCache.clear();
    inflightGets.clear();
    cacheOwner = owner;
  }
}

export function clearApiCache(): void {
  getCache.clear();
  inflightGets.clear();
}

export function peekCachedGet<T = unknown>(path: string): T | null {
  const owner = session();
  syncCacheOwner(owner);
  const hit = getCache.get(path);
  if (!hit || Date.now() - hit.ts > GET_CACHE_MAX_AGE_MS) return null;
  return hit.data as T;
}

export function setSessionExpiredListener(cb: () => void) {
  onSessionExpired = cb;
}

async function send(path: string, init: RequestInit, captured: ReturnType<typeof session>) {
  if (!/^\/[a-zA-Z0-9_-]/.test(path) || path.includes('\\') || path.split('?')[0].includes('..'))
    throw new Error('Invalid API path');
  const url = API_BASE_URL + path;
  const attempts = init.method === 'GET' ? 2 : 1;
  for (let i = 0; ; i++) {
    assertCurrent(captured);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 75000);
    try {
      const response = await expoFetch(url, { ...init, redirect: 'error', credentials: 'omit', signal: controller.signal });
      assertCurrent(captured);
      if (response.redirected || (response.status >= 300 && response.status < 400))
        throw new ApiError(400, 'API redirect denied', 'UNSAFE_REDIRECT');
      if (![502,503,504].includes(response.status) || i + 1 === attempts) return response;
    } catch (err) {
      assertCurrent(captured);
      if (err instanceof ApiError || i + 1 === attempts) throw err;
    } finally {
      clearTimeout(timer);
    }
    await new Promise(resolve => setTimeout(resolve, 750 + Math.random() * 500));
  }
}

export async function refreshAccessToken(): Promise<string | null> {
  const captured = session();
  if (refreshPromise && refreshOwner === captured) return refreshPromise;
  refreshOwner = captured;
  const work = (async () => {
    const refreshToken = await getRefreshToken();
    if (!refreshToken) return null;
    const resp = await send('/auth/refresh', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refreshToken, deviceLabel: 'Android WorkOS' }),
    }, captured);
    if ([401,403].includes(resp.status)) {
      assertCurrent(captured);
      await clearTokens();
      if (session() === captured) onSessionExpired?.();
      return null;
    }
    if (!resp.ok) throw new ApiError(resp.status, 'Session service unavailable');
    const { data } = await resp.json();
    assertCurrent(captured);
    if (!data?.accessToken || !data.refreshToken) throw new Error('Invalid session response');
    await saveTokens(data.accessToken, data.refreshToken);
    return data.accessToken as string;
  })();
  refreshPromise = work;
  try { return await work; }
  finally { if (refreshPromise === work) refreshPromise = null; }
}

export async function downloadAttachment(reference: string) {
  if (!/^\/files\/download\/[a-f0-9]{24}$/.test(reference))
    throw new ApiError(400, 'Unsupported evidence reference');
  return apiRequest<ArrayBuffer>(reference, { binary: true });
}

interface RequestOptions {
  method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
  body?: unknown;
  headers?: Record<string, string>;
  skipAuth?: boolean;
  rawText?: boolean;
  binary?: boolean;
}

export async function apiRequest<T = unknown>(
  path: string,
  options: RequestOptions = {},
  isRetry = false
): Promise<T> {
  const captured = session();
  syncCacheOwner(captured);
  const method = options.method || 'GET';
  const cacheable = method === 'GET' && !options.skipAuth && !options.binary && !options.rawText && !isRetry;
  if (cacheable) {
    const existing = inflightGets.get(path);
    if (existing) return existing as Promise<T>;
  }

  const run = async (): Promise<T> => {
  const token = options.skipAuth ? null : await getAccessToken();
  const isFormData = typeof FormData !== 'undefined' && options.body instanceof FormData;

  const headers: Record<string, string> = {
    ...(isFormData ? {} : { 'Content-Type': 'application/json' }),
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...(options.headers || {}),
  };

  const resp = await send(path, {
    method,
    headers,
    body: isFormData
      ? (options.body as FormData)
      : options.body !== undefined
        ? JSON.stringify(options.body)
        : undefined,
  }, captured);

  // A revoked session has no usable refresh token. Replaying it can trigger
  // the server's reuse protection and revoke other devices for this user.
  const rejection = resp.status === 401 ? await resp.json().catch(() => null) : null;
  assertCurrent(captured);
  if (resp.status === 401 && !options.skipAuth && !isRetry && rejection?.error?.code !== 'SESSION_REVOKED') {
    const current = await getAccessToken();
    assertCurrent(captured);
    const newToken = current && current !== token ? current : await refreshAccessToken();
    assertCurrent(captured);
    if (newToken) {
      return apiRequest<T>(path, options, true);
    }
  }

  if (options.binary && resp.ok) {
    const bytes = await resp.arrayBuffer();
    assertCurrent(captured);
    return bytes as T;
  }
  if (options.rawText && resp.ok) {
    const text = await resp.text();
    assertCurrent(captured);
    return text as unknown as T;
  }

  const json = resp.status === 401 ? rejection : await resp.json().catch(() => null);
  assertCurrent(captured);
  if (!resp.ok) {
    if (!options.skipAuth && (json?.error?.code === 'ACCOUNT_DEACTIVATED' || resp.status === 401)
        && token === await getAccessToken()) {
      assertCurrent(captured);
      await clearTokens();
      if (captured === session()) onSessionExpired?.();
    }
    const details = json?.error?.details;
    const firstDetail =
      Array.isArray(details) && details[0]?.message ? String(details[0].message) : '';
    throw new ApiError(
      resp.status,
      firstDetail || json?.error?.message || `Request failed (${resp.status})`,
      json?.error?.code || 'HTTP_ERROR',
      details
    );
  }

  // An interrupted 2xx response is not a durable acknowledgement for queued work.
  if (resp.status !== 204 && (!json || json.success === false || !('data' in json)))
    throw new ApiError(502, 'Incomplete server response', 'INCOMPLETE_RESPONSE');
  if (cacheable) {
    getCache.set(path, { data: json?.data, ts: Date.now() });
  } else if (method !== 'GET') {
    getCache.clear();
  }
  return json?.data as T;
  };

  if (cacheable) {
    const promise = run().finally(() => {
      if (inflightGets.get(path) === promise) inflightGets.delete(path);
    });
    inflightGets.set(path, promise);
    return promise;
  }
  return run();
}
