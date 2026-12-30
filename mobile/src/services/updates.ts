import * as Updates from 'expo-updates';
import { Platform } from 'react-native';

export type UpdateCheckStatus = 'downloaded' | 'up_to_date' | 'skipped' | 'error';

export interface UpdateCheckResult {
  status: UpdateCheckStatus;
  reason?: string;
}

export interface UpdateDiagnostics {
  enabled: boolean;
  channel: string | null;
  runtimeVersion: string | null;
  updateId: string | null;
  isEmbeddedLaunch: boolean;
  createdAt: string | null;
}

const MIN_CHECK_INTERVAL_MS = 15 * 60 * 1000;
let lastCheckedAt = 0;
let inFlightCheck: Promise<UpdateCheckResult> | null = null;

export function resetUpdateThrottleForTests(): void {
  lastCheckedAt = 0;
  inFlightCheck = null;
}

export function canCheckForUpdates(): boolean {
  if (Platform.OS === 'web') return false;
  if (typeof __DEV__ !== 'undefined' && __DEV__) return false;
  return Boolean(Updates.isEnabled);
}

export function getUpdateDiagnostics(): UpdateDiagnostics {
  return {
    enabled: Boolean(Updates.isEnabled),
    channel: Updates.channel ?? null,
    runtimeVersion: Updates.runtimeVersion ?? null,
    updateId: Updates.updateId ?? null,
    isEmbeddedLaunch: Boolean(Updates.isEmbeddedLaunch),
    createdAt: Updates.createdAt ? Updates.createdAt.toISOString() : null,
  };
}

/**
 * Safely checks for and downloads a compatible OTA update in the background.
 * Never throws and never forces an immediate reload mid-session so active work,
 * uploads, and offline queues are never interrupted.
 */
export async function checkAndDownloadUpdate(options?: { force?: boolean }): Promise<UpdateCheckResult> {
  if (!canCheckForUpdates()) {
    return { status: 'skipped', reason: 'disabled' };
  }

  const now = Date.now();
  if (!options?.force && lastCheckedAt > 0 && now - lastCheckedAt < MIN_CHECK_INTERVAL_MS) {
    return { status: 'skipped', reason: 'throttled' };
  }

  if (inFlightCheck) return inFlightCheck;

  inFlightCheck = (async (): Promise<UpdateCheckResult> => {
    lastCheckedAt = now;
    try {
      const check = await Updates.checkForUpdateAsync();
      if (!check.isAvailable) {
        return { status: 'up_to_date' };
      }
      const fetched = await Updates.fetchUpdateAsync();
      if (fetched.isNew) {
        return { status: 'downloaded' };
      }
      return { status: 'up_to_date' };
    } catch {
      return { status: 'error', reason: 'check_or_fetch_failed' };
    } finally {
      inFlightCheck = null;
    }
  })();

  return inFlightCheck;
}

/**
 * Applies a previously downloaded update at a safe restart point.
 * Returns false instead of throwing if reloading fails so the current bundle keeps running.
 */
export async function applyDownloadedUpdate(): Promise<boolean> {
  if (!canCheckForUpdates()) return false;
  try {
    await Updates.reloadAsync();
    return true;
  } catch {
    return false;
  }
}
