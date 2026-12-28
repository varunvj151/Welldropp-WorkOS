import { Platform } from 'react-native';
import Constants from 'expo-constants';
import { clearTokens, getAccessToken, getRefreshToken, saveTokens } from './authStorage';

function resolveLocalWebHost(configuredUrl: string, suffix: string): string {
  if (Platform.OS === 'web' && typeof window !== 'undefined') {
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
  'http://10.0.2.2:5000/api/v1';

const rawSocketUrl =
  process.env.EXPO_PUBLIC_SOCKET_URL ||
  (Constants.expoConfig?.extra?.socketUrl as string | undefined) ||
  'http://10.0.2.2:5000';

export const API_BASE_URL: string = resolveLocalWebHost(rawApiUrl, '/api/v1');
export const SOCKET_BASE_URL: string = resolveLocalWebHost(rawSocketUrl, '');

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
let onSessionExpired: (() => void) | null = null;

export function setSessionExpiredListener(cb: () => void) {
  onSessionExpired = cb;
}

async function refreshAccessToken(): Promise<string | null> {
  if (refreshPromise) return refreshPromise;
  refreshPromise = (async () => {
    const refreshToken = await getRefreshToken();
    if (!refreshToken) return null;
    try {
      const resp = await fetch(`${API_BASE_URL}/auth/refresh`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refreshToken, deviceLabel: 'Android WorkOS' }),
      });
      if (!resp.ok) {
        await clearTokens();
        onSessionExpired?.();
        return null;
      }
      const json = await resp.json();
      const nextAccess = json?.data?.accessToken as string;
      const nextRefresh = json?.data?.refreshToken as string;
      if (nextAccess && nextRefresh) {
        await saveTokens(nextAccess, nextRefresh);
        return nextAccess;
      }
      return null;
    } catch {
      return null;
    } finally {
      refreshPromise = null;
    }
  })();
  return refreshPromise;
}

interface RequestOptions {
  method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
  body?: unknown;
  headers?: Record<string, string>;
  skipAuth?: boolean;
  rawText?: boolean;
}

export async function apiRequest<T = unknown>(
  path: string,
  options: RequestOptions = {},
  isRetry = false
): Promise<T> {
  const token = options.skipAuth ? null : await getAccessToken();
  const isFormData = typeof FormData !== 'undefined' && options.body instanceof FormData;

  const headers: Record<string, string> = {
    ...(isFormData ? {} : { 'Content-Type': 'application/json' }),
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...(options.headers || {}),
  };

  const resp = await fetch(`${API_BASE_URL}${path}`, {
    method: options.method || 'GET',
    headers,
    body: isFormData
      ? (options.body as FormData)
      : options.body !== undefined
        ? JSON.stringify(options.body)
        : undefined,
  });

  if (resp.status === 401 && !options.skipAuth && !isRetry) {
    const newToken = await refreshAccessToken();
    if (newToken) {
      return apiRequest<T>(path, options, true);
    }
  }

  if (options.rawText) {
    if (!resp.ok) {
      throw new ApiError(resp.status, 'Request failed', 'HTTP_ERROR');
    }
    return (await resp.text()) as unknown as T;
  }

  const json = await resp.json().catch(() => null);
  if (!resp.ok) {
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

  return json?.data as T;
}
