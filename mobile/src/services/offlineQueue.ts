import AsyncStorage from '@react-native-async-storage/async-storage';
import { apiRequest } from './api';

const CACHE_PREFIX = '@welldropp/cache/';
const QUEUE_KEY = '@welldropp/offline_queue_v1';

export interface QueuedMutation {
  id: string;
  endpoint: string;
  method: 'POST' | 'PATCH';
  body: Record<string, unknown>;
  idempotencyKey: string;
  description: string;
  createdAt: string;
  retries: number;
  lastError?: string;
}

export async function cacheData<T>(key: string, data: T): Promise<void> {
  await AsyncStorage.setItem(`${CACHE_PREFIX}${key}`, JSON.stringify({ ts: Date.now(), data })).catch(() => {});
}

export async function getCachedData<T>(key: string): Promise<{ ts: number; data: T } | null> {
  const raw = await AsyncStorage.getItem(`${CACHE_PREFIX}${key}`).catch(() => null);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as { ts: number; data: T };
  } catch {
    return null;
  }
}

export async function getOfflineQueue(): Promise<QueuedMutation[]> {
  const raw = await AsyncStorage.getItem(QUEUE_KEY).catch(() => null);
  if (!raw) return [];
  try {
    return JSON.parse(raw) as QueuedMutation[];
  } catch {
    return [];
  }
}

export async function enqueueMutation(
  item: Omit<QueuedMutation, 'id' | 'idempotencyKey' | 'createdAt' | 'retries'>
): Promise<QueuedMutation> {
  const queue = await getOfflineQueue();
  const idempotencyKey = `offline_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
  const entry: QueuedMutation = {
    id: idempotencyKey,
    idempotencyKey,
    ...item,
    body: { ...item.body, idempotencyKey },
    createdAt: new Date().toISOString(),
    retries: 0,
  };
  queue.push(entry);
  await AsyncStorage.setItem(QUEUE_KEY, JSON.stringify(queue));
  return entry;
}

/**
 * Replays queued offline mutations sequentially using idempotency keys to
 * prevent duplicate submissions. Surfaces conflicts safely instead of silently overwriting.
 */
export async function flushOfflineQueue(): Promise<{
  synced: number;
  failed: number;
  remaining: QueuedMutation[];
}> {
  const queue = await getOfflineQueue();
  if (!queue.length) return { synced: 0, failed: 0, remaining: [] };

  let synced = 0;
  let failed = 0;
  const remaining: QueuedMutation[] = [];

  for (const item of queue) {
    try {
      await apiRequest(item.endpoint, {
        method: item.method,
        body: item.body,
      });
      synced += 1;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Sync failed';
      if (item.retries >= 4) {
        failed += 1;
        // Drop permanent 4xx conflict after retries only if user explicitly clears; retain with error
        remaining.push({ ...item, retries: item.retries + 1, lastError: msg });
      } else {
        failed += 1;
        remaining.push({ ...item, retries: item.retries + 1, lastError: msg });
      }
    }
  }

  await AsyncStorage.setItem(QUEUE_KEY, JSON.stringify(remaining));
  return { synced, failed, remaining };
}
