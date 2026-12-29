import { expect, it } from 'vitest';
import { readStorageBody } from '../src/config/storageBody';

it('accepts exact bytes across chunks without a length header', async () => {
  const stream = new ReadableStream({
    start(controller) {
      controller.enqueue(Buffer.from('ab'));
      controller.enqueue(Buffer.from('c'));
      controller.close();
    },
  });
  expect(await readStorageBody(new Response(stream), 3, 3)).toEqual(Buffer.from('abc'));
});

it('cancels an oversized stream even with a matching declared length', async () => {
  let cancelled = false;
  const stream = new ReadableStream({
    start(controller) { controller.enqueue(Buffer.from('abcd')); },
    cancel() { cancelled = true; },
  });
  await expect(readStorageBody(new Response(stream, { headers: { 'Content-Length': '3' } }), 3, 3))
    .rejects.toThrow('Oversized');
  expect(cancelled).toBe(true);
});

it('rejects truncated, mismatched and over-limit responses', async () => {
  await expect(readStorageBody(new Response('ab'), 3, 3)).rejects.toThrow('Incomplete');
  await expect(readStorageBody(new Response('abc', { headers: { 'Content-Length': '4' } }), 3, 3))
    .rejects.toThrow('Unexpected');
  await expect(readStorageBody(new Response('abc'), 3, 2)).rejects.toThrow('Unexpected');
});
