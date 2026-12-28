import { S3Client, PutObjectCommand, GetObjectCommand, DeleteObjectCommand } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { env } from './env';
import { logger } from './logger';

export interface StoredFileResult {
  storageProvider: 's3' | 'local';
  key: string;
  url: string;
  originalName: string;
  mimeType: string;
  sizeBytes: number;
  sha256: string;
}

let s3Client: S3Client | null = null;

function isS3Configured(): boolean {
  return Boolean(
    env.STORAGE_PROVIDER === 's3' &&
      env.S3_BUCKET &&
      env.S3_ACCESS_KEY_ID &&
      env.S3_SECRET_ACCESS_KEY
  );
}

function getS3Client(): S3Client {
  if (!s3Client) {
    s3Client = new S3Client({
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

function sanitizeFileName(name: string): string {
  return name.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 100);
}

export function getLocalUploadRoot(): string {
  return path.resolve(env.STORAGE_LOCAL_DIR);
}

export async function storeFile(
  buffer: Buffer,
  originalName: string,
  mimeType: string,
  folder: string
): Promise<StoredFileResult> {
  const safeName = sanitizeFileName(originalName);
  const unique = `${Date.now()}-${crypto.randomBytes(8).toString('hex')}-${safeName}`;
  const key = `${folder.replace(/^\/+|\/+$/g, '')}/${unique}`;
  const sha256 = crypto.createHash('sha256').update(buffer).digest('hex');

  if (isS3Configured()) {
    const client = getS3Client();
    await client.send(
      new PutObjectCommand({
        Bucket: env.S3_BUCKET,
        Key: key,
        Body: buffer,
        ContentType: mimeType,
        Metadata: { sha256 },
      })
    );
    const url = env.S3_PUBLIC_URL
      ? `${env.S3_PUBLIC_URL.replace(/\/$/, '')}/${key}`
      : await getSignedUrl(
          client,
          new GetObjectCommand({ Bucket: env.S3_BUCKET, Key: key }),
          { expiresIn: 3600 }
        );
    return {
      storageProvider: 's3',
      key,
      url,
      originalName,
      mimeType,
      sizeBytes: buffer.length,
      sha256,
    };
  }

  // Safe local disk fallback for dev/testing when S3 credentials are absent
  const root = getLocalUploadRoot();
  const fullPath = path.resolve(root, key);
  if (!fullPath.startsWith(root)) {
    throw new Error('Invalid storage path traversal attempt');
  }
  fs.mkdirSync(path.dirname(fullPath), { recursive: true });
  fs.writeFileSync(fullPath, buffer);
  logger.debug('Stored file locally', { key, sizeBytes: buffer.length });

  return {
    storageProvider: 'local',
    key,
    url: `${env.STORAGE_PUBLIC_BASE_URL.replace(/\/$/, '')}${env.API_PREFIX}/files/download/${encodeURIComponent(key)}`,
    originalName,
    mimeType,
    sizeBytes: buffer.length,
    sha256,
  };
}

export async function removeStoredFile(key: string, provider: 's3' | 'local'): Promise<void> {
  if (provider === 's3' && isS3Configured()) {
    await getS3Client().send(new DeleteObjectCommand({ Bucket: env.S3_BUCKET, Key: key }));
    return;
  }
  const root = getLocalUploadRoot();
  const fullPath = path.resolve(root, key);
  if (fullPath.startsWith(root) && fs.existsSync(fullPath)) {
    fs.unlinkSync(fullPath);
  }
}

export function getStorageStatus() {
  return {
    provider: isS3Configured() ? 's3' : 'local',
    s3Configured: isS3Configured(),
    maxUploadSizeMb: env.MAX_UPLOAD_SIZE_MB,
  };
}
