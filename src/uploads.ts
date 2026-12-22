import { ClientError } from './http.ts';

export async function uploadBytes(request: Request, maximum: number, tooLarge = 'fileTooLarge') {
  if (Number(request.headers.get('content-length')) > maximum) throw new ClientError(413, tooLarge);
  const stream = request.body?.getReader();
  if (!stream) throw new ClientError(400, 'invalid');
  let length = 0;
  const buffers = [];
  try {
    for (;;) {
      const chunk = await stream.read();
      if (chunk.done) break;
      length += chunk.value.byteLength;
      if (length > maximum) {
        await stream.cancel();
        throw new ClientError(413, tooLarge);
      }
      buffers.push(chunk.value);
    }
  } finally {
    stream.releaseLock();
  }
  return Buffer.concat(buffers, length);
}
