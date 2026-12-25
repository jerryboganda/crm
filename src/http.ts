import { z, ZodError } from 'zod';
import { isZone } from './zones.ts';

export const uuid = z.uuid();
export const timeZone = z.string().refine(isZone);
export class ClientError extends Error {
  status: number;
  code: string;
  /**
   * `subject` names a record the caller may not reach, which puts the refusal in the audit log. `owner` is the name of
   * the colleague who has the chat, for the person who came second. `about` is the part of a program's request to look at.
   */
  detail: { subject?: string; retryAfter?: number; owner?: string; about?: string };

  constructor(status: number, code: string, detail: ClientError['detail'] = {}) {
    super(code);
    this.status = status;
    this.code = code;
    this.detail = detail;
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
        { error: error.code, owner: error.detail.owner, about: error.detail.about },
        {
          status: error.status,
          headers: {
            'cache-control': 'no-store',
            ...(error.status === 413 && { connection: 'close' }),
            ...(error.detail.retryAfter && { 'retry-after': String(error.detail.retryAfter) }),
          },
        },
      );
    // The database refuses new work for a business that is closing, wherever the request came in.
    if ((error as { code?: unknown } | null)?.code === 'CRM01')
      return Response.json({ error: 'businessClosing' }, { status: 409 });
    // The same for one that the operator has stopped for a while.
    if ((error as { code?: unknown } | null)?.code === 'CRM02')
      return Response.json({ error: 'suspended' }, { status: 409 });
    if (error instanceof ZodError || error instanceof SyntaxError)
      return Response.json({ error: 'invalid' }, { status: 400 });
    console.error('Request failed', error instanceof Error ? error.name : 'unknown');
    return Response.json({ error: 'unavailable' }, { status: 500 });
  }
}

export async function rawBody(request: Request, maximum = 32_768) {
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
      if (bytes > maximum) {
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
