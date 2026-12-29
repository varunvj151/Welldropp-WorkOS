import { S3Client, PutObjectCommand, GetObjectCommand, DeleteObjectCommand } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import fs from 'fs/promises';
import path from 'path';
import { env } from './env';
import { AppError } from '../middleware/errorHandler';

let s3Client: S3Client | null = null;

function isS3Configured(): boolean {
  return Boolean(
    env.STORAGE_PROVIDER === 's3' &&
      env.S3_ENDPOINT && env.S3_BUCKET &&
      env.S3_ACCESS_KEY_ID &&
      env.S3_SECRET_ACCESS_KEY
  );
}

function getS3Client(): S3Client {
  if (!s3Client) {
    s3Client = new S3Client({
      requestChecksumCalculation: 'WHEN_REQUIRED',
      region: env.S3_REGION || 'auto',
      endpoint: env.S3_ENDPOINT || undefined,
      forcePathStyle: Boolean(env.S3_ENDPOINT),
      credentials: {
        accessKeyId: env.S3_ACCESS_KEY_ID,
        secretAccessKey: env.S3_SECRET_ACCESS_KEY,
      },
    });
  }
  return s3Client;
}

type Provider = 'local' | 's3';

function checkedPath(id: string, provider: Provider) {
  if (!/^[a-f0-9]{24}$/.test(id) || provider !== env.STORAGE_PROVIDER ||
      (provider === 's3' ? !isS3Configured() : env.NODE_ENV === 'production'))
    throw new AppError(503, 'Private storage unavailable', 'STORAGE_UNAVAILABLE');
  return 'evidence/' + id;
}

export async function storeFile(id: string, provider: Provider, file: Express.Multer.File, sha256: string) {
  const key = checkedPath(id, provider);
  if (provider === 's3') {
    await getS3Client().send(new PutObjectCommand({
      Bucket: env.S3_BUCKET, Key: key, Body: file.buffer, ContentType: file.mimetype, Metadata: { sha256 },
    }));
  } else {
    const fullPath = path.resolve(env.STORAGE_LOCAL_DIR, key);
    await fs.mkdir(path.dirname(fullPath), { recursive: true });
    await fs.writeFile(fullPath, file.buffer, { flag: 'wx', mode: 0o600 });
  }
}

export async function readStoredFile(id: string, provider: Provider, expectedSize: number) {
  const key = checkedPath(id, provider);
  if (provider === 'local') return fs.readFile(path.resolve(env.STORAGE_LOCAL_DIR, key));
  // Keep the short-lived SigV4 capability inside the API. No caller URL or bearer crosses this boundary.
  const signed = await getSignedUrl(getS3Client(), new GetObjectCommand({
    Bucket: env.S3_BUCKET, Key: key,
  }), { expiresIn: 60 });
  const target = new URL(signed);
  if (target.protocol !== 'https:' || target.origin !== new URL(env.S3_ENDPOINT).origin)
    throw new Error('Unexpected storage origin');
  // Workers supports manual redirects. Reject all non-2xx responses below.
  const options = { redirect: process.env.WORKOS_EDGE ? 'manual' : 'error',
    credentials: 'omit', signal: AbortSignal.timeout(30000) } as const;
  const response = await fetch(target, options);
  if (!response.ok || response.redirected || !response.body ||
      Number(response.headers.get('content-length')) !== expectedSize) {
    await response.body?.cancel();
    throw new AppError(503, 'Evidence unavailable', 'STORAGE_UNAVAILABLE');
  }
  return Buffer.from(await response.arrayBuffer());
}

export async function removeStoredFile(id: string, provider: Provider) {
  const key = checkedPath(id, provider);
  if (provider === 's3') {
    await getS3Client().send(new DeleteObjectCommand({ Bucket: env.S3_BUCKET, Key: key }));
  } else {
    await fs.rm(path.resolve(env.STORAGE_LOCAL_DIR, key), { force: true });
  }
}

export function getStorageStatus() {
  return {
    provider: env.STORAGE_PROVIDER,
    configured: isS3Configured() || (env.STORAGE_PROVIDER === 'local' && env.NODE_ENV !== 'production'),
    s3Configured: isS3Configured(),
    maxUploadSizeMb: env.MAX_UPLOAD_SIZE_MB,
  };
}
