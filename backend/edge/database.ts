import mongoose, { ClientSession, Connection } from 'mongoose';
import { AsyncLocalStorage } from 'node:async_hooks';
import { env } from '../src/config/env';
import { requireApplicationRole } from '../src/config/runtimeAccess';
import type { Event } from './events';

export const scope = new AsyncLocalStorage<{ db: Connection; publish: (e: Event) => void }>();
export function current() {
  const ctx = scope.getStore();
  if (!ctx) throw Error('Missing WorkOS execution context');
  return ctx;
}
export const canUseTransactions = () => current().db.readyState === 1;
export function withTransaction<T>(work: (session: ClientSession) => Promise<T>): Promise<T> {
  return current().db.transaction(work);
}

// One pool per bounded shard. Never pass a connection across an RPC or a DO boundary.
export class Pool {
  private pending?: Promise<Connection>;
  private async open() {
    const test = process.env.NODE_ENV === 'test';
    if (test && (!/^mongodb:\/\/127\.0\.0\.1:\d+\//.test(env.MONGODB_URI) ||
        env.MONGODB_DB_NAME !== 'edge_runtime_test')) throw Error('Loopback fixture required');
    if (!test && process.env.ATLAS_NETWORK_VERIFIED !== 'restricted-egress-v1')
      throw Error('Atlas network approval missing');
    const db = mongoose.createConnection();
    try {
      await db.openUri(env.MONGODB_URI, {
        dbName: env.MONGODB_DB_NAME, tls: !test, autoIndex: false, autoCreate: false,
        bufferCommands: false, minPoolSize: 0, maxPoolSize: 3, maxConnecting: 1,
        serverSelectionTimeoutMS: 5000, waitQueueTimeoutMS: 5000, socketTimeoutMS: 30000,
        maxIdleTimeMS: 60000
      });
      const hello = await db.db!.admin().command({ hello: 1 });
      if (!test) requireApplicationRole(await db.db!.admin().command({connectionStatus: 1}));
      if (!hello.setName || !hello.logicalSessionTimeoutMinutes) throw Error('Replica set required');
      for (const base of Object.values(mongoose.models)) db.model(base.modelName, base.schema);
      return db;
    } catch {
      await db.destroy().catch(() => {});
      throw Error('Database unavailable');
    }
  }
  async get() {
    const promise = this.pending ??= this.open();
    try {
      const conn = await promise;
      if (conn.readyState !== 1) {
        if (this.pending === promise) {
          this.pending = undefined;
          await conn.destroy().catch(() => {});
        }
        throw Error('Disconnected');
      }
      return conn;
    } catch {
      if (this.pending === promise) this.pending = undefined;
      throw Error('Database unavailable');
    }
  }
}
