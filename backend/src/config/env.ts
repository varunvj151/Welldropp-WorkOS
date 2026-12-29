import { randomBytes } from 'crypto';
import dotenv from 'dotenv';
import path from 'path';
import { z } from 'zod';

if (process.env.NODE_ENV !== 'test' && !process.env.WORKOS_EDGE) dotenv.config({ path: path.resolve(process.cwd(), '.env') });

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(5000),
  API_PREFIX: z.string().default('/api/v1'),
  TRUST_PROXY_HOPS: z.coerce.number().int().min(0).max(3).default(0),
  CORS_ORIGINS: z.string().default(process.env.NODE_ENV === 'production' ? '' : 'http://localhost:8081,http://localhost:19006,http://10.0.2.2:8081'),

  MONGODB_URI: z.string().default('mongodb://127.0.0.1:27017/varunvj151_db_user'),
  MONGODB_DB_NAME: z.string().default('varunvj151_db_user'),

  JWT_ACCESS_SECRET: z.string().min(16).default(() => process.env.NODE_ENV === 'production' ? '' : randomBytes(48).toString('hex')),
  JWT_REFRESH_SECRET: z.string().min(16).default(() => process.env.NODE_ENV === 'production' ? '' : randomBytes(48).toString('hex')),
  JWT_ACCESS_EXPIRES_IN: z.string().default('15m'),
  JWT_REFRESH_EXPIRES_IN: z.string().default('30d'),
  BCRYPT_ROUNDS: z.coerce.number().int().min(4).max(15).default(12),

  RATE_LIMIT_WINDOW_MS: z.coerce.number().int().positive().default(15 * 60 * 1000),
  RATE_LIMIT_MAX: z.coerce.number().int().positive().default(300),
  AUTH_RATE_LIMIT_MAX: z.coerce.number().int().positive().default(20),

  FIREBASE_PROJECT_ID: z.string().optional().default(''),
  FIREBASE_CLIENT_EMAIL: z.string().optional().default(''),
  FIREBASE_PRIVATE_KEY: z.string().optional().default(''),
  FIREBASE_SERVICE_ACCOUNT_PATH: z.string().optional().default(''),

  STORAGE_PROVIDER: z.enum(['s3', 'local']).default('local'),
  STORAGE_LOCAL_DIR: z.string().default('./uploads'),
  STORAGE_PUBLIC_BASE_URL: z.string().default('http://localhost:5000'),
  S3_ENDPOINT: z.string().optional().default(''),
  S3_REGION: z.string().default('auto'),
  S3_BUCKET: z.string().optional().default(''),
  S3_ACCESS_KEY_ID: z.string().optional().default(''),
  S3_SECRET_ACCESS_KEY: z.string().optional().default(''),
  S3_PUBLIC_URL: z.string().optional().default(''),
  MAX_UPLOAD_SIZE_MB: z.coerce.number().int().min(1).max(100).default(8),

  ENABLE_SCHEDULER: z
    .string()
    .transform((v) => v === 'true')
    .or(z.boolean())
    .default(true),
  DEADLINE_REMINDER_HOURS: z.coerce.number().int().min(1).max(168).default(24),
});

const parsed = envSchema.safeParse({ ...process.env, NODE_ENV: process.env.NODE_ENV });
if (!parsed.success) {
  console.error('Invalid environment keys', Object.keys(parsed.error.flatten().fieldErrors));
  throw new Error('Environment validation failed');
}

export const env = parsed.data;

function validAtlasUri(value: string) {
  try {
    const uri = new URL(value);
    if (uri.protocol !== 'mongodb+srv:' || uri.port || uri.hash ||
        !/^(?:[a-z0-9-]+\.)+mongodb\.net$/i.test(uri.hostname) ||
        !['/', '/varunvj151_db_user'].includes(uri.pathname)) return false;
    for (const [key, setting] of uri.searchParams) {
      if (/^(tls|ssl)$/i.test(key) && setting !== 'true') return false;
      if (/^(tlsInsecure|tlsAllowInvalid|sslValidate|tlsDisable|proxy|directConnection)/i.test(key)) return false;
    }
    return true;
  } catch { return false; }
}

export function validateProduction(config: typeof env) {
  if (config.NODE_ENV !== 'production') return;
  const { JWT_ACCESS_SECRET: access, JWT_REFRESH_SECRET: refresh } = config;
  if (access === refresh || [access, refresh].some(key => key.trim().length < 32 ||
      /dev-only|change.?me|replace|example|placeholder/i.test(key) || new Set(key).size < 10))
    throw new Error('Independent high-entropy JWT secrets required');
  if (config.BCRYPT_ROUNDS < 10 || !/^(?:[1-9]|[1-5][0-9]|60)m$/.test(config.JWT_ACCESS_EXPIRES_IN) ||
      !/^(?:[1-9]|[12][0-9]|30)d$/.test(config.JWT_REFRESH_EXPIRES_IN))
    throw new Error('Invalid production password or token settings');
  if (config.MONGODB_DB_NAME !== 'varunvj151_db_user' || !validAtlasUri(config.MONGODB_URI))
    throw new Error('Production Atlas configuration required');
  if (config.STORAGE_PROVIDER !== 's3' || config.S3_PUBLIC_URL ||
      !/^https:\/\/[a-z0-9-]+(?:\.storage)?\.supabase\.co\/storage\/v1\/s3\/?$/i.test(config.S3_ENDPOINT) ||
      !config.S3_BUCKET.trim() || !config.S3_ACCESS_KEY_ID.trim() || !config.S3_SECRET_ACCESS_KEY.trim() ||
      !config.S3_REGION.trim() || config.S3_REGION === 'auto' || config.MAX_UPLOAD_SIZE_MB > 8)
    throw new Error('Private Supabase Storage with bounded uploads required');
  if (config.API_PREFIX !== '/api/v1' || config.CORS_ORIGINS.split(',').some(o =>
      o.trim() && !/^https:\/\/[a-z0-9.-]+\.[a-z]{2,}$/i.test(o.trim())))
    throw new Error('Invalid production prefix or browser origin');
}
validateProduction(env);

export const corsOrigins = env.CORS_ORIGINS.split(',')
  .map((o) => o.trim())
  .filter(Boolean);
