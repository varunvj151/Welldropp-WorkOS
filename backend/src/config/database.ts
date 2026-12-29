import dns from 'dns';
import mongoose, { ClientSession } from 'mongoose';
import { env } from './env';
import { logger } from './logger';
import { requireApplicationRole, requireRestrictedNetwork } from './runtimeAccess';

let supportsTransactions: boolean | null = null;

/**
 * On some Windows setups, Node.js c-ares defaults to [127.0.0.1] for SRV lookups,
 * causing `querySrv ECONNREFUSED` against MongoDB Atlas `mongodb+srv://` URIs.
 */
function ensureSrvDnsResolver(uri: string): void {
  if (!uri.startsWith('mongodb+srv://')) return;
  const servers = dns.getServers();
  const onlyLoopback =
    servers.length === 0 || servers.every((s) => s === '127.0.0.1' || s === '::1');
  if (onlyLoopback) {
    dns.setServers(['1.1.1.1', '8.8.8.8']);
    logger.info('Configured public DNS resolvers for MongoDB SRV lookup', {
      previous: servers,
      resolvers: ['1.1.1.1', '8.8.8.8'],
    });
  }
}

export async function connectDatabase(uri: string = env.MONGODB_URI, dbName: string = env.MONGODB_DB_NAME): Promise<typeof mongoose> {
  if (env.NODE_ENV === 'test' && (!/^mongodb:\/\/127\.0\.0\.1:/.test(uri) || !dbName.endsWith('_test')))
    throw new Error('Tests require an isolated local replica set');
  if (env.NODE_ENV === 'production') requireRestrictedNetwork(process.env.ATLAS_NETWORK_VERIFIED);
  ensureSrvDnsResolver(uri);
  mongoose.set('strictQuery', true);
  const conn = await mongoose.connect(uri, {
    dbName,
    maxPoolSize: 20,
    minPoolSize: 2,
    serverSelectionTimeoutMS: 10000,
    socketTimeoutMS: 45000,
    tls: env.NODE_ENV === 'production' ? true : undefined,
    bufferCommands: false,
    waitQueueTimeoutMS: 10000,
    autoCreate: env.NODE_ENV !== 'production',
    autoIndex: env.NODE_ENV !== 'production',
  });

  // Detect replica set support (Atlas and MongoMemoryReplSet support transactions)
  try {
    const admin = conn.connection.db?.admin();
    const hello = admin ? await admin.command({ hello: 1 }) : null;
    if (env.NODE_ENV === 'production' && admin) {
      requireApplicationRole(await admin.command({connectionStatus: 1}));
    }
    supportsTransactions = Boolean(hello && (hello.setName || hello.msg === 'isdbgrid'));
  } catch {
    supportsTransactions = false;
  }

  if (env.NODE_ENV === 'production' && !supportsTransactions) {
    await disconnectDatabase();
    throw new Error('A transactional database with a scoped application account is required');
  }
  logger.info('Connected to MongoDB', {
    dbName,
    transactionsEnabled: supportsTransactions,
  });

  return conn;
}

export async function disconnectDatabase(): Promise<void> {
  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
    supportsTransactions = null;
    logger.info('Disconnected from MongoDB');
  }
}

export function canUseTransactions(): boolean {
  return supportsTransactions === true;
}

/**
 * Runs a callback inside a MongoDB multi-document transaction when supported
 * (MongoDB Atlas / replica set / sharded cluster). On standalone local mongod
 * instances without a replica set, executes gracefully without session abort.
 */
export async function withTransaction<T>(fn: (session: ClientSession | null) => Promise<T>): Promise<T> {
  if (!canUseTransactions()) {
    if (env.NODE_ENV === 'production') throw new Error('Transaction support unavailable');
    return fn(null);
  }
  const session = await mongoose.startSession();
  try {
    let result!: T;
    await session.withTransaction(async () => {
      result = await fn(session);
    });
    return result;
  } finally {
    await session.endSession();
  }
}
