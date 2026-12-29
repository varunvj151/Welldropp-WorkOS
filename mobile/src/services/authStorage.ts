import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

const ACCESS_KEY = 'welldropp_access_token';
const REFRESH_KEY = 'welldropp_refresh_token';
const DEVICE_TOKEN_KEY = 'welldropp_push_token';

const isWeb = Platform.OS === 'web';

async function setItem(key: string, value: string): Promise<void> {
  if (isWeb) {
    try {
      // sessionStorage isolates sessions per browser tab so Admin and Worker can be tested side-by-side
      window.sessionStorage.setItem(key, value);
    } catch {}
    return;
  }
  await SecureStore.setItemAsync(key, value);
}

async function getItem(key: string): Promise<string | null> {
  if (isWeb) {
    try {
      return window.sessionStorage.getItem(key);
    } catch {
      return null;
    }
  }
  return SecureStore.getItemAsync(key).catch(() => null);
}

async function deleteItem(key: string): Promise<void> {
  if (isWeb) {
    try {
      window.sessionStorage.removeItem(key);
    } catch {}
    return;
  }
  await SecureStore.deleteItemAsync(key).catch(() => {});
}

export async function saveTokens(accessToken: string, refreshToken: string): Promise<void> {
  await Promise.all([setItem(ACCESS_KEY, accessToken), setItem(REFRESH_KEY, refreshToken)]);
}

export async function getAccessToken(): Promise<string | null> {
  return getItem(ACCESS_KEY);
}

export async function getRefreshToken(): Promise<string | null> {
  return getItem(REFRESH_KEY);
}

export async function clearTokens(): Promise<void> {
  await Promise.all([deleteItem(ACCESS_KEY), deleteItem(REFRESH_KEY), deleteItem(DEVICE_TOKEN_KEY)]);
}

export async function saveStoredPushToken(token: string): Promise<void> {
  await setItem(DEVICE_TOKEN_KEY, token).catch(() => {});
}

export async function getStoredPushToken(): Promise<string | null> {
  return getItem(DEVICE_TOKEN_KEY);
}
