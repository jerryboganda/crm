import { isProduction } from '../config.ts';
import { exchange } from '../outbound.ts';

/** Only development may reach a service on this computer, which is how the test stand-in works. */
export const localOrigin = (address: string) =>
  !isProduction() && new URL(address).hostname === '127.0.0.1' ? new URL(address).origin : undefined;

const maximum = 4 * 1024 * 1024;

/** Every request to an AI service goes through the same guard as any other address a client typed. */
export const guardedFetch = (async (input: string | URL | Request, init?: RequestInit) => {
  const request = new Request(input, init);
  const body = request.body ? Buffer.from(await request.arrayBuffer()) : undefined;
  const headers = Object.fromEntries(request.headers);
  const answer = await exchange(
    new URL(request.url),
    { trusted: localOrigin(request.url), maximum },
    request.signal,
    {
      method: request.method,
      headers: body ? { ...headers, 'content-length': String(body.byteLength) } : headers,
      body,
    },
  );
  // A redirect would carry the key to an address nobody checked.
  if (answer.status >= 300 && answer.status < 400) throw new Error('The service answered with a redirect');
  return new Response(answer.status === 204 ? null : new Uint8Array(answer.body), {
    status: answer.status,
    headers: {
      ...(answer.type && { 'content-type': answer.type }),
      ...(answer.retryAfter && { 'retry-after': answer.retryAfter }),
    },
  });
}) as typeof fetch;
