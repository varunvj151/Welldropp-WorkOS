// Supabase can stream a valid object without a Content-Length header.
export async function readStorageBody(response: Response, size: number, limit: number) {
  const length = response.headers.get('content-length');
  if (response.status !== 200 || response.redirected || !response.body ||
      !Number.isSafeInteger(size) || size < 1 || size > limit ||
      (length !== null && length !== String(size))) {
    await response.body?.cancel();
    throw Error('Unexpected storage response');
  }
  const result = Buffer.alloc(size);
  const reader = response.body.getReader();
  let offset = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value.byteLength > size - offset) {
        await reader.cancel();
        throw Error('Oversized storage response');
      }
      result.set(value, offset);
      offset += value.byteLength;
    }
  } finally {
    reader.releaseLock();
  }
  if (offset !== size) throw Error('Incomplete storage response');
  return result;
}
