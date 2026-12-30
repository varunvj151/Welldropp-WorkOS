import { randomBytes } from 'crypto';
import { expect, it, vi, afterEach } from 'vitest';
import { env, validateProduction } from '../src/config/env';
import { getStorageStatus, readStoredFile, storeFile } from '../src/config/storage';
import { logger } from '../src/config/logger';
import { S3Client } from '@aws-sdk/client-s3';

const id = '123456789012345678901234';
const initial = { ...env };
const random = () => randomBytes(32).toString('hex');
const config = {
  ...env, NODE_ENV: 'production' as const, STORAGE_PROVIDER: 's3' as const,
  JWT_ACCESS_SECRET: random(), JWT_REFRESH_SECRET: random(), BCRYPT_ROUNDS: 12,
  CORS_ORIGINS: '', MONGODB_URI: ['mongodb+srv:', '', 'fixture.mongodb.net', ''].join('/'),
  S3_ENDPOINT: 'https://fixture.storage.supabase.co/storage/v1/s3', S3_REGION: 'ap-south-1',
  S3_BUCKET: 'private-test', S3_ACCESS_KEY_ID: random(), S3_SECRET_ACCESS_KEY: random(),
};
afterEach(() => { Object.assign(env, initial); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

it('rejects missing secrets, weak bcrypt, wrong database, unsafe origins and ephemeral storage', () => {
  expect(() => validateProduction(config)).not.toThrow();
  for (const patch of [{ JWT_ACCESS_SECRET: '' }, { JWT_REFRESH_SECRET: config.JWT_ACCESS_SECRET },
    { MONGODB_DB_NAME: 'other' }, { BCRYPT_ROUNDS: 4 }, { JWT_ACCESS_EXPIRES_IN: '2d' },
    { CORS_ORIGINS: '*' }, { STORAGE_PROVIDER: 'local' as const }, { S3_SECRET_ACCESS_KEY: '' },
    { S3_PUBLIC_URL: 'https://example.invalid' }, { S3_ENDPOINT: 'https://localhost' }])
    expect(() => validateProduction({ ...config, ...patch })).toThrow();
});
it('rejects mismatched Atlas paths and insecure or redirected connection options', () => {
  for (const suffix of ['another_db','?tls=false','?tls%41llowInvalidCertificates=true',
    '?proxyHost=localhost','?sslValidate=false','?tlsDisableOCSPEndpointCheck=true'])
    expect(() => validateProduction({...config,MONGODB_URI:config.MONGODB_URI+suffix})).toThrow();
  expect(() => validateProduction({...config,MONGODB_URI:config.MONGODB_URI+'varunvj151_db_user?retryWrites=true&tls=true'})).not.toThrow();
});
it('never falls back to local storage when S3 is incomplete', async () => {
  Object.assign(env, config, { S3_BUCKET: '' });
  expect(getStorageStatus().configured).toBe(false);
  await expect(readStoredFile(id, 's3', 1)).rejects.toThrow();
  await expect(readStoredFile(id, 'local', 1)).rejects.toThrow();
});
it('uses a private PUT and fails safely on interrupted upload', async () => {
  Object.assign(env, config);
  const send = vi.spyOn(S3Client.prototype, 'send').mockRejectedValue(new Error('interrupted'));
  await expect(storeFile(id, 's3', { buffer: Buffer.from('a'), mimetype:'text/plain' } as Express.Multer.File, random())).rejects.toThrow();
  const input = (send.mock.calls[0][0] as any).input;
  expect(input.ACL).toBeUndefined();
  expect(input.Key).toBe('evidence/' + id);
});
it('uses one-minute signed downloads without forwarding credentials and rejects expired links and redirects', async () => {
  Object.assign(env, config);
  const fetch = vi.fn().mockResolvedValueOnce(new Response('ok',{ headers: {'content-length':'2'} }))
    .mockResolvedValueOnce(new Response(null,{status:403})).mockResolvedValueOnce(new Response(null,{status:302}));
  vi.stubGlobal('fetch', fetch);
  expect((await readStoredFile(id,'s3',2)).toString()).toBe('ok');
  const [url, options] = fetch.mock.calls[0];
  expect(new URL(url).searchParams.get('X-Amz-Expires')).toBe('60');
  expect(options.redirect).toBe('error');
  expect(options.headers).toBeUndefined();
  await expect(readStoredFile(id,'s3',2)).rejects.toThrow();
  await expect(readStoredFile(id,'s3',2)).rejects.toThrow();
});
it('omits error objects, credentials and request URLs from logs', () => {
  const marker = random();
  const sink = vi.spyOn(console,'error').mockImplementation(()=>{});
  logger.error('Request failed', { error: marker, stack: marker, path: marker, password: marker, token: marker });
  expect(JSON.stringify(sink.mock.calls).includes(marker)).toBe(false);
});
