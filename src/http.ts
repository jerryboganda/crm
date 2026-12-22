import { z, ZodError } from 'zod';

export const uuid = z.uuid();
export class ClientError extends Error {
  constructor(
    public status: number,
    public code: string,
    /** `subject` names a record the caller may not reach, which puts the refusal in the audit log. */
    public detail: { subject?: string; retryAfter?: number } = {},
  ) {
    super(code);
  }
}

export async function jsonRoute(fn: () => Promise<unknown>) {
  try {
    const result = await fn();
    if (result instanceof Response) return result;
    return Response.json(result, { headers: { 'cache-control': 'no-store' } });
  } catch (error) {
    if (error instanceof ClientError)
      return Response.json(
        { error: error.code },
        {
          status: error.status,
          headers: {
            'cache-control': 'no-store',
            ...(error.status === 413 && { connection: 'close' }),
            ...(error.detail.retryAfter && { 'retry-after': String(error.detail.retryAfter) }),
          },
        },
      );
    if (error instanceof ZodError || error instanceof SyntaxError)
      return Response.json({ error: 'invalid' }, { status: 400 });
    console.error('Request failed', error instanceof Error ? error.name : 'unknown');
    return Response.json({ error: 'unavailable' }, { status: 500 });
  }
}

export async function rawBody(request: Request) {
  const reader = request.body?.getReader();
  if (!reader) throw new ClientError(400, 'invalid');
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let bytes = 0;
  let body = '';
  try {
    for (;;) {
      const chunk = await reader.read();
      if (chunk.done) break;
      bytes += chunk.value.byteLength;
      if (bytes > 32_768) {
        await reader.cancel();
        throw new ClientError(413, 'tooLarge');
      }
      body += decoder.decode(chunk.value, { stream: true });
    }
    return body + decoder.decode();
  } finally {
    reader.releaseLock();
  }
}
