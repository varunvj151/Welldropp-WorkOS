import { readFileSync } from 'node:fs';
import { randomBytes, randomUUID } from 'node:crypto';
import { parse } from 'dotenv';
import { require as loadTs } from 'tsx/cjs/api';
const { readStorageBody } = loadTs('../src/config/storageBody.ts', import.meta.url);
import { S3Client, PutObjectCommand, GetObjectCommand, DeleteObjectCommand, HeadObjectCommand } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';

const { S3_ENDPOINT: endpoint, S3_REGION: region, S3_BUCKET: Bucket } =
  JSON.parse(readFileSync(new URL('./wrangler.jsonc', import.meta.url), 'utf8')).vars;
if (endpoint !== 'https://zscveyondlwwjojwsqwy.storage.supabase.co/storage/v1/s3' ||
    region !== 'ap-northeast-1' || Bucket !== 'welldropp-workos-files') throw Error('Unexpected storage target');
const local = parse(readFileSync(new URL('../.env', import.meta.url)));
const accessKeyId = process.env.S3_ACCESS_KEY_ID || local.S3_ACCESS_KEY_ID;
const secretAccessKey = process.env.S3_SECRET_ACCESS_KEY || local.S3_SECRET_ACCESS_KEY;
if (!accessKeyId || !secretAccessKey) {
  console.error('Missing S3 credentials. No network requests made.');
  process.exit(2);
}
const client = new S3Client({ endpoint, region, forcePathStyle: true, maxAttempts: 1,
  requestChecksumCalculation: 'WHEN_REQUIRED', credentials: { accessKeyId, secretAccessKey } });
const Key = 'release-checks/' + randomUUID() + '.txt';
const target = { Bucket, Key };
const body = randomBytes(32).toString('hex');
const send = command => client.send(command, { abortSignal: AbortSignal.timeout(15000) });
const get = url => fetch(url, { redirect: 'error', signal: AbortSignal.timeout(15000) });
let stage = 'upload';
let created = false;
try {
  await send(new PutObjectCommand({ ...target, Body: body, ContentType: 'text/plain' }));
  created = true;
  stage = 'anonymous access';
  for (const url of [endpoint + '/' + Bucket + '/' + Key,
    endpoint.replace(/s3$/, 'object/public/') + Bucket + '/' + Key]) {
    const response = await get(url);
    console.log('Unsigned status', response.status);
    await response.body?.cancel();
    if (![400, 401, 403, 404].includes(response.status)) throw Error();
  }
  stage = 'signed download';
  // Match the API lifetime and allow for clock skew between the host and storage.
  const expiresIn = 60;
  const signed = await getSignedUrl(client, new GetObjectCommand(target), { expiresIn });
  const download = await get(signed);
  console.log('Signed status', download.status, 'length', download.headers.get('content-length'),
    'clock difference (seconds)', Math.round((Date.parse(download.headers.get('date')) - Date.now()) / 1000));
  if ((await readStorageBody(download, body.length, 1024)).toString() !== body) throw Error();
  stage = 'expiry';
  await new Promise(resolve => setTimeout(resolve, (expiresIn + 3) * 1000));
  const expired = await get(signed);
  console.log('Expired status', expired.status);
  await expired.body?.cancel();
  if (![400, 401, 403].includes(expired.status)) throw Error();
  console.log('Upload, anonymous denial, signed content and expiry passed.');
} catch (error) {
  console.error('Failed at', stage, error.$metadata?.httpStatusCode ?? 'unknown status', Key);
  process.exitCode = 1;
} finally {
  if (created) {
    try {
      await send(new DeleteObjectCommand(target));
      try {
        await send(new HeadObjectCommand(target));
        throw Error();
      } catch (error) {
        if (error.$metadata?.httpStatusCode !== 404) throw error;
      }
      console.log('Temporary object removal verified.');
    } catch {
      console.error('Verify cleanup of this test key only', Key);
      process.exitCode = 1;
    }
  }
  client.destroy();
}
