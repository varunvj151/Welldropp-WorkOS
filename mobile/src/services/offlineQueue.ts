import AsyncStorage from '@react-native-async-storage/async-storage';
import { API_BASE_URL, apiRequest, ApiError } from './api';
import { session, assertCurrent } from './session';

type Owner = ReturnType<typeof session>;
export interface QueuedMutation {
  owner: string;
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

function namespace(owner: Owner) {
  assertCurrent(owner);
  if (!owner.userId) throw new Error('Sign in before accessing offline work');
  return '@welldropp/v2/' + encodeURIComponent(API_BASE_URL) + '/' + owner.userId + '/';
}

// Do not import unowned v1 records into the first account that signs in.
export async function cacheData<T>(key: string, data: T, owner = session()) {
  await AsyncStorage.setItem(namespace(owner) + key, JSON.stringify({ ts: Date.now(), data }));
}

export async function getCachedData<T>(key: string, owner = session()): Promise<{ ts: number; data: T } | null> {
  if (!owner.userId) return null;
  const raw = await AsyncStorage.getItem(namespace(owner) + key);
  assertCurrent(owner);
  return raw ? JSON.parse(raw) : null;
}

export async function getOfflineQueue(owner = session()): Promise<QueuedMutation[]> {
  if (!owner.userId) return [];
  const raw = await AsyncStorage.getItem(namespace(owner) + 'pending');
  assertCurrent(owner);
  const rows: QueuedMutation[] = raw ? JSON.parse(raw) : [];
  if (!Array.isArray(rows) || rows.some(row => row.owner !== owner.userId ||
      !/^\/tasks\/[a-f0-9]{24}\/submit$/.test(row.endpoint) || row.method !== 'POST' ||
      !row.idempotencyKey || row.idempotencyKey !== row.body.idempotencyKey))
    throw new Error('Offline queue needs owner review');
  return rows;
}

let writes = Promise.resolve();
function serialize<T>(operation: () => Promise<T>) {
  const result = writes.then(operation);
  writes = result.then(() => {}, () => {});
  return result;
}

export function enqueueMutation(item: Pick<QueuedMutation, 'endpoint' | 'method' | 'body' | 'description' | 'idempotencyKey'>) {
  const owner = session();
  return serialize(async () => {
    const rows = await getOfflineQueue(owner);
    const existing = rows.find(r => r.id === item.idempotencyKey);
    if (existing) return existing;
    const row = {
      ...item, id: item.idempotencyKey, owner: owner.userId,
      body: { ...item.body, idempotencyKey: item.idempotencyKey }, createdAt: new Date().toISOString(), retries: 0,
    };
    await AsyncStorage.setItem(namespace(owner) + 'pending', JSON.stringify([...rows, row]));
    return row;
  });
}

export function flushOfflineQueue() {
  const owner = session();
  return serialize(async () => {
    const remaining = await getOfflineQueue(owner);
    let synced = 0;
    for (const item of [...remaining]) {
      assertCurrent(owner);
      try {
        await apiRequest(item.endpoint, { method: item.method, body: item.body });
        remaining.shift();
        synced++;
      } catch (err) {
        item.retries++;
        item.lastError = err instanceof ApiError ? err.code : 'NETWORK';
        await AsyncStorage.setItem(namespace(owner) + 'pending', JSON.stringify(remaining));
        break;
      }
      // Checkpoint each server acknowledgement. A crash before this write reuses the same key.
      await AsyncStorage.setItem(namespace(owner) + 'pending', JSON.stringify(remaining));
    }
    return { synced, failed: remaining.length, remaining };
  });
}
